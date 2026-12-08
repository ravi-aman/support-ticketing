import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, notifyAlertsChanged } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Badge, Banner, EmptyState, PriorityBadge, Spinner, StatusBadge, formatDuration } from '../components/ui.jsx';

export default function AlertsPage() {
  const { isSupervisor } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [acking, setAcking] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api('/api/sla-alerts'));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const acknowledge = async (alert) => {
    setAcking(alert.ticketId);
    setError('');
    setNotice('');
    try {
      await api(`/api/sla-alerts/${alert.ticketId}/ack`, { method: 'POST' });
      setNotice(`Acknowledged ticket #${alert.ticketId}. It will alert again only if the ticket is reopened and breaches.`);
      await load();
      notifyAlertsChanged();
    } catch (err) {
      setError(`Could not acknowledge #${alert.ticketId}: ${err.message}`);
    } finally {
      setAcking(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">SLA Alerts</h1>
          <p className="text-sm text-slate-500">
            {isSupervisor ? 'All active tickets' : 'Your active tickets'} at 75% or more of their first-response target.
            Targets: urgent 1h · high 4h · medium 12h · low 24h. Time spent pending on the customer does not count.
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary btn-sm">Refresh</button>
      </div>

      <Banner onClose={() => setError('')}>{error}</Banner>
      <Banner kind="success" onClose={() => setNotice('')}>{notice}</Banner>

      {!data && !error && <Spinner label="Loading alerts…" />}

      {data && (
        <>
          <div className="flex gap-3 text-sm">
            <span className="rounded-md bg-red-50 px-3 py-1.5 font-medium text-red-700">{data.counts.breached} breaching</span>
            <span className="rounded-md bg-amber-50 px-3 py-1.5 font-medium text-amber-800">{data.counts.nearing} nearing</span>
          </div>

          <div className="card overflow-hidden">
            {data.alerts.length === 0 ? (
              <EmptyState>No SLA alerts right now. Everything is within its response target or already acknowledged.</EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="th">Level</th>
                      <th className="th">Ticket</th>
                      <th className="th">Priority</th>
                      <th className="th">Status</th>
                      <th className="th">Assignee</th>
                      <th className="th">Elapsed / Target</th>
                      <th className="th text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.alerts.map((alert) => {
                      const pct = Math.min(100, Math.round((alert.elapsedMs / alert.targetMs) * 100));
                      const breached = alert.level === 'breached';
                      return (
                        <tr key={alert.ticketId} className="hover:bg-slate-50">
                          <td className="td">
                            <Badge className={breached ? 'bg-red-50 text-red-700 ring-red-600/20' : 'bg-amber-50 text-amber-800 ring-amber-600/20'}>
                              {breached ? 'Breaching' : 'Nearing'}
                            </Badge>
                            {alert.cycle > 0 && <div className="mt-1 text-xs text-slate-500">Reopened · cycle {alert.cycle}</div>}
                          </td>
                          <td className="td">
                            <Link to={`/tickets/${alert.ticketId}`} className="font-medium text-indigo-700 hover:underline">
                              #{alert.ticketId} {alert.subject}
                            </Link>
                          </td>
                          <td className="td"><PriorityBadge priority={alert.priority} /></td>
                          <td className="td">
                            <StatusBadge status={alert.status} />
                            {alert.ticket.sla.paused && <div className="mt-1 text-xs text-amber-700">Clock paused</div>}
                          </td>
                          <td className="td">{alert.primaryAssignee ? alert.primaryAssignee.name : <span className="text-slate-400">Unassigned</span>}</td>
                          <td className="td min-w-44">
                            <div className="tabular-nums">
                              {formatDuration(alert.elapsedMs)} / {formatDuration(alert.targetMs)}
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full rounded-full ${breached ? 'bg-red-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
                            </div>
                            <div className="mt-1 text-xs text-slate-500">
                              {breached ? `Over by ${formatDuration(alert.elapsedMs - alert.targetMs)}` : `${formatDuration(alert.remainingMs)} left`}
                            </div>
                          </td>
                          <td className="td text-right">
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              disabled={acking === alert.ticketId}
                              onClick={() => acknowledge(alert)}
                            >
                              {acking === alert.ticketId ? 'Acknowledging…' : 'Acknowledge'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
