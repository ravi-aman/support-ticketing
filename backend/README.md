# Support Ticketing API

Express + PostgreSQL (`pg`, parameterised SQL) backend for a shared customer support queue.

## Setup

```bash
cd backend
npm install
cp .env.example .env        # set DATABASE_URL and JWT_SECRET
npm run seed                # drops + recreates tables, loads seed data (safe to re-run)
npm run dev                 # http://localhost:4000
```

Seed accounts (password `Password123!` for all):

| Name | Email | Role |
|---|---|---|
| Maya Patel | maya@supportqueue.local | supervisor |
| Liam Chen | liam@supportqueue.local | agent |
| Sofia Rivera | sofia@supportqueue.local | agent |
| Noah Kim | noah@supportqueue.local | agent |

Seed timestamps are relative to the moment you seed, so breached / nearing SLA tickets and the
72-hour reopen window are always demonstrable. Re-seed to reset them.

## Endpoints

All except `/api/health` and `/api/auth/login` need `Authorization: Bearer <token>`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | DB ping |
| POST | `/api/auth/login` | `{ email, password }` → `{ token, user }` |
| GET | `/api/auth/me` | current user |
| GET | `/api/auth/users` | staff list for assignee / collaborator pickers |
| GET | `/api/tickets` | `q`, `status`, `priority`, `category` (comma lists allowed), `assignee_id` (id or `unassigned`), `include_archived`, `sort` (`created_at`/`priority`/`updated_at`), `order`, `page`, `limit` (≤100) |
| GET | `/api/tickets/export.csv` | same filters, no paging |
| GET | `/api/tickets/:id` | ticket + collaborators + replies + events |
| POST | `/api/tickets` | create |
| PATCH | `/api/tickets/:id` | `subject`, `description`, `requester_name`, `requester_email`, `priority`, `category`, `status`, `primary_assignee_id` |
| POST | `/api/tickets/:id/archive`, `/restore` | |
| POST | `/api/tickets/:id/replies` | `{ body, is_internal }` |
| POST | `/api/tickets/:id/customer-reply` | `{ body }`; reopens a pending ticket |
| POST | `/api/tickets/:id/collaborators` | `{ user_id }` (agents only) |
| DELETE | `/api/tickets/:id/collaborators/:userId` | |
| POST | `/api/tickets/bulk` | `{ action: 'reassign' \| 'close', ticketIds, assigneeId? }` → per-ticket results |
| GET | `/api/dashboard` | summary, byStatus, byAgent, resolvedLast8Weeks |
| GET | `/api/sla-alerts` | breached / nearing tickets not yet acknowledged this cycle |
| POST | `/api/sla-alerts/:ticketId/ack` | acknowledge for the current breach cycle |

## Rules enforced on the server

- **Agents** only see and act on tickets they are the primary assignee or a collaborator on (403 otherwise),
  cannot change the primary assignee, and cannot close tickets. **Supervisors** can do everything.
- **Transitions:** new→open; open→pending/resolved; pending→open; resolved→open/closed; closed→open only
  within 72 hours of `closed_at`. Anything else is a 400 with the reason.
- **Response clock:** active time = (first response or now − created) − total pending − current pending,
  floored at 0. Targets: urgent 1h, high 4h, medium 12h, low 24h; "nearing" at 75%.
  Entering `pending` starts the pause, leaving it adds the pause to `total_pending_ms`.
  The first non-internal staff reply sets `first_responded_at`.
- **Reopening** (resolved/closed → open) increments `reopen_breach_cycle`, so an acknowledged SLA alert
  comes back if the reopened ticket breaches again.
- **Archived tickets** are hidden unless `include_archived=true` and must be restored before they can be
  edited, replied to or have collaborators changed.
- **`ticket_events` is append-only**: database triggers reject any UPDATE or DELETE. (Because of that, a
  ticket or user that has events cannot be hard-deleted; archive instead.)
- **Dashboard** numbers follow the same role scope (an agent sees their own tickets); "resolved" counts come
  from `status_changed → resolved` timeline events.
