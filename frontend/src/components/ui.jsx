// Small shared pieces: badges, banners and formatting helpers.

export const STATUSES = ['new', 'open', 'pending', 'resolved', 'closed'];
export const PRIORITIES = ['urgent', 'high', 'medium', 'low'];
export const CATEGORIES = ['bug', 'billing', 'how_to', 'other'];

export const CATEGORY_LABELS = { bug: 'Bug', billing: 'Billing', how_to: 'How-to', other: 'Other' };

const STATUS_STYLES = {
  new: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  open: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  pending: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  resolved: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  closed: 'bg-slate-100 text-slate-600 ring-slate-500/20',
};

const PRIORITY_STYLES = {
  urgent: 'bg-red-50 text-red-700 ring-red-600/20',
  high: 'bg-orange-50 text-orange-700 ring-orange-600/20',
  medium: 'bg-yellow-50 text-yellow-800 ring-yellow-600/20',
  low: 'bg-slate-50 text-slate-600 ring-slate-500/20',
};

const SLA_STYLES = {
  breached: 'bg-red-50 text-red-700 ring-red-600/20',
  nearing: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  on_track: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  met: 'bg-slate-50 text-slate-600 ring-slate-500/20',
};

const SLA_LABELS = { breached: 'Breached', nearing: 'Nearing', on_track: 'On track', met: 'Met' };

export function Badge({ className = '', children, title }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  return <Badge className={STATUS_STYLES[status] || STATUS_STYLES.closed}>{status}</Badge>;
}

export function PriorityBadge({ priority }) {
  return <Badge className={PRIORITY_STYLES[priority] || PRIORITY_STYLES.low}>{priority}</Badge>;
}

export function SlaBadge({ sla }) {
  if (!sla) return null;
  return (
    <Badge
      className={SLA_STYLES[sla.state] || SLA_STYLES.met}
      title={`${formatDuration(sla.elapsedMs)} of ${formatDuration(sla.targetMs)} response target${sla.paused ? ' (paused while pending)' : ''}`}
    >
      {SLA_LABELS[sla.state] || sla.state}
      {sla.paused ? ' · paused' : ''}
    </Badge>
  );
}

export function RoleBadge({ role }) {
  return (
    <Badge
      className={
        role === 'supervisor'
          ? 'bg-violet-50 text-violet-700 ring-violet-600/20'
          : 'bg-slate-50 text-slate-600 ring-slate-500/20'
      }
    >
      {role}
    </Badge>
  );
}

export function Banner({ kind = 'error', children, onClose }) {
  if (!children) return null;
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    info: 'border-sky-200 bg-sky-50 text-sky-800',
  };
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-md border px-4 py-3 text-sm ${styles[kind]}`}>
      <div className="flex-1">{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} className="cursor-pointer text-current opacity-60 hover:opacity-100" aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600" />
      {label}
    </div>
  );
}

export function EmptyState({ children }) {
  return <div className="px-4 py-10 text-center text-sm text-slate-500">{children}</div>;
}

/** "2h 05m", "45m", "3d 4h". */
export function formatDuration(ms) {
  const total = Math.max(0, Math.round(Number(ms) / 60000));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${minutes}m`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatRelative(value) {
  if (!value) return '—';
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
