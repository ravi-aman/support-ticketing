const express = require('express');
const { pool, withTransaction } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { HttpError, badRequest, forbidden, conflict, notFound, parseId } = require('../lib/errors');
const {
  PRIORITIES,
  CATEGORIES,
  STATUSES,
  addVisibility,
  TICKET_SELECT,
  serializeTicket,
  isCollaborator,
  loadTicket,
  logEvent,
  findUser,
} = require('../lib/ticket-queries');

const router = express.Router();
router.use(requireAuth);

// ---------------------------------------------------------------------------
// Lifecycle rules
// ---------------------------------------------------------------------------

const TRANSITIONS = {
  new: ['open'],
  open: ['pending', 'resolved'],
  pending: ['open'],
  resolved: ['open', 'closed'],
  closed: ['open'],
};

const REOPEN_WINDOW_HOURS = 72;

/** Throws a 400 explaining why from -> to is not allowed. */
function assertTransition(ticket, to) {
  const from = ticket.status;
  const allowed = TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    const options = allowed.length ? allowed.map((s) => `'${s}'`).join(' or ') : 'nothing';
    throw badRequest(
      `Invalid status transition from '${from}' to '${to}'. A '${from}' ticket can only move to ${options}.`
    );
  }
  if (from === 'closed' && to === 'open' && !ticket.reopenable) {
    const reason = ticket.closed_at
      ? `it was closed more than ${REOPEN_WINDOW_HOURS} hours ago`
      : 'its closing time is unknown';
    throw badRequest(
      `Ticket #${ticket.id} cannot be reopened because ${reason}. Closed tickets can only be reopened within ${REOPEN_WINDOW_HOURS} hours of closing; create a new ticket instead.`
    );
  }
}

/** SET clauses that keep the response clock, closing time and breach cycle right for from -> to. */
function statusSideEffects(from, to) {
  const sets = [];
  if (to === 'pending') {
    sets.push('pending_started_at = NOW()');
  }
  if (from === 'pending') {
    sets.push(
      `total_pending_ms = total_pending_ms + COALESCE(ROUND(EXTRACT(EPOCH FROM (NOW() - pending_started_at)) * 1000)::bigint, 0)`,
      'pending_started_at = NULL'
    );
  }
  if (to === 'closed') {
    sets.push('closed_at = NOW()');
  }
  if (to === 'open' && (from === 'resolved' || from === 'closed')) {
    sets.push('reopen_breach_cycle = reopen_breach_cycle + 1', 'closed_at = NULL');
  }
  return sets;
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireText(body, field, { max = 10000 } = {}) {
  const value = body[field];
  if (typeof value !== 'string' || !value.trim()) throw badRequest(`${field} is required and must be a non-empty string`);
  if (value.trim().length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return value.trim();
}

function requireEmail(body, field) {
  const value = requireText(body, field, { max: 320 });
  if (!EMAIL_RE.test(value)) throw badRequest(`${field} must be a valid email address`);
  return value.toLowerCase();
}

function requireEnum(body, field, allowed) {
  const value = body[field];
  if (!allowed.includes(value)) throw badRequest(`${field} must be one of: ${allowed.join(', ')}`);
  return value;
}

function parseBool(value) {
  return value === true || value === 'true' || value === '1' || value === 1;
}

/** Validates an assignee id (or null) and returns the user row (or null). */
async function resolveAssignee(db, value) {
  if (value === null) return null;
  const id = parseId(value, 'primary_assignee_id');
  const user = await findUser(db, id);
  if (!user) throw badRequest(`User #${id} does not exist`);
  return user;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function fetchTicket(db, ticketId) {
  const { rows } = await db.query(`${TICKET_SELECT} WHERE t.id = $1`, [ticketId]);
  return rows[0] ? serializeTicket(rows[0]) : null;
}

async function fetchTicketDetail(db, ticketId) {
  const ticket = await fetchTicket(db, ticketId);
  if (!ticket) throw notFound(`Ticket #${ticketId} not found`);
  const [replies, events] = await Promise.all([
    db.query(
      `SELECT r.id, r.ticket_id, r.author_id, r.requester_author_name, r.body, r.is_internal, r.created_at,
              u.name AS author_name, u.role AS author_role,
              CASE WHEN r.author_id IS NULL THEN 'requester' ELSE 'staff' END AS author_type
         FROM ticket_replies r
         LEFT JOIN users u ON u.id = r.author_id
        WHERE r.ticket_id = $1
        ORDER BY r.created_at ASC, r.id ASC`,
      [ticketId]
    ),
    db.query(
      `SELECT e.id, e.ticket_id, e.actor_id, e.event_type, e.old_value, e.new_value, e.details, e.created_at,
              u.name AS actor_name
         FROM ticket_events e
         LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.ticket_id = $1
        ORDER BY e.created_at ASC, e.id ASC`,
      [ticketId]
    ),
  ]);
  return { ...ticket, replies: replies.rows, events: events.rows };
}

/** Builds WHERE / ORDER BY for the list and the CSV export from query-string filters. */
function buildListQuery(user, q) {
  const where = [];
  const params = [];

  addVisibility(user, where, params);

  if (!parseBool(q.include_archived)) where.push('t.archived_at IS NULL');

  if (q.q !== undefined && String(q.q).trim() !== '') {
    params.push(`%${String(q.q).trim()}%`);
    where.push(`(t.subject ILIKE $${params.length} OR t.description ILIKE $${params.length})`);
  }

  const listFilter = (name, column, allowed) => {
    if (q[name] === undefined || q[name] === '') return;
    const values = String(q[name]).split(',').map((v) => v.trim()).filter(Boolean);
    const bad = values.filter((v) => !allowed.includes(v));
    if (bad.length) throw badRequest(`Invalid ${name} '${bad.join(', ')}'. Allowed: ${allowed.join(', ')}`);
    params.push(values);
    where.push(`${column} = ANY($${params.length}::text[])`);
  };
  listFilter('status', 't.status', STATUSES);
  listFilter('priority', 't.priority', PRIORITIES);
  listFilter('category', 't.category', CATEGORIES);

  if (q.assignee_id !== undefined && q.assignee_id !== '') {
    if (q.assignee_id === 'unassigned' || q.assignee_id === 'null') {
      where.push('t.primary_assignee_id IS NULL');
    } else {
      params.push(parseId(q.assignee_id, 'assignee_id'));
      where.push(`t.primary_assignee_id = $${params.length}`);
    }
  }

  const sort = q.sort || 'created_at';
  if (!['created_at', 'priority', 'updated_at'].includes(sort)) {
    throw badRequest("sort must be one of: created_at, priority, updated_at");
  }
  const order = (q.order || 'desc').toLowerCase();
  if (!['asc', 'desc'].includes(order)) throw badRequest("order must be 'asc' or 'desc'");
  const dir = order.toUpperCase();
  const sortExpr =
    sort === 'priority'
      ? `CASE t.priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END ${dir}, t.created_at ${dir}`
      : `t.${sort} ${dir}`;

  return {
    whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '',
    params,
    orderSql: `ORDER BY ${sortExpr}, t.id ${dir}`,
  };
}

router.get('/', async (req, res) => {
  const page = req.query.page === undefined ? 1 : parseId(req.query.page, 'page');
  const limit = req.query.limit === undefined ? 10 : parseId(req.query.limit, 'limit');
  if (limit > 100) throw badRequest('limit must be at most 100');

  const { whereSql, params, orderSql } = buildListQuery(req.user, req.query);

  const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM tickets t ${whereSql}`, params);
  const total = countResult.rows[0].total;

  const pageParams = [...params, limit, (page - 1) * limit];
  const { rows } = await pool.query(
    `${TICKET_SELECT} ${whereSql} ${orderSql} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    pageParams
  );

  res.json({
    items: rows.map(serializeTicket),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
});

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLUMNS = [
  ['id', (t) => t.id],
  ['subject', (t) => t.subject],
  ['status', (t) => t.status],
  ['priority', (t) => t.priority],
  ['category', (t) => t.category],
  ['requester_name', (t) => t.requester_name],
  ['requester_email', (t) => t.requester_email],
  ['primary_assignee', (t) => (t.primary_assignee ? t.primary_assignee.name : '')],
  ['collaborators', (t) => t.collaborators.map((c) => c.name).join('; ')],
  ['sla_state', (t) => t.sla.state],
  ['sla_target_hours', (t) => t.sla.targetHours],
  ['sla_elapsed_minutes', (t) => Math.round(t.sla.elapsedMs / 60000)],
  ['first_responded_at', (t) => t.first_responded_at],
  ['reopen_breach_cycle', (t) => t.reopen_breach_cycle],
  ['created_at', (t) => t.created_at],
  ['updated_at', (t) => t.updated_at],
  ['closed_at', (t) => t.closed_at],
  ['archived_at', (t) => t.archived_at],
];

router.get('/export.csv', async (req, res) => {
  const { whereSql, params, orderSql } = buildListQuery(req.user, req.query);
  const { rows } = await pool.query(`${TICKET_SELECT} ${whereSql} ${orderSql}`, params);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tickets-export.csv"');
  res.write(`${CSV_COLUMNS.map(([name]) => name).join(',')}\r\n`);
  for (const row of rows) {
    const ticket = serializeTicket(row);
    res.write(`${CSV_COLUMNS.map(([, get]) => csvCell(get(ticket))).join(',')}\r\n`);
  }
  res.end();
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  await loadTicket(pool, req.user, id);
  res.json(await fetchTicketDetail(pool, id));
});

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

router.post('/', async (req, res) => {
  const body = req.body || {};
  const fields = {
    subject: requireText(body, 'subject', { max: 300 }),
    description: requireText(body, 'description'),
    requester_name: requireText(body, 'requester_name', { max: 200 }),
    requester_email: requireEmail(body, 'requester_email'),
    priority: requireEnum(body, 'priority', PRIORITIES),
    category: requireEnum(body, 'category', CATEGORIES),
  };
  if (body.status !== undefined && body.status !== 'new') {
    throw badRequest("New tickets always start in status 'new'");
  }

  const user = req.user;
  const ticketId = await withTransaction(async (client) => {
    let assignee;
    if (user.role === 'agent') {
      if (
        body.primary_assignee_id !== undefined &&
        (body.primary_assignee_id === null || Number(body.primary_assignee_id) !== user.id)
      ) {
        throw forbidden('Agents can only create tickets assigned to themselves; only a supervisor can assign a ticket to someone else');
      }
      assignee = user;
    } else if (body.primary_assignee_id === undefined) {
      assignee = user;
    } else {
      assignee = await resolveAssignee(client, body.primary_assignee_id);
    }

    const { rows } = await client.query(
      `INSERT INTO tickets (subject, description, requester_name, requester_email, priority, category, primary_assignee_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        fields.subject,
        fields.description,
        fields.requester_name,
        fields.requester_email,
        fields.priority,
        fields.category,
        assignee ? assignee.id : null,
      ]
    );
    const id = rows[0].id;
    const details = assignee
      ? assignee.id === user.id
        ? `Ticket created by ${user.name}`
        : `Ticket created by ${user.name} and assigned to ${assignee.name}`
      : `Ticket created by ${user.name} (unassigned)`;
    await logEvent(client, {
      ticketId: id,
      actorId: user.id,
      type: 'created',
      newValue: assignee ? assignee.id : null,
      details,
    });
    return id;
  });

  res.status(201).json(await fetchTicketDetail(pool, ticketId));
});

// ---------------------------------------------------------------------------
// Update (shared by PATCH and bulk actions)
// ---------------------------------------------------------------------------

const EDITABLE_TEXT_FIELDS = ['subject', 'description', 'requester_name', 'requester_email', 'priority', 'category'];
const PATCHABLE_FIELDS = [...EDITABLE_TEXT_FIELDS, 'status', 'primary_assignee_id'];

/**
 * Applies changes to a ticket inside the given transaction client, enforcing role and
 * lifecycle rules, and logs the events. Returns { changed: boolean }.
 */
async function applyTicketUpdate(client, user, ticketId, changes) {
  const ticket = await loadTicket(client, user, ticketId, { forUpdate: true });
  if (ticket.archived_at) {
    throw badRequest(`Ticket #${ticketId} is archived; restore it before making changes`);
  }

  const sets = [];
  const params = [];
  const events = [];
  const set = (column, value) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  // Plain field edits
  const fieldChanges = {};
  for (const field of EDITABLE_TEXT_FIELDS) {
    if (changes[field] === undefined) continue;
    let value;
    if (field === 'priority') value = requireEnum(changes, field, PRIORITIES);
    else if (field === 'category') value = requireEnum(changes, field, CATEGORIES);
    else if (field === 'requester_email') value = requireEmail(changes, field);
    else value = requireText(changes, field, { max: field === 'description' ? 10000 : 300 });
    if (value !== ticket[field]) {
      fieldChanges[field] = { from: ticket[field], to: value };
      set(field, value);
    }
  }
  const changedFields = Object.keys(fieldChanges);
  if (changedFields.length) {
    events.push({
      type: 'updated',
      oldValue: JSON.stringify(Object.fromEntries(changedFields.map((f) => [f, fieldChanges[f].from]))),
      newValue: JSON.stringify(Object.fromEntries(changedFields.map((f) => [f, fieldChanges[f].to]))),
      details: `Updated ${changedFields.join(', ')}`,
    });
  }

  // Reassignment
  if (changes.primary_assignee_id !== undefined) {
    const requested = changes.primary_assignee_id === null ? null : parseId(changes.primary_assignee_id, 'primary_assignee_id');
    if (requested !== ticket.primary_assignee_id) {
      if (user.role !== 'supervisor') {
        throw forbidden(
          requested === null
            ? 'Agents cannot unassign tickets; only a supervisor can remove the primary assignee'
            : 'Agents cannot reassign tickets; only a supervisor can change the primary assignee'
        );
      }
      const newAssignee = await resolveAssignee(client, requested);
      const oldAssignee = ticket.primary_assignee_id ? await findUser(client, ticket.primary_assignee_id) : null;
      set('primary_assignee_id', requested);
      events.push({
        type: 'reassigned',
        oldValue: ticket.primary_assignee_id,
        newValue: requested,
        details: `Reassigned from ${oldAssignee ? oldAssignee.name : 'unassigned'} to ${newAssignee ? newAssignee.name : 'unassigned'}`,
      });
    }
  }

  // Status transition
  if (changes.status !== undefined) {
    const to = requireEnum(changes, 'status', STATUSES);
    if (to !== ticket.status) {
      if (to === 'closed' && user.role !== 'supervisor') {
        throw forbidden('Only supervisors can close tickets. Agents can resolve a ticket; a supervisor then closes it.');
      }
      assertTransition(ticket, to);
      set('status', to);
      sets.push(...statusSideEffects(ticket.status, to));
      const reopened = to === 'open' && (ticket.status === 'resolved' || ticket.status === 'closed');
      events.push({
        type: 'status_changed',
        oldValue: ticket.status,
        newValue: to,
        details: reopened ? `Reopened (breach cycle ${ticket.reopen_breach_cycle + 1})` : null,
      });
    }
  }

  if (sets.length === 0) return { changed: false };

  sets.push('updated_at = NOW()');
  params.push(ticketId);
  await client.query(`UPDATE tickets SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  for (const event of events) {
    await logEvent(client, { ticketId, actorId: user.id, ...event });
  }
  return { changed: true };
}

router.patch('/:id', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  const body = req.body || {};
  const unknown = Object.keys(body).filter((k) => !PATCHABLE_FIELDS.includes(k));
  if (unknown.length) {
    throw badRequest(`Unknown or read-only field(s): ${unknown.join(', ')}. Editable: ${PATCHABLE_FIELDS.join(', ')}`);
  }
  if (Object.keys(body).length === 0) throw badRequest('No fields to update');

  await withTransaction((client) => applyTicketUpdate(client, req.user, id, body));
  res.json(await fetchTicketDetail(pool, id));
});

// ---------------------------------------------------------------------------
// Bulk actions
// ---------------------------------------------------------------------------

router.post('/bulk', async (req, res) => {
  const { action, ticketIds, assigneeId } = req.body || {};
  if (!['reassign', 'close'].includes(action)) throw badRequest("action must be 'reassign' or 'close'");
  if (!Array.isArray(ticketIds) || ticketIds.length === 0) throw badRequest('ticketIds must be a non-empty array');
  if (ticketIds.length > 200) throw badRequest('At most 200 tickets per bulk request');

  let changes;
  if (action === 'reassign') {
    if (assigneeId === undefined) throw badRequest("assigneeId is required for action 'reassign' (use null to unassign)");
    if (assigneeId !== null) {
      const target = await findUser(pool, parseId(assigneeId, 'assigneeId'));
      if (!target) throw badRequest(`User #${assigneeId} does not exist`);
    }
    changes = { primary_assignee_id: assigneeId === null ? null : Number(assigneeId) };
  } else {
    changes = { status: 'closed' };
  }

  const results = [];
  for (const rawId of ticketIds) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      results.push({ ticketId: rawId, ok: false, status: 400, reason: 'Ticket id must be a positive integer' });
      continue;
    }
    try {
      const { changed } = await withTransaction((client) => applyTicketUpdate(client, req.user, id, changes));
      results.push({
        ticketId: id,
        ok: true,
        status: 200,
        reason: changed
          ? null
          : action === 'close'
            ? 'No change: ticket is already closed'
            : 'No change: ticket already has that assignee',
      });
    } catch (err) {
      if (err instanceof HttpError) {
        results.push({ ticketId: id, ok: false, status: err.status, reason: err.message });
      } else {
        console.error(`Bulk ${action} failed for ticket ${id}:`, err);
        results.push({ ticketId: id, ok: false, status: 500, reason: 'Internal error while updating this ticket' });
      }
    }
  }

  const succeeded = results.filter((r) => r.ok).length;
  res.json({ action, succeeded, failed: results.length - succeeded, results });
});

// ---------------------------------------------------------------------------
// Archive / restore
// ---------------------------------------------------------------------------

router.post('/:id/archive', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  await withTransaction(async (client) => {
    const ticket = await loadTicket(client, req.user, id, { forUpdate: true });
    if (ticket.archived_at) throw badRequest(`Ticket #${id} is already archived`);
    await client.query('UPDATE tickets SET archived_at = NOW(), updated_at = NOW() WHERE id = $1', [id]);
    await logEvent(client, { ticketId: id, actorId: req.user.id, type: 'archived', details: `Archived by ${req.user.name}` });
  });
  res.json(await fetchTicketDetail(pool, id));
});

router.post('/:id/restore', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  await withTransaction(async (client) => {
    const ticket = await loadTicket(client, req.user, id, { forUpdate: true });
    if (!ticket.archived_at) throw badRequest(`Ticket #${id} is not archived`);
    await client.query('UPDATE tickets SET archived_at = NULL, updated_at = NOW() WHERE id = $1', [id]);
    await logEvent(client, { ticketId: id, actorId: req.user.id, type: 'restored', details: `Restored by ${req.user.name}` });
  });
  res.json(await fetchTicketDetail(pool, id));
});

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

router.post('/:id/replies', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  const body = req.body || {};
  const text = requireText(body, 'body');
  if (body.is_internal !== undefined && typeof body.is_internal !== 'boolean') {
    throw badRequest('is_internal must be a boolean');
  }
  const isInternal = body.is_internal === true;

  const reply = await withTransaction(async (client) => {
    const ticket = await loadTicket(client, req.user, id, { forUpdate: true });
    if (ticket.archived_at) throw badRequest(`Ticket #${id} is archived; restore it before replying`);

    const { rows } = await client.query(
      `INSERT INTO ticket_replies (ticket_id, author_id, body, is_internal)
       VALUES ($1, $2, $3, $4)
       RETURNING id, ticket_id, author_id, requester_author_name, body, is_internal, created_at`,
      [id, req.user.id, text, isInternal]
    );
    await client.query(
      `UPDATE tickets
          SET updated_at = NOW(),
              first_responded_at = CASE WHEN $2::boolean = FALSE AND first_responded_at IS NULL
                                        THEN NOW() ELSE first_responded_at END
        WHERE id = $1`,
      [id, isInternal]
    );
    await logEvent(client, {
      ticketId: id,
      actorId: req.user.id,
      type: 'reply_added',
      newValue: rows[0].id,
      details: isInternal ? 'Internal note added' : 'Public reply added',
    });
    return rows[0];
  });

  res.status(201).json({
    reply: { ...reply, author_name: req.user.name, author_role: req.user.role, author_type: 'staff' },
    ticket: await fetchTicketDetail(pool, id),
  });
});

router.post('/:id/customer-reply', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  const text = requireText(req.body || {}, 'body');

  const reply = await withTransaction(async (client) => {
    const ticket = await loadTicket(client, req.user, id, { forUpdate: true });
    if (ticket.archived_at) throw badRequest(`Ticket #${id} is archived; restore it before adding replies`);

    const { rows } = await client.query(
      `INSERT INTO ticket_replies (ticket_id, author_id, requester_author_name, body, is_internal)
       VALUES ($1, NULL, $2, $3, FALSE)
       RETURNING id, ticket_id, author_id, requester_author_name, body, is_internal, created_at`,
      [id, ticket.requester_name, text]
    );
    await logEvent(client, {
      ticketId: id,
      actorId: null,
      type: 'reply_added',
      newValue: rows[0].id,
      details: `Customer reply from ${ticket.requester_name} (recorded by ${req.user.name})`,
    });

    const sets = ['updated_at = NOW()'];
    if (ticket.status === 'pending') {
      sets.push(`status = 'open'`, ...statusSideEffects('pending', 'open'));
      await logEvent(client, {
        ticketId: id,
        actorId: null,
        type: 'status_changed',
        oldValue: 'pending',
        newValue: 'open',
        details: 'Customer replied',
      });
    }
    await client.query(`UPDATE tickets SET ${sets.join(', ')} WHERE id = $1`, [id]);
    return rows[0];
  });

  res.status(201).json({
    reply: { ...reply, author_name: null, author_role: null, author_type: 'requester' },
    ticket: await fetchTicketDetail(pool, id),
  });
});

// ---------------------------------------------------------------------------
// Collaborators
// ---------------------------------------------------------------------------

router.post('/:id/collaborators', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  const body = req.body || {};
  const rawUserId = body.user_id !== undefined ? body.user_id : body.userId;
  if (rawUserId === undefined) throw badRequest('user_id is required');
  const userId = parseId(rawUserId, 'user_id');

  await withTransaction(async (client) => {
    const ticket = await loadTicket(client, req.user, id, { forUpdate: true });
    if (ticket.archived_at) throw badRequest(`Ticket #${id} is archived; restore it before changing collaborators`);

    const collaborator = await findUser(client, userId);
    if (!collaborator) throw badRequest(`User #${userId} does not exist`);
    if (collaborator.role !== 'agent') throw badRequest('Only agents can be added as collaborators');
    if (ticket.primary_assignee_id === userId) {
      throw badRequest(`${collaborator.name} is already the primary assignee of ticket #${id}`);
    }
    if (await isCollaborator(client, id, userId)) {
      throw conflict(`${collaborator.name} is already a collaborator on ticket #${id}`);
    }

    await client.query('INSERT INTO ticket_collaborators (ticket_id, user_id) VALUES ($1, $2)', [id, userId]);
    await client.query('UPDATE tickets SET updated_at = NOW() WHERE id = $1', [id]);
    await logEvent(client, {
      ticketId: id,
      actorId: req.user.id,
      type: 'collaborator_added',
      newValue: userId,
      details: `${collaborator.name} added as collaborator`,
    });
  });

  res.status(201).json(await fetchTicketDetail(pool, id));
});

router.delete('/:id/collaborators/:userId', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  const userId = parseId(req.params.userId, 'user id');

  await withTransaction(async (client) => {
    const ticket = await loadTicket(client, req.user, id, { forUpdate: true });
    if (ticket.archived_at) throw badRequest(`Ticket #${id} is archived; restore it before changing collaborators`);

    const collaborator = await findUser(client, userId);
    const { rowCount } = await client.query(
      'DELETE FROM ticket_collaborators WHERE ticket_id = $1 AND user_id = $2',
      [id, userId]
    );
    if (rowCount === 0) throw notFound(`User #${userId} is not a collaborator on ticket #${id}`);

    await client.query('UPDATE tickets SET updated_at = NOW() WHERE id = $1', [id]);
    await logEvent(client, {
      ticketId: id,
      actorId: req.user.id,
      type: 'collaborator_removed',
      oldValue: userId,
      details: `${collaborator ? collaborator.name : `User #${userId}`} removed as collaborator`,
    });
  });

  res.json(await fetchTicketDetail(pool, id));
});

module.exports = router;
