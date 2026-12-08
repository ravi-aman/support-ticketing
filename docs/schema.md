# Database schema

PostgreSQL. Source of truth: [`backend/db/schema.sql`](../backend/db/schema.sql). It drops and recreates
everything, so `npm run seed` always gives a clean, known state.

## 1. Tables

### `users`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SERIAL` | **PK** |
| `name` | `TEXT` | `NOT NULL` |
| `email` | `TEXT` | `NOT NULL`, **`UNIQUE`** |
| `password_hash` | `TEXT` | `NOT NULL` (bcrypt, cost 10) |
| `role` | `TEXT` | `NOT NULL`, `CHECK (role IN ('supervisor','agent'))` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

### `tickets`

| Column | Type | Constraints / meaning |
|---|---|---|
| `id` | `SERIAL` | **PK** |
| `subject` | `TEXT` | `NOT NULL` |
| `description` | `TEXT` | `NOT NULL` |
| `requester_name` | `TEXT` | `NOT NULL` |
| `requester_email` | `TEXT` | `NOT NULL` (format checked in the API) |
| `priority` | `TEXT` | `NOT NULL`, `CHECK (priority IN ('low','medium','high','urgent'))` |
| `category` | `TEXT` | `NOT NULL`, `CHECK (category IN ('bug','billing','how_to','other'))` |
| `status` | `TEXT` | `NOT NULL DEFAULT 'new'`, `CHECK (status IN ('new','open','pending','resolved','closed'))` |
| `primary_assignee_id` | `INTEGER` | **FK → `users(id)` `ON DELETE SET NULL`**; `NULL` = unassigned |
| `archived_at` | `TIMESTAMPTZ` | `NULL` = live; set = archived (soft delete) |
| `closed_at` | `TIMESTAMPTZ` | set on `→ closed`, cleared on reopen |
| `pending_started_at` | `TIMESTAMPTZ` | start of the current pending stretch, else `NULL` |
| `total_pending_ms` | `BIGINT` | `NOT NULL DEFAULT 0`, finished pending time |
| `first_responded_at` | `TIMESTAMPTZ` | first non-internal staff reply |
| `reopen_breach_cycle` | `INTEGER` | `NOT NULL DEFAULT 0`, +1 on every reopen |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()`, bumped by every change, reply or collaborator edit |

Indexes: `tickets_primary_assignee_idx (primary_assignee_id)`, `tickets_status_idx (status)`,
`tickets_created_at_idx (created_at)`, `tickets_updated_at_idx (updated_at)`.

### `ticket_collaborators` (join table)

| Column | Type | Constraints |
|---|---|---|
| `ticket_id` | `INTEGER` | `NOT NULL`, **FK → `tickets(id)` `ON DELETE CASCADE`** |
| `user_id` | `INTEGER` | `NOT NULL`, **FK → `users(id)` `ON DELETE CASCADE`** |
| `added_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| | | **PK `(ticket_id, user_id)`**, so a person can't be added twice |

Index: `ticket_collaborators_user_idx (user_id)`. The agent visibility check looks up by user, and the
primary key already covers lookups by ticket.

### `ticket_replies`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SERIAL` | **PK** |
| `ticket_id` | `INTEGER` | `NOT NULL`, **FK → `tickets(id)` `ON DELETE CASCADE`** |
| `author_id` | `INTEGER` | **FK → `users(id)` `ON DELETE SET NULL`**; `NULL` for a customer reply |
| `requester_author_name` | `TEXT` | set for customer replies |
| `body` | `TEXT` | `NOT NULL` |
| `is_internal` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` (internal note = staff only) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

Index: `ticket_replies_ticket_idx (ticket_id, created_at, id)`, which matches the detail view's
`ORDER BY created_at, id`.

### `ticket_events` (append-only audit log)

| Column | Type | Constraints |
|---|---|---|
| `id` | `SERIAL` | **PK** |
| `ticket_id` | `INTEGER` | `NOT NULL`, **FK → `tickets(id)` `ON DELETE CASCADE`** |
| `actor_id` | `INTEGER` | **FK → `users(id)` `ON DELETE SET NULL`**; `NULL` = customer/system |
| `event_type` | `TEXT` | `NOT NULL`, `CHECK (event_type IN ('created','updated','status_changed','reassigned','reply_added','collaborator_added','collaborator_removed','archived','restored'))` |
| `old_value`, `new_value` | `TEXT` | e.g. `'open'→'resolved'`, old/new assignee id, JSON of changed fields for `updated` |
| `details` | `TEXT` | human-readable sentence |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |

Indexes: `ticket_events_ticket_idx (ticket_id, created_at, id)` for the timeline, and
`ticket_events_status_idx (event_type, new_value, created_at)` for "resolved this week" and the 8-week chart.

Triggers: `prevent_ticket_events_update` (`BEFORE UPDATE`) and `prevent_ticket_events_delete`
(`BEFORE DELETE`), both `FOR EACH ROW EXECUTE FUNCTION ticket_events_immutable()`, which runs
`RAISE EXCEPTION 'ticket_events is immutable and cannot be modified or deleted'`.

### `sla_alert_acks`

| Column | Type | Constraints |
|---|---|---|
| `id` | `SERIAL` | **PK** |
| `ticket_id` | `INTEGER` | `NOT NULL`, **FK → `tickets(id)` `ON DELETE CASCADE`** |
| `user_id` | `INTEGER` | `NOT NULL`, **FK → `users(id)` `ON DELETE CASCADE`** |
| `cycle_number` | `INTEGER` | `NOT NULL DEFAULT 0`, the ticket's `reopen_breach_cycle` when acknowledged |
| `acknowledged_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` |
| | | **`UNIQUE (ticket_id, user_id, cycle_number)`** |

Acknowledging is an upsert (`ON CONFLICT … DO UPDATE SET acknowledged_at = NOW()`), so pressing twice is harmless.

## 2. Relationships

```
users 1 ──< tickets.primary_assignee_id         one user is primary on many tickets (nullable)
users >──< tickets  via ticket_collaborators    many-to-many: a ticket has many collaborators,
                                                an agent collaborates on many tickets
tickets 1 ──< ticket_replies                    one-to-many
users   1 ──< ticket_replies.author_id          one-to-many (nullable: customer replies)
tickets 1 ──< ticket_events                     one-to-many (append-only)
users   1 ──< ticket_events.actor_id            one-to-many (nullable: customer/system)
tickets 1 ──< sla_alert_acks >── 1 users        an ack belongs to one ticket and one user, per cycle
```

`ticket_collaborators` is the only join table. Its composite primary key is the relationship itself, so it
needs no surrogate id.

## 3. Where each rule lives

| Rule | Database | Application (Express) |
|---|---|---|
| Allowed values of role, priority, category, status, event type | `CHECK` | Also validated first, for friendlier 400 messages |
| Unique email; one collaborator row per person; one ack per user per cycle | `UNIQUE` / composite PK | Duplicate collaborator → 409 checked first; ack uses `ON CONFLICT` |
| References point at real rows; cascades and `SET NULL` on delete | Foreign keys | — |
| History can't be edited or deleted | **Triggers** on `ticket_events`; holds even for someone with a SQL console | The API has no update/delete path for events |
| Who may see or act on a ticket (supervisor: all; agent: primary or collaborator) | — | `addVisibility()` on every list/export/dashboard/alert query; `loadTicket()` 403 on every single-ticket route |
| Agents can't reassign or unassign, and can't close | — | `applyTicketUpdate()`: 403 with the reason |
| Valid transitions: `new→open`, `open→pending/resolved`, `pending→open`, `resolved→open/closed`, `closed→open` | — | `TRANSITIONS` table + `assertTransition()`: 400 with the allowed next states |
| Closed tickets reopen only within 72h | — | `reopenable` computed in SQL with the database clock; 400 otherwise |
| Pending pause bookkeeping, `first_responded_at`, `reopen_breach_cycle`, `closed_at` | — | `statusSideEffects()` and the reply/customer-reply handlers, in the same transaction as the event |
| A change and its event are written together | Transaction (`BEGIN … COMMIT`) | `withTransaction()` |
| Bulk actions evaluated one ticket at a time | — | One transaction per ticket; failures collected, never rolled into each other |
| SLA thresholds: nearing ≥ 75%, breached ≥ 100% | — (the elapsed time is computed *in* SQL) | `lib/sla.js` builds the SQL; `slaFromRow()` labels the result |
| Archived tickets are read-only until restored | — | 400 in the update, reply and collaborator routes |

Why the lifecycle and permissions aren't triggers: they depend on **who** is acting (a role the database
doesn't know per connection) and need **readable reasons** in the response. In application code they're
easy to read, test and change, and every write goes through the one API. The audit log is the exception:
it must hold even against someone bypassing the API, so it's enforced in the database.

A side effect of strict immutability is that deleting a ticket or a user that has events fails. The
cascade/`SET NULL` would have to touch event rows, and the triggers refuse. That's deliberate: tickets are
archived, never deleted. A real user-offboarding flow would deactivate accounts rather than delete them.

## 4. Tracking fields (deliberate denormalisation)

All of these could in principle be derived from `ticket_events`. Keeping them on the ticket row turns
every hot read into simple arithmetic on one row:

| Field | Saves | Without it |
|---|---|---|
| `pending_started_at` + `total_pending_ms` | The paused part of the response clock is two columns. | Pair up every `→pending` / `pending→` event per ticket on every queue page and alert check. |
| `first_responded_at` | Whether, and when, the clock stopped. | Find the first non-internal staff reply per ticket (a lateral subquery per row). |
| `reopen_breach_cycle` | Matching acknowledgements to the *current* breach cycle is an equality join. | Count reopen events per ticket for every alert row. |
| `closed_at` | The 72h reopen check is one comparison. | Find the latest `→closed` event. |
| `archived_at` | Hiding archived tickets is `archived_at IS NULL`, and the timestamp is shown in the UI. | A separate boolean plus an event lookup for the date. |
| `updated_at` | "Sort by last updated" can use an index. | `MAX(created_at)` over events and replies per ticket. |

The cost is that these fields must be kept in step with the events. The guarantee comes from writing both
in **one transaction** inside the only code path that changes status (`applyTicketUpdate`, plus the
customer-reply handler, which reuses `statusSideEffects`). The event log stays the record that can always be
checked against.

The elapsed-time formula, in SQL (`lib/sla.js`):

```sql
GREATEST(0, ROUND(
  EXTRACT(EPOCH FROM (COALESCE(t.first_responded_at, NOW()) - t.created_at)) * 1000
  - t.total_pending_ms
  - CASE WHEN t.pending_started_at IS NOT NULL AND t.first_responded_at IS NULL
         THEN EXTRACT(EPOCH FROM (NOW() - t.pending_started_at)) * 1000 ELSE 0 END
))::bigint
```

## 5. What breaks first at 100× volume, and the fix

Assumed scale: about 1.8k tickets → 180k tickets, 8k events → 800k+, dozens of agents.

1. **`ILIKE '%term%'` search (breaks first).** A leading wildcard can't use a B-tree index, so every
   search is a full scan of `subject` and `description`, and descriptions are long.
   *Fix:* `CREATE EXTENSION pg_trgm;` plus a GIN trigram index on `subject` and `description`, which keeps
   `ILIKE` semantics. Or a generated `tsvector` column with a GIN index and `websearch_to_tsquery` for
   ranked full-text search.
2. **SLA alerts and the breaching count.** The elapsed time is an expression over `NOW()`, so it can't be
   indexed, and every active ticket is evaluated on each badge refresh.
   *Fix:* the candidate set is already small (not archived, not resolved/closed). Add a partial index
   `ON tickets (priority, created_at) WHERE archived_at IS NULL AND status IN ('new','open','pending')` and
   pre-filter with `created_at < NOW() - 0.75 * target`. Cache the count for ~30s. Or store a computed
   `sla_due_at`, updated on every pause/resume, so alerts become `WHERE sla_due_at <= NOW() + …` on an index.
3. **Queue filters and agent scoping.** Separate single-column indexes are weak for combined filters.
   *Fix:* composite or partial indexes matching the real patterns, e.g.
   `(primary_assignee_id, status, archived_at)`, `(status, priority, created_at)`, and
   `WHERE archived_at IS NULL` partials. Rewrite the agent clause as a `UNION` of "primary" and
   "collaborator" ids if the planner struggles with the `OR`.
4. **`COUNT(*)` + `OFFSET` pagination.** Deep pages read and discard rows, and an exact count on every request
   gets slow.
   *Fix:* keyset pagination (`WHERE (created_at, id) < ($last_created, $last_id)`), and an estimated or
   cached total.
5. **Dashboard aggregates.** Several `COUNT … FILTER` passes over all tickets and a weekly scan of
   `ticket_events`.
   *Fix:* the `(event_type, new_value, created_at)` index already serves the weekly chart. Beyond that,
   use a materialised view or a small `daily_ticket_stats` rollup refreshed every few minutes.
6. **`ticket_events` growth.** It only grows, and the timeline needs `(ticket_id, created_at)`, which exists.
   *Fix:* range-partition `ticket_events` by `created_at` (monthly). Old partitions can move to cheaper
   storage or be detached and archived, and the immutability triggers carry over to partitions. Also keep
   `old_value`/`new_value` short (the `updated` JSON is already limited to changed fields).
7. **Per-row collaborator subquery** in the list (`json_agg` per ticket). It's fine at page size 10–100, but
   in the CSV export it runs for every row. *Fix:* one grouped join, or stream the export with a cursor
   instead of loading all rows into memory.
8. **Connection pool.** Ten connections per API process. Several processes against a small managed
   database will exhaust it before CPU runs out. *Fix:* PgBouncer (or the provider's pooler) in
   transaction mode, and size pools per process.
