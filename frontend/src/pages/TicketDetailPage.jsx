import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, notifyAlertsChanged } from '../api/client.js';
import { useStaff } from '../api/useStaff.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Badge,
  Banner,
  CATEGORIES,
  CATEGORY_LABELS,
  PRIORITIES,
  PriorityBadge,
  SlaBadge,
  Spinner,
  StatusBadge,
  formatDateTime,
  formatDuration,
} from '../components/ui.jsx';

// Mirrors the server's lifecycle so the right buttons show; the server still decides.
const TRANSITIONS = {
  new: [{ to: 'open', label: 'Open ticket' }],
  open: [
    { to: 'pending', label: 'Pending on customer' },
    { to: 'resolved', label: 'Resolve' },
  ],
  pending: [{ to: 'open', label: 'Back to open' }],
  resolved: [
    { to: 'open', label: 'Reopen' },
    { to: 'closed', label: 'Close' },
  ],
  closed: [{ to: 'open', label: 'Reopen' }],
};

const EVENT_LABELS = {
  created: 'Created',
  updated: 'Updated',
  status_changed: 'Status changed',
  reassigned: 'Reassigned',
  reply_added: 'Reply added',
  collaborator_added: 'Collaborator added',
  collaborator_removed: 'Collaborator removed',
  archived: 'Archived',
  restored: 'Restored',
};

const EVENT_DOTS = {
  created: 'bg-sky-500',
  status_changed: 'bg-indigo-500',
  reassigned: 'bg-violet-500',
  reply_added: 'bg-emerald-500',
  archived: 'bg-slate-500',
  restored: 'bg-slate-500',
};

const EDIT_FIELDS = ['subject', 'description', 'requester_name', 'requester_email', 'priority', 'category'];

function Section({ title, children, actions }) {
  return (
    <section className="card">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        {actions}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
    </div>
  );
}

function formatEventValue(event, value, staffById) {
  if (value === null || value === undefined || value === '') return null;
  if (['reassigned', 'collaborator_added', 'collaborator_removed', 'created'].includes(event.event_type)) {
    const user = staffById[Number(value)];
    return user ? user.name : `User #${value}`;
  }
  if (event.event_type === 'reply_added') return `Reply #${value}`;
  if (event.event_type === 'updated') {
    try {
      const obj = JSON.parse(value);
      return Object.entries(obj)
        .map(([k, v]) => `${k}: ${String(v).length > 60 ? `${String(v).slice(0, 60)}…` : v}`)
        .join(' · ');
    } catch {
      return value;
    }
  }
  return value;
}

export default function TicketDetailPage() {
  const { id } = useParams();
  const { user, isSupervisor } = useAuth();
  const { staff, agents } = useStaff();
  const staffById = useMemo(() => Object.fromEntries(staff.map((s) => [s.id, s])), [staff]);

  const [ticket, setTicket] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  const [assignee, setAssignee] = useState('');
  const [newCollaborator, setNewCollaborator] = useState('');
  const [reply, setReply] = useState({ body: '', is_internal: false });
  const [customerReply, setCustomerReply] = useState('');
  const [showCustomerReply, setShowCustomerReply] = useState(false);

  const applyTicket = useCallback((t) => {
    setTicket(t);
    setAssignee(t.primary_assignee_id === null ? 'none' : String(t.primary_assignee_id));
  }, []);

  const load = useCallback(async () => {
    try {
      applyTicket(await api(`/api/tickets/${id}`));
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    }
  }, [id, applyTicket]);

  useEffect(() => {
    setTicket(null);
    setEditing(false);
    setError('');
    setNotice('');
    load();
  }, [load]);

  /** Runs a mutation, shows the server's message on failure and the new ticket on success. */
  const run = async (key, fn, successMessage) => {
    setBusy(key);
    setError('');
    setNotice('');
    try {
      const result = await fn();
      const next = result && result.ticket ? result.ticket : result;
      if (next && next.id) applyTicket(next);
      if (successMessage) setNotice(successMessage);
      notifyAlertsChanged();
      return true;
    } catch (err) {
      setError(err.message);
      if (err.status === 404 || err.status === 403) load();
      return false;
    } finally {
      setBusy('');
    }
  };

  if (loadError) {
    const message =
      loadError.status === 403
        ? 'You do not have access to this ticket. Agents can only open tickets they are assigned to or collaborate on.'
        : loadError.status === 404
          ? `Ticket #${id} does not exist.`
          : loadError.message;
    return (
      <div className="space-y-4">
        <Link to="/tickets" className="text-sm text-indigo-700 hover:underline">← Back to queue</Link>
        <Banner>{message}</Banner>
      </div>
    );
  }
  if (!ticket) return <Spinner label="Loading ticket…" />;

  const archived = Boolean(ticket.archived_at);
  const sla = ticket.sla;
  const hoursSinceClosed = ticket.closed_at ? (Date.now() - new Date(ticket.closed_at).getTime()) / 3600000 : null;
  const collaboratorIds = new Set(ticket.collaborators.map((c) => c.id));
  const addableAgents = agents.filter((a) => a.id !== ticket.primary_assignee_id && !collaboratorIds.has(a.id));
  const slaPct = Math.min(100, Math.round((sla.elapsedMs / sla.targetMs) * 100));

  const startEdit = () => {
    setForm(Object.fromEntries(EDIT_FIELDS.map((f) => [f, ticket[f]])));
    setEditing(true);
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    const changes = {};
    for (const f of EDIT_FIELDS) if (form[f] !== ticket[f]) changes[f] = form[f];
    if (Object.keys(changes).length === 0) {
      setEditing(false);
      return;
    }
    const ok = await run('edit', () => api(`/api/tickets/${ticket.id}`, { method: 'PATCH', body: changes }), 'Ticket details saved.');
    if (ok) setEditing(false);
  };

  const changeStatus = (to) =>
    run(`status-${to}`, () => api(`/api/tickets/${ticket.id}`, { method: 'PATCH', body: { status: to } }), `Status changed to ${to}.`);

  const saveAssignee = () =>
    run(
      'assignee',
      () =>
        api(`/api/tickets/${ticket.id}`, {
          method: 'PATCH',
          body: { primary_assignee_id: assignee === 'none' ? null : Number(assignee) },
        }),
      'Primary assignee updated.'
    );

  const addCollaborator = async () => {
    if (!newCollaborator) return;
    const ok = await run(
      'collab-add',
      () => api(`/api/tickets/${ticket.id}/collaborators`, { method: 'POST', body: { user_id: Number(newCollaborator) } }),
      'Collaborator added.'
    );
    if (ok) setNewCollaborator('');
  };

  const removeCollaborator = (c) =>
    run(`collab-${c.id}`, () => api(`/api/tickets/${ticket.id}/collaborators/${c.id}`, { method: 'DELETE' }), `${c.name} removed as collaborator.`);

  const postReply = async (e) => {
    e.preventDefault();
    const ok = await run(
      'reply',
      () => api(`/api/tickets/${ticket.id}/replies`, { method: 'POST', body: { body: reply.body, is_internal: reply.is_internal } }),
      reply.is_internal ? 'Internal note added.' : 'Reply posted to the customer.'
    );
    if (ok) setReply({ body: '', is_internal: false });
  };

  const postCustomerReply = async (e) => {
    e.preventDefault();
    const wasPending = ticket.status === 'pending';
    const ok = await run(
      'customer-reply',
      () => api(`/api/tickets/${ticket.id}/customer-reply`, { method: 'POST', body: { body: customerReply } }),
      wasPending ? 'Customer reply recorded; the ticket moved from pending back to open.' : 'Customer reply recorded.'
    );
    if (ok) {
      setCustomerReply('');
      setShowCustomerReply(false);
    }
  };

  const toggleArchive = () =>
    run(
      'archive',
      () => api(`/api/tickets/${ticket.id}/${archived ? 'restore' : 'archive'}`, { method: 'POST' }),
      archived ? 'Ticket restored.' : 'Ticket archived.'
    );

  return (
    <div className="space-y-4">
      <Link to="/tickets" className="text-sm text-indigo-700 hover:underline">← Back to queue</Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold break-words">
            <span className="text-slate-400">#{ticket.id}</span> {ticket.subject}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            <Badge className="bg-slate-50 text-slate-600 ring-slate-500/20">{CATEGORY_LABELS[ticket.category]}</Badge>
            <SlaBadge sla={sla} />
            {archived && <Badge className="bg-slate-200 text-slate-700 ring-slate-500/20">Archived</Badge>}
            <span>Created {formatDateTime(ticket.created_at)}</span>
          </div>
        </div>
      </div>

      {archived && (
        <Banner kind="info">
          This ticket was archived on {formatDateTime(ticket.archived_at)}. Restore it to edit, reply or change its status.
        </Banner>
      )}
      <Banner onClose={() => setError('')}>{error}</Banner>
      <Banner kind="success" onClose={() => setNotice('')}>{notice}</Banner>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Main column */}
        <div className="space-y-4 lg:col-span-2">
          <Section
            title="Details"
            actions={
              !editing && (
                <button type="button" className="btn-secondary btn-sm" onClick={startEdit} disabled={archived}>
                  Edit
                </button>
              )
            }
          >
            {editing ? (
              <form onSubmit={saveEdit} className="space-y-3">
                <div>
                  <label className="label" htmlFor="e-subject">Subject</label>
                  <input id="e-subject" className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required />
                </div>
                <div>
                  <label className="label" htmlFor="e-description">Description</label>
                  <textarea id="e-description" className="input min-h-28" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="e-rname">Requester name</label>
                    <input id="e-rname" className="input" value={form.requester_name} onChange={(e) => setForm({ ...form, requester_name: e.target.value })} required />
                  </div>
                  <div>
                    <label className="label" htmlFor="e-remail">Requester email</label>
                    <input id="e-remail" type="email" className="input" value={form.requester_email} onChange={(e) => setForm({ ...form, requester_email: e.target.value })} required />
                  </div>
                  <div>
                    <label className="label" htmlFor="e-priority">Priority</label>
                    <select id="e-priority" className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                      {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="e-category">Category</label>
                    <select id="e-category" className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                      {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
                    </select>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
                  <button type="submit" className="btn-primary" disabled={busy === 'edit'}>{busy === 'edit' ? 'Saving…' : 'Save changes'}</button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <p className="text-sm whitespace-pre-wrap text-slate-800">{ticket.description}</p>
                <dl className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-3">
                  <Field label="Requester">{ticket.requester_name}</Field>
                  <Field label="Requester email">
                    <a className="text-indigo-700 hover:underline" href={`mailto:${ticket.requester_email}`}>{ticket.requester_email}</a>
                  </Field>
                  <Field label="Last updated">{formatDateTime(ticket.updated_at)}</Field>
                </dl>
              </div>
            )}
          </Section>

          <Section title={`Replies (${ticket.replies.length})`}>
            {ticket.replies.length === 0 ? (
              <p className="text-sm text-slate-500">No replies yet.</p>
            ) : (
              <ol className="space-y-3">
                {ticket.replies.map((r) => {
                  const fromCustomer = r.author_type === 'requester';
                  const style = fromCustomer
                    ? 'border-sky-200 bg-sky-50/50'
                    : r.is_internal
                      ? 'border-amber-200 bg-amber-50/60'
                      : 'border-slate-200 bg-white';
                  return (
                    <li key={r.id} className={`rounded-md border px-4 py-3 ${style}`}>
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-800">
                          {fromCustomer ? r.requester_author_name : r.author_name || 'Former staff member'}
                        </span>
                        {fromCustomer ? (
                          <Badge className="bg-sky-100 text-sky-800 ring-sky-600/20">Customer Reply</Badge>
                        ) : r.is_internal ? (
                          <Badge className="bg-amber-100 text-amber-800 ring-amber-600/20">Internal Note</Badge>
                        ) : (
                          <Badge className="bg-emerald-50 text-emerald-700 ring-emerald-600/20">Public Reply</Badge>
                        )}
                        <span className="text-slate-500">{formatDateTime(r.created_at)}</span>
                      </div>
                      <p className="text-sm whitespace-pre-wrap text-slate-800">{r.body}</p>
                    </li>
                  );
                })}
              </ol>
            )}

            <form onSubmit={postReply} className="mt-4 space-y-2 border-t border-slate-100 pt-4">
              <label className="label" htmlFor="reply-body">{reply.is_internal ? 'Internal note (staff only)' : 'Reply to the customer'}</label>
              <textarea
                id="reply-body"
                className={`input min-h-24 ${reply.is_internal ? 'bg-amber-50/40' : ''}`}
                value={reply.body}
                onChange={(e) => setReply({ ...reply, body: e.target.value })}
                placeholder={reply.is_internal ? 'Only staff can see this note…' : 'Write a reply the customer will see…'}
                disabled={archived}
                required
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-amber-600"
                    checked={reply.is_internal}
                    onChange={(e) => setReply({ ...reply, is_internal: e.target.checked })}
                    disabled={archived}
                  />
                  Internal note
                </label>
                <button type="submit" className="btn-primary" disabled={archived || busy === 'reply' || !reply.body.trim()}>
                  {busy === 'reply' ? 'Posting…' : reply.is_internal ? 'Add note' : 'Send reply'}
                </button>
              </div>
              {!reply.is_internal && !ticket.first_responded_at && (
                <p className="text-xs text-slate-500">The first public reply stops the response clock for this ticket.</p>
              )}
            </form>
          </Section>

          <Section title="Timeline">
            <p className="mb-4 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              🔒 Read-only audit history. Events are append-only: the database rejects any attempt to edit or delete them.
            </p>
            <ol className="relative space-y-4 border-l border-slate-200 pl-5">
              {ticket.events.map((ev) => {
                const oldV = formatEventValue(ev, ev.old_value, staffById);
                const newV = formatEventValue(ev, ev.new_value, staffById);
                return (
                  <li key={ev.id} className="relative">
                    <span className={`absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full ring-4 ring-white ${EVENT_DOTS[ev.event_type] || 'bg-slate-400'}`} />
                    <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                      <span className="font-medium text-slate-900">{EVENT_LABELS[ev.event_type] || ev.event_type}</span>
                      <code className="rounded bg-slate-100 px-1 text-[11px] text-slate-500">{ev.event_type}</code>
                      <span className="text-xs text-slate-500">
                        {ev.actor_name || (ev.actor_id ? `User #${ev.actor_id}` : 'Customer / system')} · {formatDateTime(ev.created_at)}
                      </span>
                    </div>
                    {(oldV || newV) && (
                      <div className="mt-0.5 text-sm text-slate-700">
                        {oldV && <span className="text-slate-500 line-through decoration-slate-300">{oldV}</span>}
                        {oldV && newV && <span className="mx-1.5 text-slate-400">→</span>}
                        {newV && <span>{newV}</span>}
                      </div>
                    )}
                    {ev.details && <div className="mt-0.5 text-xs text-slate-500">{ev.details}</div>}
                  </li>
                );
              })}
            </ol>
          </Section>
        </div>

        {/* Side column */}
        <div className="space-y-4">
          <Section title="Status">
            <div className="mb-3 flex items-center gap-2 text-sm">
              Current: <StatusBadge status={ticket.status} />
            </div>
            <div className="flex flex-col gap-2">
              {TRANSITIONS[ticket.status].map(({ to, label }) => {
                let hint = '';
                if (to === 'closed' && !isSupervisor) hint = 'Supervisors only';
                if (ticket.status === 'closed' && to === 'open') {
                  hint = hoursSinceClosed !== null && hoursSinceClosed <= 72
                    ? `${Math.max(0, Math.floor(72 - hoursSinceClosed))}h left to reopen`
                    : '72h reopen window has passed';
                }
                return (
                  <button
                    key={to}
                    type="button"
                    className={to === 'closed' ? 'btn-secondary justify-between' : 'btn-secondary justify-between'}
                    onClick={() => changeStatus(to)}
                    disabled={archived || busy.startsWith('status')}
                  >
                    <span>{busy === `status-${to}` ? 'Updating…' : label}</span>
                    <span className="text-xs font-normal text-slate-400">{hint || `→ ${to}`}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 border-t border-slate-100 pt-4">
              {showCustomerReply ? (
                <form onSubmit={postCustomerReply} className="space-y-2">
                  <label className="label" htmlFor="cust-reply">Customer reply from {ticket.requester_name}</label>
                  <textarea id="cust-reply" className="input min-h-20" value={customerReply} onChange={(e) => setCustomerReply(e.target.value)} required />
                  <div className="flex gap-2">
                    <button type="submit" className="btn-primary btn-sm" disabled={busy === 'customer-reply' || !customerReply.trim()}>
                      {busy === 'customer-reply' ? 'Recording…' : 'Record reply'}
                    </button>
                    <button type="button" className="btn-secondary btn-sm" onClick={() => setShowCustomerReply(false)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="btn-secondary w-full"
                  disabled={archived}
                  onClick={() => {
                    setCustomerReply('Thanks, here is the information you asked for.');
                    setShowCustomerReply(true);
                  }}
                >
                  Simulate Customer Reply
                </button>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Logs a reply from the requester. A pending ticket moves back to open and its response clock resumes.
              </p>
            </div>
          </Section>

          <Section title="Response SLA">
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">State</span>
                <SlaBadge sla={sla} />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Elapsed / target</span>
                  <span className="font-medium tabular-nums">{formatDuration(sla.elapsedMs)} / {formatDuration(sla.targetMs)}</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${sla.state === 'breached' ? 'bg-red-500' : sla.state === 'nearing' ? 'bg-amber-500' : 'bg-emerald-500'}`}
                    style={{ width: `${slaPct}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">First response</span>
                <span>{ticket.first_responded_at ? formatDateTime(ticket.first_responded_at) : 'Not yet'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Clock</span>
                <span>
                  {ticket.first_responded_at
                    ? 'Stopped (responded)'
                    : sla.paused
                      ? `Paused since ${formatDateTime(ticket.pending_started_at)}`
                      : 'Running'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Earlier pending time</span>
                <span className="tabular-nums">{formatDuration(ticket.total_pending_ms)}</span>
              </div>
              {ticket.reopen_breach_cycle > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Reopened</span>
                  <span>{ticket.reopen_breach_cycle} time{ticket.reopen_breach_cycle > 1 ? 's' : ''}</span>
                </div>
              )}
              {ticket.closed_at && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Closed</span>
                  <span>{formatDateTime(ticket.closed_at)}</span>
                </div>
              )}
            </div>
          </Section>

          <Section title="Assignment">
            <div className="space-y-4">
              <div>
                <label className="label" htmlFor="assignee">Primary assignee</label>
                {isSupervisor ? (
                  <div className="flex gap-2">
                    <select id="assignee" className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={archived}>
                      <option value="none">Unassigned</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.role === 'supervisor' ? ' (supervisor)' : ''}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={saveAssignee}
                      disabled={archived || busy === 'assignee' || assignee === (ticket.primary_assignee_id === null ? 'none' : String(ticket.primary_assignee_id))}
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="text-sm font-medium text-slate-900">
                      {ticket.primary_assignee ? ticket.primary_assignee.name : 'Unassigned'}
                      {ticket.primary_assignee_id === user.id && <span className="ml-1 text-slate-500">(you)</span>}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">Only supervisors can reassign tickets.</p>
                  </>
                )}
              </div>

              <div className="border-t border-slate-100 pt-4">
                <div className="label">Collaborators</div>
                {ticket.collaborators.length === 0 ? (
                  <p className="text-sm text-slate-500">No collaborators.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {ticket.collaborators.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                        <span>
                          {c.name}
                          {c.id === user.id && <span className="ml-1 text-slate-500">(you)</span>}
                        </span>
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          onClick={() => removeCollaborator(c)}
                          disabled={archived || busy === `collab-${c.id}`}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex gap-2">
                  <select
                    className="input"
                    aria-label="Agent to add as collaborator"
                    value={newCollaborator}
                    onChange={(e) => setNewCollaborator(e.target.value)}
                    disabled={archived || addableAgents.length === 0}
                  >
                    <option value="">{addableAgents.length ? 'Add an agent…' : 'No other agents to add'}</option>
                    {addableAgents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <button type="button" className="btn-secondary" onClick={addCollaborator} disabled={archived || !newCollaborator || busy === 'collab-add'}>
                    Add
                  </button>
                </div>
              </div>
            </div>
          </Section>

          <Section title="Archive">
            <p className="mb-3 text-sm text-slate-600">
              {archived
                ? 'Restoring puts the ticket back in the queue so it can be worked again.'
                : 'Archiving hides the ticket from the queue and alerts. Its history is kept.'}
            </p>
            <button
              type="button"
              className={archived ? 'btn-primary w-full' : 'btn-danger w-full'}
              onClick={toggleArchive}
              disabled={busy === 'archive'}
            >
              {busy === 'archive' ? 'Working…' : archived ? 'Restore ticket' : 'Archive ticket'}
            </button>
          </Section>
        </div>
      </div>
    </div>
  );
}
