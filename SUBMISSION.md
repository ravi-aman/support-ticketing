# Submission: Support Ticketing System

React (Vite) + Tailwind CSS frontend · Node.js + Express API · PostgreSQL.

## Public GitHub repository

> ✏️ **Paste your repository URL here:**
>
> `https://github.com/<your-account>/support-ticketing`

## Live deployed application

> ✏️ **Paste your live URLs here once deployed:**
>
> - Frontend: `https://<your-frontend-host>`
> - API health check: `https://<your-api-host>/api/health` (should return `{"status":"ok","database":"up",…}`)

## Seeded demo credentials

All accounts use the password **`Password123!`**. The login page also has one-click buttons for each.

| Role | Name | Email | Password |
|---|---|---|---|
| `supervisor` | Maya Patel | `maya@supportqueue.local` | `Password123!` |
| `agent` | Liam Chen | `liam@supportqueue.local` | `Password123!` |
| `agent` | Sofia Rivera | `sofia@supportqueue.local` | `Password123!` |
| `agent` | Noah Kim | `noah@supportqueue.local` | `Password123!` |

Seed timestamps are relative to the moment the seed runs. Re-run `npm run seed` before a demo so the
breached and nearing SLA tickets and the 72-hour reopen example are fresh. Useful tickets to try:

| Ticket | Shows |
|---|---|
| #1 | Urgent, unanswered 3h: breached. Maya already acknowledged it (hidden for her, visible for Liam). |
| #2, #9, #13 | Nearing their SLA target. |
| #7 | Closed 30h ago: can be reopened (cycle goes 0 → 1). |
| #8 | Closed 10 days ago: reopen is refused (72-hour rule). |
| #14 | Reopened (cycle 1) and breached again, so the alert came back despite cycle-0 acknowledgements. |
| #17 | Pending with earlier pause time: the clock is paused. |
| #10, #13 | Have collaborators (Sofia, Liam): visible to them as agents. |
| #11, #12 | Archived (tick "Include archived" in the queue). |

## Free-tier hosting and cold starts

A suggested free setup (any equivalent works):

| Piece | Host | Notes |
|---|---|---|
| PostgreSQL | Supabase, Neon or Render Postgres | Copy the connection string. Supabase/Neon need TLS. |
| API | Render Web Service (Node) | Root directory `backend`, build `npm install`, start `npm start`. |
| Frontend | Render Static Site, Netlify, Vercel or Cloudflare Pages | Root directory `frontend`, build `npm run build`, publish `dist`. |

**Cold starts.** Free tiers sleep when idle. Render's free web services spin down after about 15 minutes
without traffic, and the **first request then takes about 30–60+ seconds** while the service starts. Free
Supabase projects pause after a period of inactivity and must be resumed from their dashboard; Neon
suspends compute and wakes in a second or two. If the login page says *"Cannot reach the API… Is the
backend running?"*, or the first sign-in hangs, open `/api/health` on the API, wait for it to answer, then
try again.

**Environment variables.**

API (`backend/.env`, or the host's environment settings; see `backend/.env.example`):

| Variable | Value |
|---|---|
| `DATABASE_URL` | the managed Postgres connection string |
| `DATABASE_SSL` | `true` for Supabase, Neon or Render external connections |
| `JWT_SECRET` | a long random string (the API refuses to start without it) |
| `JWT_EXPIRES_IN` | optional, default `8h` |
| `CORS_ORIGIN` | the frontend's exact origin, e.g. `https://support-queue.onrender.com` (comma-separate several) |
| `PORT` | set by the host automatically on Render |

Frontend (set **at build time**, so redeploy after changing it):

| Variable | Value |
|---|---|
| `VITE_API_URL` | the API's base URL, no trailing slash, e.g. `https://support-queue-api.onrender.com` |

**Seeding the hosted database.** Run once from your machine against the hosted database. It drops and
recreates every table, so never run it against data you want to keep:

```powershell
cd backend
$env:DATABASE_URL = "<hosted connection string>"; $env:DATABASE_SSL = "true"; npm run seed
```

**Deployment pitfalls to check:**
- **SPA rewrites:** the static host must serve `index.html` for every path, or refreshing `/tickets/5`
  returns 404. On Render Static Site, add a rewrite `/*` → `/index.html`. On Netlify, add a
  `_redirects` file containing `/* /index.html 200`.
- **CORS:** `CORS_ORIGIN` must match the frontend origin exactly (scheme + host, no trailing slash).
- **Mixed content:** an HTTPS frontend can't call an HTTP API. Use the host's `https://` URL in
  `VITE_API_URL`.
- **Supabase pooler:** if connections run out, use the transaction-mode pooler connection string.

> ✏️ **Deployment issues you hit:** _note what actually happened when you deployed (e.g. first-request
> delay, CORS mismatch, missing rewrite) and how you fixed it._

## Verification checklist

Features (grouped into the 10 areas of the brief). ✅ = verified locally during the build by the
60-check API script and/or the browser walkthrough described in `docs/ai-prompts.md`.

- [x] **1. Accounts, login and roles:** JWT login, `/api/auth/me`, supervisor vs. agent; every rule enforced
  on the server (agents: 403 outside their tickets, no reassign or unassign, no close).
- [x] **2. Ticket create and edit:** create (agents assign to themselves, supervisors choose); edit subject,
  description, requester, priority, category; archive and restore.
- [x] **3. Lifecycle:** only `new→open`, `open→pending/resolved`, `pending→open`, `resolved→open/closed`,
  and `closed→open` within 72h; everything else returns 400 with the reason.
- [x] **4. Response clock and SLA:** targets 1/4/12/24h; pending pauses the clock (`pending_started_at` →
  `total_pending_ms`); the first public reply stops it; nearing at 75%, breached at 100%.
- [x] **5. Replies:** public replies vs. internal notes; simulated customer reply that resumes a pending
  ticket.
- [x] **6. Assignment and collaborators:** supervisor reassigns; agents add or remove agent collaborators;
  collaborators can see and work the ticket.
- [x] **7. Immutable timeline:** every change writes a `ticket_events` row in the same transaction;
  `UPDATE`/`DELETE` are refused by the database triggers.
- [x] **8. Queue:** server-side search, status/priority/category/assignee filters, include-archived, sort
  (created, updated, priority), pagination with totals; agent scoping.
- [x] **9. Bulk actions and CSV:** bulk close and reassign with per-ticket `ok`/`status`/`reason`; CSV export
  with the same filters and scoping, downloaded with the Bearer token.
- [x] **10. Dashboard and SLA alerts:** four summary metrics, by status, by agent, resolved per week for 8
  weeks; alert list with acknowledgement per breach cycle; navbar badge.

Repository and docs:

- [ ] **Incremental Git commits.** So far: `735e56b` backend, `d8e0b26` frontend, then the docs commit.
  ✏️ _If your brief expects more granular history, add your own follow-up commits (e.g. deployment config,
  fixes found after deploying)._
- [x] `docs/architecture.md`: pieces, request path, what was left out
- [x] `docs/schema.md`: tables, relationships, database vs. app rules, tracking fields, 100× scaling
- [x] `docs/plan.md`: session split, build order, estimate vs. actual, cut list
- [x] `docs/decisions.md`: 12 decisions, including reversed and refined ones
- [x] `docs/ai-prompts.md`: prompts by goal, failures and how they were fixed and verified
- [ ] **Live deployment smoke test** (✏️ after deploying): sign in as Maya and as Liam on the live URL;
  check the queue, a status change, the alert badge and the CSV download.

## Running locally

```powershell
cd backend
copy .env.example .env      # set DATABASE_URL and JWT_SECRET
npm install
npm run seed
npm run dev                 # http://localhost:4000
```

```powershell
cd frontend
copy .env.example .env      # VITE_API_URL=http://localhost:4000
npm install
npm run dev                 # http://localhost:5173
```
