const express = require('express');
const { pool } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { badRequest, parseId } = require('../lib/errors');
const { alertingSql, activeTicketSql, elapsedMsSql, targetMsSql } = require('../lib/sla');
const { TICKET_SELECT, serializeTicket, addVisibility, loadTicket } = require('../lib/ticket-queries');

const router = express.Router();
router.use(requireAuth);

// Tickets still in play (not archived, resolved or closed) whose active response time has
// reached 75% of the target or more, minus those this user acknowledged for the ticket's
// current breach cycle. Reopening bumps the cycle, so an acknowledged alert comes back.
router.get('/', async (req, res) => {
  const where = [activeTicketSql('t'), alertingSql('t')];
  const params = [req.user.id];
  where.push(
    `NOT EXISTS (
       SELECT 1 FROM sla_alert_acks a
        WHERE a.ticket_id = t.id AND a.user_id = $1 AND a.cycle_number = t.reopen_breach_cycle
     )`
  );
  addVisibility(req.user, where, params);

  const { rows } = await pool.query(
    `${TICKET_SELECT}
      WHERE ${where.join(' AND ')}
      ORDER BY (${elapsedMsSql('t')}::float8 / ${targetMsSql('t')}) DESC, t.id ASC`,
    params
  );

  const alerts = rows.map((row) => {
    const ticket = serializeTicket(row);
    return {
      ticketId: ticket.id,
      subject: ticket.subject,
      priority: ticket.priority,
      status: ticket.status,
      level: ticket.sla.isBreached ? 'breached' : 'nearing',
      cycle: ticket.reopen_breach_cycle,
      elapsedMs: ticket.sla.elapsedMs,
      targetMs: ticket.sla.targetMs,
      remainingMs: ticket.sla.remainingMs,
      primaryAssignee: ticket.primary_assignee,
      ticket,
    };
  });

  res.json({
    alerts,
    counts: {
      total: alerts.length,
      breached: alerts.filter((a) => a.level === 'breached').length,
      nearing: alerts.filter((a) => a.level === 'nearing').length,
    },
  });
});

router.post('/:ticketId/ack', async (req, res) => {
  const ticketId = parseId(req.params.ticketId, 'ticket id');
  const ticket = await loadTicket(pool, req.user, ticketId);
  if (ticket.archived_at) throw badRequest(`Ticket #${ticketId} is archived and has no active SLA alert`);

  const { rows } = await pool.query(
    `INSERT INTO sla_alert_acks (ticket_id, user_id, cycle_number)
     VALUES ($1, $2, $3)
     ON CONFLICT (ticket_id, user_id, cycle_number)
     DO UPDATE SET acknowledged_at = NOW()
     RETURNING id, ticket_id, user_id, cycle_number, acknowledged_at`,
    [ticketId, req.user.id, ticket.reopen_breach_cycle]
  );
  res.json({ ack: rows[0] });
});

module.exports = router;
