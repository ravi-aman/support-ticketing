// SQL pieces and helpers shared by the ticket, dashboard and SLA-alert routes.
const { elapsedMsSql, targetMsSql, slaFromRow } = require('./sla');
const { forbidden, notFound } = require('./errors');

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const CATEGORIES = ['bug', 'billing', 'how_to', 'other'];
const STATUSES = ['new', 'open', 'pending', 'resolved', 'closed'];
const PRIORITY_RANK = { urgent: 4, high: 3, medium: 2, low: 1 };

/**
 * Adds the role scope for a user to a WHERE list.
 * Supervisors see everything; agents only tickets they own or collaborate on.
 */
function addVisibility(user, where, params, alias = 't') {
  if (user.role === 'supervisor') return;
  params.push(user.id);
  const p = `$${params.length}`;
  where.push(
    `(${alias}.primary_assignee_id = ${p} OR ${alias}.id IN (SELECT ticket_id FROM ticket_collaborators WHERE user_id = ${p}))`
  );
}

/** SELECT list + FROM for ticket rows with assignee, collaborators and SLA columns. */
const TICKET_SELECT = `
  SELECT
    t.*,
    au.name  AS primary_assignee_name,
    au.email AS primary_assignee_email,
    COALESCE((
      SELECT json_agg(
        json_build_object('id', cu.id, 'name', cu.name, 'email', cu.email, 'role', cu.role, 'added_at', tc.added_at)
        ORDER BY tc.added_at, cu.id
      )
      FROM ticket_collaborators tc
      JOIN users cu ON cu.id = tc.user_id
      WHERE tc.ticket_id = t.id
    ), '[]'::json) AS collaborators,
    ${elapsedMsSql('t')} AS sla_elapsed_ms,
    ${targetMsSql('t')} AS sla_target_ms
  FROM tickets t
  LEFT JOIN users au ON au.id = t.primary_assignee_id
`;

/** Turns a raw ticket row into the API shape. */
function serializeTicket(row) {
  const { sla_elapsed_ms, sla_target_ms, primary_assignee_name, primary_assignee_email, ...rest } = row;
  return {
    ...rest,
    total_pending_ms: Number(row.total_pending_ms),
    is_archived: row.archived_at !== null,
    primary_assignee: row.primary_assignee_id
      ? { id: row.primary_assignee_id, name: primary_assignee_name, email: primary_assignee_email }
      : null,
    collaborators: row.collaborators || [],
    sla: slaFromRow({ ...row, sla_elapsed_ms, sla_target_ms }),
  };
}

async function isCollaborator(db, ticketId, userId) {
  const { rowCount } = await db.query(
    'SELECT 1 FROM ticket_collaborators WHERE ticket_id = $1 AND user_id = $2',
    [ticketId, userId]
  );
  return rowCount > 0;
}

/** Throws 403 unless the user is a supervisor, the primary assignee or a collaborator. */
async function assertTicketAccess(db, user, ticket) {
  if (user.role === 'supervisor') return;
  if (ticket.primary_assignee_id === user.id) return;
  if (await isCollaborator(db, ticket.id, user.id)) return;
  throw forbidden(
    `You do not have access to ticket #${ticket.id}: agents can only work on tickets they are the primary assignee or a collaborator on`
  );
}

/**
 * Loads a ticket row (optionally locking it), 404s if missing and checks access.
 * Adds a `reopenable` flag: closed less than 72 hours ago.
 */
async function loadTicket(db, user, ticketId, { forUpdate = false } = {}) {
  const { rows } = await db.query(
    `SELECT t.*,
            (t.closed_at IS NOT NULL AND t.closed_at >= NOW() - INTERVAL '72 hours') AS reopenable
       FROM tickets t
      WHERE t.id = $1
      ${forUpdate ? 'FOR UPDATE' : ''}`,
    [ticketId]
  );
  if (rows.length === 0) throw notFound(`Ticket #${ticketId} not found`);
  const ticket = rows[0];
  await assertTicketAccess(db, user, ticket);
  return ticket;
}

async function logEvent(db, { ticketId, actorId, type, oldValue = null, newValue = null, details = null }) {
  await db.query(
    `INSERT INTO ticket_events (ticket_id, actor_id, event_type, old_value, new_value, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      ticketId,
      actorId,
      type,
      oldValue === null ? null : String(oldValue),
      newValue === null ? null : String(newValue),
      details,
    ]
  );
}

async function findUser(db, userId) {
  const { rows } = await db.query('SELECT id, name, email, role FROM users WHERE id = $1', [userId]);
  return rows[0] || null;
}

module.exports = {
  PRIORITIES,
  CATEGORIES,
  STATUSES,
  PRIORITY_RANK,
  addVisibility,
  TICKET_SELECT,
  serializeTicket,
  isCollaborator,
  assertTicketAccess,
  loadTicket,
  logEvent,
  findUser,
};
