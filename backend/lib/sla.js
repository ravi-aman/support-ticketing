// Response-clock rules shared by the tickets, dashboard and SLA-alert routes.
//
// Active response time = (effectiveEnd - created_at) - total_pending_ms - currentPendingMs,
// where effectiveEnd is first_responded_at (once answered) or NOW(), floored at 0.
// currentPendingMs only runs while the ticket is pending and still unanswered
// (after the first response the clock is frozen at first_responded_at).

const TARGET_HOURS = { urgent: 1, high: 4, medium: 12, low: 24 };
const TARGET_MS = Object.fromEntries(
  Object.entries(TARGET_HOURS).map(([priority, hours]) => [priority, hours * 60 * 60 * 1000])
);
const NEARING_RATIO = 0.75;

/** SQL for a ticket's target in ms (alias t). */
const targetMsSql = (t = 't') => `(CASE ${t}.priority
  WHEN 'urgent' THEN ${TARGET_MS.urgent}
  WHEN 'high' THEN ${TARGET_MS.high}
  WHEN 'medium' THEN ${TARGET_MS.medium}
  ELSE ${TARGET_MS.low} END)::bigint`;

/** SQL for a ticket's active response elapsed time in ms (alias t). */
const elapsedMsSql = (t = 't') => `GREATEST(0, ROUND(
  EXTRACT(EPOCH FROM (COALESCE(${t}.first_responded_at, NOW()) - ${t}.created_at)) * 1000
  - ${t}.total_pending_ms
  - CASE WHEN ${t}.pending_started_at IS NOT NULL AND ${t}.first_responded_at IS NULL
         THEN EXTRACT(EPOCH FROM (NOW() - ${t}.pending_started_at)) * 1000
         ELSE 0 END
))::bigint`;

/** SQL condition: ticket is breached or nearing breach (alias t). */
const alertingSql = (t = 't') => `(${elapsedMsSql(t)} >= ${targetMsSql(t)} * ${NEARING_RATIO})`;
/** SQL condition: ticket is breached (alias t). */
const breachedSql = (t = 't') => `(${elapsedMsSql(t)} >= ${targetMsSql(t)})`;
/** SQL condition: ticket still needs work, so its clock matters (alias t). */
const activeTicketSql = (t = 't') =>
  `(${t}.archived_at IS NULL AND ${t}.status NOT IN ('resolved', 'closed'))`;

/** Builds the SLA metadata object from a row carrying sla_elapsed_ms and sla_target_ms. */
function slaFromRow(row) {
  const elapsedMs = Number(row.sla_elapsed_ms);
  const targetMs = Number(row.sla_target_ms);
  const responded = row.first_responded_at !== null && row.first_responded_at !== undefined;
  let state;
  if (elapsedMs >= targetMs) state = 'breached';
  else if (responded) state = 'met';
  else if (elapsedMs >= targetMs * NEARING_RATIO) state = 'nearing';
  else state = 'on_track';
  return {
    targetMs,
    targetHours: targetMs / 3600000,
    elapsedMs,
    remainingMs: Math.max(0, targetMs - elapsedMs),
    percentUsed: targetMs > 0 ? Math.round((elapsedMs / targetMs) * 1000) / 10 : 0,
    responded,
    paused: row.status === 'pending' && !responded,
    state,
    isBreached: state === 'breached',
    isNearing: state === 'nearing',
  };
}

module.exports = {
  TARGET_HOURS,
  TARGET_MS,
  NEARING_RATIO,
  targetMsSql,
  elapsedMsSql,
  alertingSql,
  breachedSql,
  activeTicketSql,
  slaFromRow,
};
