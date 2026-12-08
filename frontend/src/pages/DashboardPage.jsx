import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Banner, EmptyState, Spinner, StatusBadge } from '../components/ui.jsx';

const STATUS_BAR_COLORS = {
  new: 'bg-sky-500',
  open: 'bg-indigo-500',
  pending: 'bg-amber-500',
  resolved: 'bg-emerald-500',
  closed: 'bg-slate-400',
};

function MetricCard({ label, value, hint, to, tone = 'default' }) {
  const tones = {
    default: 'text-slate-900',
    warn: 'text-amber-700',
    danger: 'text-red-700',
    good: 'text-emerald-700',
  };
  return (
    <Link to={to} className="card block p-4 transition-colors hover:border-indigo-300">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-3xl font-semibold tabular-nums ${tones[tone]}`}>{value}</div>
      <div className="mt-1 text-xs text-slate-500">{hint}</div>
    </Link>
  );
}

function formatWeek(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function DashboardPage() {
  const { isSupervisor } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await api('/api/dashboard'));
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error && !data) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <Banner>
          Could not load the dashboard: {error}{' '}
          <button type="button" onClick={load} className="cursor-pointer font-medium underline">Retry</button>
        </Banner>
      </div>
    );
  }
  if (!data) return <Spinner label="Loading dashboard…" />;

  const { summary, byStatus, byAgent, resolvedLast8Weeks } = data;
  const statusTotal = byStatus.reduce((sum, s) => sum + s.count, 0);
  const weekMax = Math.max(1, ...resolvedLast8Weeks.map((w) => w.count));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Dashboard</h1>
          <p className="text-sm text-slate-500">
            {isSupervisor ? 'Whole support queue (archived tickets excluded).' : 'Tickets you own or collaborate on (archived tickets excluded).'}
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary btn-sm">Refresh</button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Open Tickets" value={summary.openCount} hint="Status open" to="/tickets?status=open" />
        <MetricCard
          label="Pending on Customer"
          value={summary.pendingCustomerCount}
          hint="Response clock paused"
          to="/tickets?status=pending"
          tone="warn"
        />
        <MetricCard
          label="Resolved This Week"
          value={summary.resolvedThisWeekCount}
          hint="Since Monday"
          to="/tickets?status=resolved"
          tone="good"
        />
        <MetricCard
          label="Breaching SLA"
          value={summary.breachingCount}
          hint="Past the response target"
          to="/alerts"
          tone={summary.breachingCount > 0 ? 'danger' : 'default'}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="card-header">Tickets by Status</h2>
          <ul className="divide-y divide-slate-100">
            {byStatus.map((s) => {
              const pct = statusTotal ? Math.round((s.count / statusTotal) * 100) : 0;
              return (
                <li key={s.status}>
                  <Link to={`/tickets?status=${s.status}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                    <span className="w-20"><StatusBadge status={s.status} /></span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <span className={`block h-full rounded-full ${STATUS_BAR_COLORS[s.status]}`} style={{ width: `${pct}%` }} />
                    </span>
                    <span className="w-16 text-right text-sm font-medium tabular-nums">{s.count}</span>
                    <span className="w-10 text-right text-xs text-slate-400 tabular-nums">{pct}%</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="card">
          <h2 className="card-header">Resolved Last 8 Weeks</h2>
          <div className="px-4 pt-6 pb-4">
            <div className="flex h-44 items-end gap-2 border-b border-slate-200">
              {resolvedLast8Weeks.map((w) => (
                <div key={w.weekStart} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-xs font-medium text-slate-700 tabular-nums">{w.count}</span>
                  <div
                    className="w-full max-w-10 rounded-t bg-indigo-500"
                    style={{ height: `${(w.count / weekMax) * 85}%`, minHeight: w.count ? 4 : 1 }}
                    title={`Week of ${formatWeek(w.weekStart)}: ${w.count} resolved`}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              {resolvedLast8Weeks.map((w) => (
                <div key={w.weekStart} className="flex-1 text-center text-[11px] text-slate-500">{formatWeek(w.weekStart)}</div>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-400">Tickets moved to resolved, by week (weeks start Monday).</p>
          </div>
        </section>
      </div>

      <section className="card overflow-hidden">
        <h2 className="card-header">Tickets by Agent</h2>
        {byAgent.length === 0 ? (
          <EmptyState>No agents to show.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="th">Agent</th>
                  <th className="th text-right">Assigned</th>
                  <th className="th text-right">Open</th>
                  <th className="th text-right">Resolved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byAgent.map((a) => (
                  <tr key={a.agentId} className="hover:bg-slate-50">
                    <td className="td">
                      <Link to={`/tickets?assignee_id=${a.agentId}`} className="font-medium text-indigo-700 hover:underline">
                        {a.agentName}
                      </Link>
                    </td>
                    <td className="td text-right tabular-nums">{a.assignedCount}</td>
                    <td className="td text-right tabular-nums">{a.openCount}</td>
                    <td className="td text-right tabular-nums">{a.resolvedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-4 py-2 text-xs text-slate-400">Open counts new, open and pending tickets; resolved counts resolved and closed ones.</p>
          </div>
        )}
      </section>
    </div>
  );
}
