# Plan

Budget: **about 12 hours**, worked as roughly **2 hours a day across one week**.

## 1. Build order: vertical slices

Each session ends with something that runs end to end and is committed. Work isn't layered as "all the
backend, then all the frontend", because that leaves nothing demonstrable until the last day. The order
follows dependency and risk: the rules that are hardest to get right, and that everything else leans on,
come first.

| Session | Time | Slice | Done when |
|---|---|---|---|
| 1 | 2h | **Database + seed + auth + roles.** `schema.sql` with every constraint and the immutability triggers; a re-runnable seed with relative timestamps; login/JWT/`me`; `requireAuth`; the agent visibility clause; `loadTicket` 404/403. | `npm run seed` works twice in a row; agents get 403 on other agents' tickets; a raw `UPDATE ticket_events` is refused. |
| 2 | 2h | **Lifecycle, replies, immutable timeline.** Transition table; role-before-lifecycle checks; pending pause bookkeeping; 72h reopen window; `reopen_breach_cycle`; replies and internal notes; `first_responded_at`; customer reply; collaborators; archive/restore; every change writes its event in the same transaction. | Scripted calls walk a ticket through new→open→pending→(customer reply)→open→resolved→closed→open; every step has an event; invalid steps return 400/403 with reasons. |
| 3 | 2h | **Queue + bulk + CSV + dashboard + SLA alerts.** Search/filters/sort/paging with one shared query builder; per-ticket bulk results; CSV with the same filters; SLA elapsed time in SQL; alert list and per-cycle acks; dashboard aggregates. | The end-to-end script passes (60 checks); seeded breached/nearing tickets appear in the right places; an acknowledged alert comes back after a reopen. |
| 4 | 2h | **Frontend shell + queue.** Vite + Tailwind, API client, auth context, protected routes, navbar with alert badge, login with demo buttons, dashboard, queue with filters in the URL, create form, bulk results, CSV download through `fetch` + `Blob`. | `npm run build` is clean; a supervisor and an agent can both work the queue in the browser. |
| 5 | 2h | **Ticket detail + alerts page.** Edit form, status buttons, simulated customer reply, SLA panel, assignment, collaborators, replies, read-only timeline; alerts with acknowledge; error banners for every server refusal. | Browser walkthrough as Maya and as Liam: refusals show the server's reason; the badge count drops after an acknowledgement. |
| 6 | 2h | **Docs + free-tier deployment + buffer.** The five `docs/` files and `SUBMISSION.md`; deploy the database, API and static frontend; smoke-test the live URL; fix whatever deployment uncovers. | Live URL works with the seeded accounts; checklist in `SUBMISSION.md` complete. |

Why this order:

- **Data model first.** Every later rule (pause time, reopen cycles, acknowledgements) needs a column, and
  changing the schema late means re-seeding and rewriting queries.
- **Roles before features.** Adding the visibility check to every route afterwards is how one route gets
  missed. Writing `loadTicket` (404 + 403) first means each new single-ticket route gets it for free.
- **Lifecycle before the queue.** The queue, dashboard and alerts all *read* fields that the lifecycle
  *writes*. Reading them before the writers are correct means debugging both at once.
- **Backend fully before the UI.** The UI is thin over the API. With a finished, scripted-tested API, the
  frontend sessions are plain wiring and layout.
- **Deployment last but with buffer.** Free tiers have surprises (cold starts, TLS to the database, SPA
  rewrites), so session 6 keeps slack for them.

## 2. Estimated vs. actual

> **Fill in from your own sessions.** The table records the estimate, and what the commit history shows
> for the AI-assisted build. Add your own wall-clock times, review time and deployment time.

| Slice | Estimate | Actual (from commits, AI-assisted) | Your notes / timestamps |
|---|---|---|---|
| DB + seed + auth/roles | 2h | Built together with slices 2–3 in one sitting; backend committed `735e56b` on 2026-12-08 11:20 IST | _your session start/end_ |
| Lifecycle, replies, timeline | 2h | (same commit) | |
| Queue, bulk, CSV, dashboard, alerts | 2h | (same commit); 60-check end-to-end script passed before committing | |
| Frontend shell + queue | 2h | Frontend committed `d8e0b26` on 2026-12-08 11:58 IST | |
| Ticket detail + alerts | 2h | (same commit); browser walkthrough as supervisor and agent | |
| Docs + deployment | 2h | Docs in the commit after `d8e0b26`; **deployment not yet done**. Add your own deployment time | _deployment date, issues, time spent_ |

What took longer than expected, and why:

- **SLA edge cases in the seed.** Seed timestamps had to be relative to `NOW()`, and one seeded ticket had a
  pending stretch that didn't match its `total_pending_ms`. It was caught by re-deriving every ticket's
  clock by hand and fixed by removing the inconsistent events.
- **Tailwind v4 differences.** Custom component classes written v3-style (`@layer components` with
  `@apply` between custom classes) don't work in v4. They had to become `@utility` blocks.
- **Small UX bugs that only appear in a real browser**, such as logout carrying the previous user's page
  into the next sign-in. A scripted API test can't see these.

## 3. What to cut first if short on time

Cut from the top. Never cut the bottom block.

**Cut first (polish):**

1. Per-page extras: the status bars on the dashboard list, "+N collaborators" hints, relative times.
2. Editable ticket details on the detail page (keep status, assignment and replies).
3. Per-page size selector and sort direction (keep sensible defaults).
4. CSV formula-injection guard and the wider CSV column set (keep a basic export).
5. Dashboard "by agent" table and 8-week chart (keep the four summary numbers).
6. Simulated customer reply button in the UI (the endpoint stays, testable with curl).

**Cut next (still valuable):**

7. Bulk reassign (keep bulk close, which exercises the same per-ticket result path).
8. Collaborator *removal* UI (keep add).
9. Archive/restore UI.

**Never cut (the brief's core):**

- Server-side role enforcement on **every** route (403s for agents outside their tickets; no reassign or close).
- The lifecycle transition table and the 72h reopen window.
- The pending pause and response clock, and `first_responded_at`.
- Append-only `ticket_events` enforced by triggers, written in the same transaction as each change.
- Queue search and filters with agent scoping, server-side, with pagination.
- Bulk actions returning per-ticket results; SLA alerts with per-cycle acknowledgement.
- A re-runnable seed and the demo accounts, so a reviewer can see all of the above in minutes.
