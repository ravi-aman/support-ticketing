# Engineering decisions

Each entry: what was chosen, what was rejected, why, and what it costs. Decisions 9–11 were **changed after
the first version** and say what changed and what prompted it.

---

## 1. Stateless JWT, re-checked against the database on every request

- **Chosen:** A signed JWT (8h expiry) carrying only the user id and role, sent as `Authorization: Bearer`.
  `requireAuth` verifies the signature, then loads `{ id, name, email, role }` from `users` on every request.
  The token is stored in `localStorage`.
- **Rejected:** (a) Server sessions in Postgres or Redis with a cookie. (b) Trusting the role inside the
  token without a database read. (c) An httpOnly cookie holding the JWT.
- **Why:** The API stays stateless and trivially horizontally scalable, with no session table to clean up.
  The frontend and API can live on different free-tier hosts without cross-site cookie and CSRF setup. The
  one database read per request means a role change or deleted user takes effect immediately, which fixes
  the usual weakness of pure JWTs.
- **Trade-offs:** `localStorage` is readable by any script on the page, so an XSS bug could steal a token
  (React escapes output, and the app renders no raw HTML, which limits that). There's no instant "log out
  everywhere": a stolen token is valid until expiry unless `JWT_SECRET` is rotated. Before real production
  use: httpOnly `SameSite` cookies on one domain, or short-lived access tokens with refresh tokens.

## 2. Plain SQL with `pg` and parameters, no ORM

- **Chosen:** Hand-written SQL through `pg`, every value a `$n` parameter, every dynamic identifier (sort
  column, direction) from a whitelist. Small helpers build shared fragments (visibility clause, SLA
  expressions, the ticket `SELECT`).
- **Rejected:** Prisma, Sequelize, TypeORM, Knex.
- **Why:** The core logic *is* SQL: computed SLA columns, `FOR UPDATE` row locks, `COUNT … FILTER`, `json_agg`
  for collaborators, `generate_series` for weekly charts, triggers, `ON CONFLICT` upserts. ORMs make each of
  these awkward or push them into raw queries anyway. Plain SQL is also what the brief asked for and what a
  reviewer can read directly.
- **Trade-offs:** No generated types or migration history. `schema.sql` is drop-and-recreate, fine for a
  seeded demo and wrong for live data. A production version would add a migration tool (node-pg-migrate,
  or plain numbered SQL files) and possibly TypeScript row types.

## 3. Pause tracking on the row (`pending_started_at` + `total_pending_ms`) instead of replaying events

- **Chosen:** Keep the finished pause total and the start of the current pause on the ticket, updated in
  the same transaction as each status change. Elapsed time is one SQL expression per row.
- **Rejected:** Deriving pending time on every read by pairing `→pending` and `pending→` events from
  `ticket_events`.
- **Why:** The queue, dashboard breaching count, alert list and navbar badge all need the clock for many
  tickets at once, and often (the badge refreshes on every navigation). Replaying history makes each of
  these a per-ticket scan of the event log. The row fields make it arithmetic, and the alert filter runs
  entirely in SQL.
- **Trade-offs:** The fields could drift from the event log if a code path changed status without
  updating them. That's mitigated by having exactly one function that produces status side effects
  (`statusSideEffects`), used by both PATCH and customer-reply, always in the same transaction as the event.
  The specified formula also subtracts pauses that happen after the first response; see the limitation note
  in `architecture.md` §3.

## 4. Bulk actions report per-ticket results instead of all-or-nothing

- **Chosen:** Validate the request shape once, then run each ticket in **its own transaction** through the
  same `applyTicketUpdate` as single edits. Return `{ ticketId, ok, status, reason }` for each.
- **Rejected:** One transaction for the whole batch that rolls back on the first failure.
- **Why:** A selection typically mixes tickets that can and can't take the action. Some aren't resolved yet,
  and agents can't close or reassign at all. All-or-nothing would make a supervisor hunt for the one bad
  ticket. Reusing `applyTicketUpdate` means bulk can never apply a rule differently from the detail page.
- **Trade-offs:** A batch can partly succeed, so the UI must show results clearly. It lists every ticket
  with its reason and keeps the failed ones selected. N transactions instead of one is slower for big
  batches, so the API caps a batch at 200 ids.

## 5. Permissions and lifecycle in the API; only immutability in the database

- **Chosen:** Role checks, the transition table and the 72h window live in Express (`lib/ticket-queries.js`,
  `routes/tickets.js`). The append-only rule is enforced by PostgreSQL triggers.
- **Rejected:** (a) All rules as triggers or row-level security. (b) All rules in the API, including
  immutability.
- **Why:** Permission and lifecycle rules need to know who is acting and must answer with a readable reason,
  which application code does naturally. The audit log is the one rule that must survive someone going
  around the API (a SQL console, a buggy future script), so it goes where nothing can bypass it.
- **Trade-offs:** A second client writing straight to the database would skip the lifecycle rules (it could
  not rewrite history, though). Deleting a ticket or user with events fails because cascades would touch
  events; we archive instead (see `schema.md` §3).

## 6. Role check before lifecycle check

- **Chosen:** When an agent asks to close a ticket, answer 403 "only supervisors can close" even if the
  ticket couldn't be closed from its current status anyway.
- **Rejected:** Validating the transition first (which would return a 400 about status).
- **Why:** The role is the real reason the agent can't do it. Telling them "resolve it first" and then, after
  they do, "you're not allowed" wastes two round trips and reads as inconsistent.
- **Trade-offs:** An agent probing the API learns a role rule before a lifecycle rule, which reveals nothing
  sensitive.

## 7. Elapsed time and SLA state computed in SQL, labelled in JS

- **Chosen:** `lib/sla.js` emits the SQL for elapsed and target ms. Every ticket query selects them, and
  `slaFromRow()` turns the two numbers into `{ state, percentUsed, remainingMs, paused, … }`.
- **Rejected:** Fetching raw timestamps and computing everything in Node, or in the browser.
- **Why:** The alert list and the breaching count must *filter* on the clock, which only works if the
  database can compute it. Using the database's `NOW()` everywhere also avoids differences between server
  and browser clocks.
- **Trade-offs:** The formula exists as SQL text in one place, and its labelling thresholds in another
  (both in `lib/sla.js`). The expression can't be indexed (see `schema.md` §5 for the scaling fix).

## 8. Filters live in the URL; all filtering, sorting and paging happen on the server

- **Chosen:** The Queue page keeps `q`, `status`, `priority`, `category`, `assignee_id`, `include_archived`,
  `sort`, `order`, `page` and `limit` in the query string and sends them straight to `GET /api/tickets`. The
  CSV export sends the same parameters minus paging.
- **Rejected:** Loading all tickets once and filtering in React.
- **Why:** Agent scoping must be enforced by the server anyway, so client-side filtering would duplicate it.
  Totals and pages stay correct at any volume, and the export provably matches the screen because it uses
  the same `buildListQuery`. URL state also makes views bookmarkable, lets the dashboard link into filtered
  queues, and makes the back button work.
- **Trade-offs:** Every filter change is a request. Typing in search is debounced (350 ms).

## 9. (Refined) Where to return after login

- **First version:** Whenever a signed-out visitor hit a protected page, `ProtectedLayout` stored the page
  in router state, and login sent the user back there.
- **Problem found:** In the browser walkthrough, the supervisor logged out on ticket #5 and the agent Liam
  then signed in. He landed on #5, a ticket he can't access, and saw an access error as his first screen.
- **Changed to:** Remember the page only when the session *expired* or the visitor arrived signed out. A
  deliberate logout clears it (`signedOutManually` in `AuthContext`), so the next person starts on the
  Dashboard.
- **Why this is the right line:** Expiry interrupts the *same* person mid-task, who wants to resume. A
  deliberate logout usually means a *different* person is next, on a shared desk.

## 10. (Reversed) Styling: Tailwind v3-style component classes → Tailwind v4 `@utility`

- **First version:** Shared classes (`.btn`, `.btn-primary`, `.input`, `.card` …) written in
  `@layer components { … }`, with `.btn-primary` doing `@apply btn …`.
- **Problem found:** The project installs Tailwind v4, where `@apply` can't reference classes defined in
  `@layer components`. They must be declared with `@utility`.
- **Changed to:** Each shared class is an `@utility` block. Variants compose (`btn-primary` applies `btn`),
  and pages use plain class names.
- **Trade-off:** It ties the stylesheet to v4. Downgrading to v3 would need the old form.

## 11. (Refined) Seeded data must agree with the clock rules

- **First version:** Seed ticket #4 had a `pending → open` step from a customer reply recorded in its
  events, but `total_pending_ms = 0`.
- **Problem found:** While checking every seeded ticket's clock by hand against the formula, #4's events
  implied 17 hours of finished pause that the row didn't have.
- **Changed to:** The first pending stretch was removed from #4's events, so the row and its history agree.
  Every ticket's expected SLA state is now noted in a comment in `seed.sql`, and the end-to-end script
  asserts those states (breached, nearing, met, on track, paused).
- **Lesson:** Denormalised fields (decision 3) need the seed to obey the same rules as the code, or the demo
  shows numbers no code path could produce.

## 12. Lightweight charts with plain HTML/CSS

- **Chosen:** Dashboard bars are `div`s with percentage heights or widths.
- **Rejected:** Recharts, Chart.js or similar.
- **Why:** Two small charts (status breakdown, 8 weekly bars) don't justify ~100 KB of extra JavaScript. Plain
  elements inherit the Tailwind theme and are easy to read, and the brief asked for this.
- **Trade-offs:** No tooltips beyond `title`, no animation and no axes. Fine for an internal dashboard.
