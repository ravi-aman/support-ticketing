# AI prompt log

The system was built with an AI coding assistant (Claude Code) working in a local terminal: it wrote files,
ran commands, started a throwaway PostgreSQL and drove a browser. Below are the prompts in the order they
were given, grouped by goal, with what worked, what came out wrong, and how each problem was found and fixed.

> The full prompt texts are long specifications. They are summarised here. Paste the originals below each
> summary if your submission needs the verbatim text.

---

## A. Backend & Database Schema

### Prompt A1: Build the backend

> "Build the complete backend and database layer for a shared Customer Support Ticketing system using
> Node.js, Express, and PostgreSQL (using `pg` and parameterized SQL queries)…" followed by the full spec:
> file list, roles and permissions, six tables with exact columns, immutability triggers, seed contents,
> lifecycle and response-clock rules, and every endpoint. Pointed at the empty GitHub repo.

**What worked**
- The assistant produced the full file set, plus three small helpers (`lib/errors.js`, `lib/sla.js`,
  `lib/ticket-queries.js`) so the role check, SLA SQL and event logging were each written once.
- It put every single-ticket route behind one `loadTicket()` that returns 404 or 403. That makes "agents get
  403 on any ticket they aren't on" structural rather than per-route.
- It used one `applyTicketUpdate()` for both PATCH and bulk, so bulk can't drift from single edits.

**What came out wrong or incomplete, and the fixes**

| # | Problem | How it was found | Fix |
|---|---|---|---|
| 1 | **Seed ticket #4 contradicted the clock rules:** its events showed a pause and a customer reply resuming it, but `total_pending_ms` was 0. | Checking each seeded ticket's expected SLA state by hand against the formula. | The inconsistent pending stretch was removed from #4's events, and each seeded ticket's expected state is commented in `seed.sql`. |
| 2 | **SLA alert query failed in PostgreSQL:** `ORDER BY` used the output aliases `sla_elapsed_ms / sla_target_ms` inside an expression, which Postgres doesn't allow. | Reviewing the query before running it. | The ordering repeats the SQL expressions from `lib/sla.js`. |
| 3 | **A made-up bcrypt "dummy hash"** (used to keep login timing even for unknown emails) wasn't a valid hash, so `bcrypt.compare` would have errored. | Code review. | Replaced with a real hash generated with `bcryptjs`. |
| 4 | **Agent close refusal was worded for the wrong case:** "mark it resolved and a supervisor will close it" was shown even when the ticket was already resolved. | Seen in the browser during frontend testing (A2 below). | Reworded to "Only supervisors can close tickets. Agents can resolve a ticket; a supervisor then closes it." |

**How it was verified**
- A local PostgreSQL (19 beta build from `embedded-postgres`, no Docker needed) was started, and `npm run seed` was run
  **twice** to prove it's re-runnable (4 users, 18 tickets, 27 replies, 83 events each time).
- A 60-check end-to-end script covered:
  - login, 401s, supervisor vs. agent visibility, search, multi-value filters, the unassigned filter and
    priority sort
  - every allowed and rejected transition, 403 for an agent reassigning, unassigning or closing
  - the pending pause adding ≥1s to `total_pending_ms` after a customer reply
  - internal notes not stamping `first_responded_at` while public replies do
  - reopening within 72h (cycle +1, `closed_at` cleared) and refusing after 72h
  - collaborator add, duplicate (409) and remove (404 when missing); archive blocking edits; restore
  - mixed bulk results (200/400/404/400); agent bulk reassign returning 403 per ticket
  - CSV headers, the dashboard shape and agent scoping
  - alert hiding by acknowledgement, and an acknowledged cycle-0 alert reappearing after a reopen
  All 60 passed.
- A direct `UPDATE` and `DELETE` on `ticket_events` were both refused by the triggers with the exact
  message from the spec.

### Prompt A2: Commit and push

> "and commit push to this repo and do not commit as ravi-aman not coauthred with claude"

**What happened:** The assistant committed with the local git identity, without a co-author trailer, and
pushed `main`. The instruction was ambiguous, and the assistant said in its reply how it had read it.

---

## B. Frontend UI

### Prompt B1: Build the frontend

> "Build a clean, straightforward, internal company frontend for the Support Ticketing system using React
> (Vite) and Tailwind CSS… avoid overly ornate animations, complex multi-panel layouts, or heavy third-party
> chart libraries…" followed by the full spec: file list, login with demo buttons, protected routes, navbar
> with live alert badge, dashboard, queue with server-side filters, create, bulk with per-ticket results,
> authenticated CSV, ticket detail with lifecycle, collaborators, replies and timeline, and the alerts page.

**What worked**
- Thin client: every rule stays on the server, and the UI shows the server's message in a banner. Buttons
  for actions an agent can't take are still shown, labelled ("Supervisors only", "72h reopen window has
  passed"), so the refusal path is visible as the spec asked.
- Queue filters in the URL, sent unchanged to the API and to the CSV export.
- The CSV download uses `fetch` + `Blob` so the Bearer header is sent.

**What came out wrong or incomplete, and the fixes**

| # | Problem | How it was found | Fix |
|---|---|---|---|
| 1 | **Shared CSS classes written for Tailwind v3** (`@layer components` with `@apply` between custom classes) don't work in Tailwind v4, which was installed. | Caught before the first build by checking the installed version against the syntax. | Rewritten as `@utility` blocks (see decision 10). |
| 2 | **Logout carried the old page into the next sign-in:** after the supervisor logged out on ticket #5, the agent signing in next landed on #5 and saw an access error. | Browser walkthrough switching accounts. | Only expired sessions remember the page; a deliberate logout starts the next user on the Dashboard (decision 9). Re-tested in the browser. |
| 3 | The backend close-refusal wording (A1 #4) | Same walkthrough. | Fixed in the backend. |

**How it was verified**
- `npm run build` was clean.
- Browser walkthrough against the seeded API:
  - signed-out redirect to `/login`, then one-click supervisor sign-in
  - queue with SLA badges and the create form (assigning to an agent)
  - dashboard cards, status list, agent table and the 8-week chart
  - alerts: acknowledging #18 removed it and the navbar badge went from 6 to 5
  - ticket #5: "Simulate Customer Reply" moved it from pending to open, with the reply and events shown
  - as agent Liam: "Close" on #6 showed the server's 403 in a red banner, and bulk close on two tickets
    listed one 403 and one "already closed" result
  - CSV request returned 200, `text/csv` and `filename="tickets-export.csv"`
- Console check: the only errors were the expected 403s, plus `useAuth` errors that appeared while Vite
  hot-swapped the auth file mid-session. Later fresh page loads worked normally.

---

## C. Documentation & Submission

### Prompt C1: Write the docs

> "Generate the required project documentation files…" listing `docs/architecture.md`, `docs/schema.md`,
> `docs/plan.md`, `docs/decisions.md`, `docs/ai-prompts.md` and `SUBMISSION.md`, with the content each must
> cover.

**What worked:** The docs are written from the code that exists: real file names, indexes, error messages,
commit hashes and test results. Where the brief suggested an example that didn't happen in this build
(for instance a chart library considered and dropped), the docs record the reversals that actually happened
instead (decisions 9–11).

**Kept honest on purpose**
- `plan.md` gives the planned 6 × 2h split, plus the commit timestamps for what was actually built. Your own
  session times are left as fill-ins.
- `SUBMISSION.md` marks the repository URL, live URL and deployment notes for you to complete: the app had
  not been deployed when these docs were written.

---

## Lessons about prompting

1. **Long, exact specs work well for structure, but edge cases still need checking.** The spec named the
   reopen-cycle and acknowledgement rule precisely, and the code followed it. Proving it still needed a
   script that acknowledges, reopens and checks the alert comes back.
2. **Check in three ways.** Of the six defects above:
   - three were caught by reviewing the generated code before running it (the invalid hash, the alias in
     `ORDER BY`, the Tailwind syntax)
   - one by checking the seed data by hand
   - two only showed up in a real browser (the logout redirect and the close wording)
   No single method would have caught all six.
3. **Seeds are code.** Asking for "breaching and nearing tickets" produced plausible data. Making it
   *consistent* with the clock needed a hand check.
