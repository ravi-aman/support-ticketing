# Architecture

A shared customer-support queue for one support team: a **supervisor** who sees and controls everything,
and **agents** who work the tickets they own or collaborate on.

## 1. Moving pieces

```
 ┌──────────────────────────┐   HTTPS, JSON           ┌───────────────────────────┐   TCP (TLS on      ┌──────────────────────┐
 │  Browser                 │   Authorization:        │  Node.js + Express API     │   managed hosts)    │  PostgreSQL           │
 │  React 19 SPA (Vite)     │ ──Bearer <JWT>────────▶ │  backend/server.js         │ ─────────────────▶ │  6 tables, triggers   │
 │  Tailwind CSS v4         │ ◀──JSON / text/csv───── │  routes/ middleware/ lib/  │ ◀── rows ───────── │  (managed or local)   │
 └──────────────────────────┘                         └───────────────────────────┘                     └──────────────────────┘
   runs on the user's machine                            runs on a server (Render etc.)                    runs as a managed DB
   static files from any host                            stateless, one process                            (Supabase, Neon, RDS…)
```

| Piece | Where it runs | What it owns |
|---|---|---|
| **Frontend** (`frontend/`) | In the browser. Built by Vite into static files (`dist/`) that any static host serves. | Screens, form state, the JWT in `localStorage`, filters in the URL. It holds **no business rules it relies on**: it mirrors the lifecycle only to choose which buttons to show, and always displays the server's verdict. |
| **API** (`backend/`) | A Node.js process (Express 5). Stateless: any number of copies can run behind a load balancer because the session lives in the signed token. | Authentication, every permission check, lifecycle rules, the response clock, event logging, CSV generation, dashboard and alert queries. |
| **Database** | PostgreSQL 12+ (uses nothing newer than `EXECUTE FUNCTION` triggers; tested locally on a PostgreSQL 19 beta build). Managed in production, local for development. | Durable data, referential integrity, enum-like `CHECK`s, uniqueness, and the triggers that make `ticket_events` append-only. |

### How they talk

- **REST over HTTP(S), JSON bodies.** Base URL comes from `VITE_API_URL` at build time.
- **Auth:** `POST /api/auth/login` checks the bcrypt hash and returns a JWT (`sub` = user id, signed with
  `JWT_SECRET`, 8h expiry). Every other call sends `Authorization: Bearer <token>`. The middleware
  verifies the signature **and re-reads the user from the database**, so a changed role or deleted user takes
  effect on the next request rather than when the token expires.
- **CORS:** the API allows the origins in `CORS_ORIGIN` and exposes `Content-Disposition` so the browser can
  read the download filename.
- **CSV download:** `GET /api/tickets/export.csv` returns `text/csv` with
  `Content-Disposition: attachment; filename="tickets-export.csv"`. A plain `<a href>` can't send a Bearer
  header, so the frontend uses `fetch` with the header, turns the body into a `Blob`, and clicks a
  temporary object-URL link.
- **Errors:** the API always answers `{ "error": "<sentence a person can read>" }` with a meaningful status
  (400 invalid input or transition, 401 not signed in, 403 role/access, 404 missing, 409 duplicate).
  `src/api/client.js` turns that into an `ApiError` whose message the pages show in a banner. A 401 on an
  authenticated call logs the user out with a "session expired" note.

### Backend layout

```
backend/
  server.js               app setup, CORS, JSON parser, /api/health, 404 + central error handler
  db/pool.js              pg Pool + withTransaction(fn)
  db/schema.sql           drops + recreates every table, index and trigger
  db/seed.sql             4 users, 18 tickets, replies, events, acks (timestamps relative to NOW())
  db/run-seed.js          runs schema.sql then seed.sql; safe to repeat
  middleware/auth.js      requireAuth (Bearer JWT → req.user), requireRole, signToken
  lib/errors.js           HttpError + badRequest/forbidden/... + parseId
  lib/sla.js              targets, SQL for elapsed/target/breached/nearing, slaFromRow()
  lib/ticket-queries.js   role visibility clause, ticket SELECT, loadTicket (404/403), logEvent
  routes/auth.js          login, me, users (picker list)
  routes/tickets.js       list, export, detail, create, patch, bulk, archive/restore, replies,
                          customer-reply, collaborators
  routes/dashboard.js     summary, by status, by agent, resolved per week
  routes/alerts.js        list SLA alerts, acknowledge
```

### Frontend layout

```
frontend/src/
  main.jsx                 BrowserRouter + AuthProvider
  App.jsx                  routes; ProtectedLayout redirects to /login without a token
  api/client.js            fetch wrapper, token storage, readable errors, downloadFile, alert-change event
  api/useStaff.js          cached staff list for assignee/collaborator pickers
  context/AuthContext.jsx  token, user, login, logout, refresh via /api/auth/me
  components/Navbar.jsx    links, live SLA alert badge, user + role pill, logout
  components/ui.jsx        status/priority/SLA badges, banners, duration/date formatting
  pages/…                  Login, Dashboard, Queue, TicketDetail, Alerts
```

## 2. End-to-end request path: an agent resolves, a supervisor closes, then reopens

The example walks one ticket through the parts of the system that carry the most rules.

**Step 1: Liam (agent) clicks “Resolve” on ticket #6** in `TicketDetailPage`.

1. The page calls `api('/api/tickets/6', { method: 'PATCH', body: { status: 'resolved' } })`.
   `client.js` adds `Authorization: Bearer <jwt>` from `localStorage`.
2. Express parses JSON and `requireAuth` verifies the JWT, then runs
   `SELECT id, name, email, role FROM users WHERE id = $1`, so `req.user = { id: 2, role: 'agent', … }`.
3. The PATCH handler rejects unknown or read-only fields (400) and opens a transaction with
   `withTransaction(client => applyTicketUpdate(client, user, 6, body))`.
4. `loadTicket(..., { forUpdate: true })` runs `SELECT … FOR UPDATE`, which locks the row so two people can't
   change the same ticket at once. It also computes `reopenable` (closed less than 72h ago). No row gives
   **404**. An agent who is neither `primary_assignee_id` nor in `ticket_collaborators` gets **403**, with a
   sentence that says why.
5. Archived tickets are refused (**400**, "restore it first").
6. **Role check before lifecycle check:** `closed` by an agent is a **403** ("Only supervisors can close
   tickets…"). Here the target is `resolved`, which is allowed.
7. **Lifecycle check:** `open → resolved` is in the transition table. Anything else is a **400** naming
   the allowed next states.
8. **Side effects as SQL `SET` clauses**, computed by `statusSideEffects(from, to)`:
   - entering `pending`: `pending_started_at = NOW()`
   - leaving `pending`: `total_pending_ms += ROUND(EXTRACT(EPOCH FROM NOW() - pending_started_at) * 1000)`,
     then `pending_started_at = NULL`
   - entering `closed`: `closed_at = NOW()`
   - `resolved|closed → open`: `reopen_breach_cycle = reopen_breach_cycle + 1`, `closed_at = NULL`
9. One `UPDATE tickets SET … , updated_at = NOW() WHERE id = $n` applies everything, then
   `INSERT INTO ticket_events (…, 'status_changed', 'open', 'resolved', …)`. The commit makes the
   state change and its history atomic: there is never a status change without its event, or the reverse.
10. The handler re-reads the full ticket (`fetchTicketDetail`: ticket + assignee + collaborators + SLA
    columns + replies + events) and returns it.
11. The page replaces its state with that response, so the badges, buttons, SLA panel and timeline all
    update. It also fires `sla-alerts:changed`, and the navbar re-fetches `/api/sla-alerts` for the badge.

**Step 2: Maya (supervisor) closes it.** The same path runs. The role check passes, `resolved → closed` is
allowed, `closed_at = NOW()` is set and a `status_changed` event is written.

**Step 3: the customer writes back two days later; Maya clicks “Reopen”.** `loadTicket` computed
`reopenable = closed_at >= NOW() - INTERVAL '72 hours'` **in the database's clock**, not the browser's.
- Inside 72h: `reopen_breach_cycle` goes from 0 to 1 and `closed_at` is cleared. An SLA alert that Maya
  acknowledged for cycle 0 no longer hides the ticket, because acknowledgements are matched on
  `(ticket_id, user_id, cycle_number = tickets.reopen_breach_cycle)`.
- After 72h: **400** "cannot be reopened because it was closed more than 72 hours ago… create a new ticket
  instead". The page shows it as a red banner and nothing changes.

### The same path for a bulk action

`POST /api/tickets/bulk { action: 'close', ticketIds: [6, 1, 999] }` validates the request shape once, then
runs **each ticket in its own transaction** through the same `applyTicketUpdate`. Each one either commits or
is caught and turned into `{ ticketId, ok: false, status, reason }`, so one bad id never undoes the others:

```json
{ "action": "close", "succeeded": 1, "failed": 2, "results": [
  { "ticketId": 6,   "ok": true,  "status": 200, "reason": null },
  { "ticketId": 1,   "ok": false, "status": 400, "reason": "Invalid status transition from 'open' to 'closed'. …" },
  { "ticketId": 999, "ok": false, "status": 404, "reason": "Ticket #999 not found" } ] }
```

The Queue page lists every result with its reason, keeps the failed ones selected and reloads the page.

### Reads: the queue and SLA alerts

`GET /api/tickets` builds one parameterised `WHERE` from the query string. Every value is a `$n` parameter.
Sort columns come from a whitelist, and the priority sort is a `CASE` rank. For an agent, the clause
`primary_assignee_id = $me OR id IN (SELECT ticket_id FROM ticket_collaborators WHERE user_id = $me)` is
added. The export and the list share `buildListQuery`, so the CSV always matches what the queue shows.
Each row carries an `sla` object computed **in SQL** from the tracking columns (see `schema.md` §4), so a
page of results needs no history scan.

## 3. Response clock in one paragraph

Target by priority: urgent 1h, high 4h, medium 12h, low 24h. Active time is
`(first_responded_at or NOW()) − created_at − total_pending_ms − current pending stretch`, floored at 0. The
current stretch only counts while the ticket is pending and still unanswered. "Nearing" starts at 75% of the
target and "breached" at 100%. The first **non-internal** staff reply stamps `first_responded_at` and freezes
the clock. A simulated customer reply (`/customer-reply`) on a pending ticket moves it back to open and adds
the pause to `total_pending_ms`.

> **Known limitation of the specified formula:** `total_pending_ms` also grows for pauses that happen *after*
> the first response, and the formula subtracts all of it. A ticket answered quickly and then left pending
> can show less elapsed time than it really took (down to 0m). It never makes a breached ticket look met
> unless the pause was longer than the breach. A stricter version would keep a separate
> `pending_before_response_ms`.

## 4. What was intentionally left out

These are useful but outside the core brief. Each would fit the current design without restructuring:

| Left out | Why | How it would slot in |
|---|---|---|
| Real customer channel (email in/out, portal) | `/customer-reply` simulates the customer. Real email needs a provider, webhooks and spam handling. | An inbound webhook calling the same code as `/customer-reply`, and an outbound mailer after public replies. |
| Canned responses / macros | Nice speed-up, no rule impact. | A `canned_responses` table and a picker in the reply form. |
| CSAT ratings | Needs a customer-facing link. | A token per resolved ticket and a `ticket_ratings` table. |
| Public status page | Different audience, needs no auth. | A separate read-only route over aggregated data. |
| Tags | Category covers the brief. | A `tags` table plus a `ticket_tags` join table (many-to-many, like collaborators). |
| Knowledge base | Separate product area. | — |
| Auto-routing / round-robin assignment | A supervisor assigns by hand. Rules need team and skills data. | A function called on create that picks the least-loaded agent (the "by agent" dashboard query already computes load). |
| Ticket merging | Needs moving replies and events between tickets, which collides with the append-only log. | A `merged_into_id` column and a `merged` event, never moving old events. |
| Email digests / notifications | Needs a mail provider and a scheduler. | A cron job reading the same alert query. |
| Real-time updates (WebSockets / SSE) | Polling is enough for one team: the navbar refreshes alerts on every navigation, on change events and every 60s. | An SSE stream that emits after each committed event. |
| Password reset, user admin, SSO | Seeded accounts cover the brief. | Standard auth flows. The `users` table already has `role`. |
| Refresh tokens / token revocation list | 8h JWTs plus a database re-check of the user on every request were judged enough (see `decisions.md`). | — |
| Rate limiting on login | Should be added before real use. | `express-rate-limit` on `/api/auth/login`. |
| Automated test suite in the repo | Verified with a 60-check end-to-end script and browser walkthroughs during the build (see `ai-prompts.md`). Not committed. | Supertest against a seeded test database. |
