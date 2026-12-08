const express = require('express');
const { pool } = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { breachedSql, activeTicketSql } = require('../lib/sla');
const { STATUSES, addVisibility } = require('../lib/ticket-queries');

const router = express.Router();
router.use(requireAuth);

// Supervisors see the whole queue; agents see the same numbers over the tickets they
// own or collaborate on. Archived tickets are left out of the live counts.
router.get('/', async (req, res) => {
  const user = req.user;
  const scope = [];
  const params = [];
  addVisibility(user, scope, params);
  const scopeSql = scope.length ? scope.join(' AND ') : 'TRUE';

  const summaryQuery = pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE t.archived_at IS NULL AND t.status = 'open')::int    AS open_count,
       COUNT(*) FILTER (WHERE t.archived_at IS NULL AND t.status = 'pending')::int AS pending_count,
       COUNT(*) FILTER (WHERE ${activeTicketSql('t')} AND ${breachedSql('t')})::int AS breaching_count
     FROM tickets t
     WHERE ${scopeSql}`,
    params
  );

  // A ticket counts as resolved in a week when it moved to 'resolved' then (from the timeline).
  const resolvedThisWeekQuery = pool.query(
    `SELECT COUNT(DISTINCT e.ticket_id)::int AS count
       FROM ticket_events e
       JOIN tickets t ON t.id = e.ticket_id
      WHERE e.event_type = 'status_changed'
        AND e.new_value = 'resolved'
        AND e.created_at >= date_trunc('week', NOW())
        AND ${scopeSql}`,
    params
  );

  const byStatusQuery = pool.query(
    `SELECT t.status, COUNT(*)::int AS count
       FROM tickets t
      WHERE t.archived_at IS NULL AND ${scopeSql}
      GROUP BY t.status`,
    params
  );

  const agentParams = [...params];
  let agentFilter = `u.role = 'agent'`;
  if (user.role !== 'supervisor') {
    agentParams.push(user.id);
    agentFilter += ` AND u.id = $${agentParams.length}`;
  }
  const byAgentQuery = pool.query(
    `SELECT u.id AS agent_id, u.name AS agent_name,
            COUNT(t.id)::int AS assigned_count,
            COUNT(t.id) FILTER (WHERE t.status IN ('new', 'open', 'pending'))::int AS open_count,
            COUNT(t.id) FILTER (WHERE t.status IN ('resolved', 'closed'))::int AS resolved_count
       FROM users u
       LEFT JOIN tickets t
              ON t.primary_assignee_id = u.id
             AND t.archived_at IS NULL
             AND ${scopeSql}
      WHERE ${agentFilter}
      GROUP BY u.id, u.name
      ORDER BY u.name ASC`,
    agentParams
  );

  const weeklyQuery = pool.query(
    `WITH weeks AS (
       SELECT generate_series(
         date_trunc('week', NOW()) - INTERVAL '7 weeks',
         date_trunc('week', NOW()),
         INTERVAL '1 week'
       ) AS week_start
     ),
     resolved AS (
       SELECT date_trunc('week', e.created_at) AS week_start, COUNT(DISTINCT e.ticket_id) AS count
         FROM ticket_events e
         JOIN tickets t ON t.id = e.ticket_id
        WHERE e.event_type = 'status_changed'
          AND e.new_value = 'resolved'
          AND e.created_at >= date_trunc('week', NOW()) - INTERVAL '7 weeks'
          AND ${scopeSql}
        GROUP BY 1
     )
     SELECT to_char(w.week_start, 'YYYY-MM-DD') AS week_start, COALESCE(r.count, 0)::int AS count
       FROM weeks w
       LEFT JOIN resolved r ON r.week_start = w.week_start
      ORDER BY w.week_start ASC`,
    params
  );

  const [summary, resolvedThisWeek, byStatus, byAgent, weekly] = await Promise.all([
    summaryQuery,
    resolvedThisWeekQuery,
    byStatusQuery,
    byAgentQuery,
    weeklyQuery,
  ]);

  const statusCounts = Object.fromEntries(byStatus.rows.map((r) => [r.status, r.count]));
  const s = summary.rows[0];

  res.json({
    summary: {
      openCount: s.open_count,
      pendingCustomerCount: s.pending_count,
      resolvedThisWeekCount: resolvedThisWeek.rows[0].count,
      breachingCount: s.breaching_count,
    },
    byStatus: STATUSES.map((status) => ({ status, count: statusCounts[status] || 0 })),
    byAgent: byAgent.rows.map((r) => ({
      agentId: r.agent_id,
      agentName: r.agent_name,
      assignedCount: r.assigned_count,
      openCount: r.open_count,
      resolvedCount: r.resolved_count,
    })),
    resolvedLast8Weeks: weekly.rows.map((r) => ({ weekStart: r.week_start, count: r.count })),
  });
});

module.exports = router;
