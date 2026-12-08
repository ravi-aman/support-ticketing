-- Customer Support Ticketing schema.
-- Safe to re-run: drops and recreates every object (used by db/run-seed.js).

DROP TABLE IF EXISTS sla_alert_acks CASCADE;
DROP TABLE IF EXISTS ticket_events CASCADE;
DROP TABLE IF EXISTS ticket_replies CASCADE;
DROP TABLE IF EXISTS ticket_collaborators CASCADE;
DROP TABLE IF EXISTS tickets CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP FUNCTION IF EXISTS ticket_events_immutable() CASCADE;

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('supervisor', 'agent')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tickets (
  id                  SERIAL PRIMARY KEY,
  subject             TEXT NOT NULL,
  description         TEXT NOT NULL,
  requester_name      TEXT NOT NULL,
  requester_email     TEXT NOT NULL,
  priority            TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  category            TEXT NOT NULL CHECK (category IN ('bug', 'billing', 'how_to', 'other')),
  status              TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'open', 'pending', 'resolved', 'closed')),
  primary_assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  archived_at         TIMESTAMPTZ,
  closed_at           TIMESTAMPTZ,
  pending_started_at  TIMESTAMPTZ,
  total_pending_ms    BIGINT NOT NULL DEFAULT 0,
  first_responded_at  TIMESTAMPTZ,
  reopen_breach_cycle INTEGER NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX tickets_primary_assignee_idx ON tickets (primary_assignee_id);
CREATE INDEX tickets_status_idx ON tickets (status);
CREATE INDEX tickets_created_at_idx ON tickets (created_at);
CREATE INDEX tickets_updated_at_idx ON tickets (updated_at);

CREATE TABLE ticket_collaborators (
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (ticket_id, user_id)
);

CREATE INDEX ticket_collaborators_user_idx ON ticket_collaborators (user_id);

CREATE TABLE ticket_replies (
  id                    SERIAL PRIMARY KEY,
  ticket_id             INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id             INTEGER REFERENCES users(id) ON DELETE SET NULL,
  requester_author_name TEXT,
  body                  TEXT NOT NULL,
  is_internal           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ticket_replies_ticket_idx ON ticket_replies (ticket_id, created_at, id);

CREATE TABLE ticket_events (
  id         SERIAL PRIMARY KEY,
  ticket_id  INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actor_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'created', 'updated', 'status_changed', 'reassigned', 'reply_added',
    'collaborator_added', 'collaborator_removed', 'archived', 'restored'
  )),
  old_value  TEXT,
  new_value  TEXT,
  details    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ticket_events_ticket_idx ON ticket_events (ticket_id, created_at, id);
CREATE INDEX ticket_events_status_idx ON ticket_events (event_type, new_value, created_at);

-- The timeline is append-only: nobody can edit or delete an event.
CREATE FUNCTION ticket_events_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ticket_events is immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER prevent_ticket_events_update
  BEFORE UPDATE ON ticket_events
  FOR EACH ROW EXECUTE FUNCTION ticket_events_immutable();

CREATE TRIGGER prevent_ticket_events_delete
  BEFORE DELETE ON ticket_events
  FOR EACH ROW EXECUTE FUNCTION ticket_events_immutable();

CREATE TABLE sla_alert_acks (
  id              SERIAL PRIMARY KEY,
  ticket_id       INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cycle_number    INTEGER NOT NULL DEFAULT 0,
  acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ticket_id, user_id, cycle_number)
);
