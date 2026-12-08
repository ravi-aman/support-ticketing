import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, downloadFile, notifyAlertsChanged } from '../api/client.js';
import { useStaff } from '../api/useStaff.js';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Badge,
  Banner,
  CATEGORIES,
  CATEGORY_LABELS,
  EmptyState,
  PRIORITIES,
  PriorityBadge,
  SlaBadge,
  Spinner,
  STATUSES,
  StatusBadge,
  formatRelative,
} from '../components/ui.jsx';

const DEFAULTS = { sort: 'created_at', order: 'desc', page: '1', limit: '10' };
const FILTER_KEYS = ['q', 'status', 'priority', 'category', 'assignee_id', 'include_archived', 'sort', 'order', 'page', 'limit'];

function readFilters(params) {
  const f = {};
  for (const key of FILTER_KEYS) f[key] = params.get(key) ?? DEFAULTS[key] ?? '';
  return f;
}

// ---------------------------------------------------------------------------
// Create ticket modal
// ---------------------------------------------------------------------------

const EMPTY_TICKET = {
  subject: '',
  description: '',
  requester_name: '',
  requester_email: '',
  priority: 'medium',
  category: 'how_to',
  primary_assignee_id: '',
};

function CreateTicketModal({ onClose, onCreated }) {
  const { user, isSupervisor } = useAuth();
  const { staff } = useStaff();
  const [form, setForm] = useState(EMPTY_TICKET);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    const body = {
      subject: form.subject,
      description: form.description,
      requester_name: form.requester_name,
      requester_email: form.requester_email,
      priority: form.priority,
      category: form.category,
    };
    if (isSupervisor && form.primary_assignee_id !== '') {
      body.primary_assignee_id = form.primary_assignee_id === 'none' ? null : Number(form.primary_assignee_id);
    }
    try {
      const ticket = await api('/api/tickets', { method: 'POST', body });
      onCreated(ticket);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/40 px-4 py-10" onMouseDown={onClose}>
      <div className="card w-full max-w-2xl" role="dialog" aria-modal="true" aria-labelledby="create-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 id="create-title" className="text-base font-semibold">Create ticket</h2>
          <button type="button" onClick={onClose} className="cursor-pointer text-slate-400 hover:text-slate-600" aria-label="Close">✕</button>
        </div>
        <form onSubmit={submit} className="space-y-4 px-5 py-4">
          <Banner>{error}</Banner>
          <div>
            <label className="label" htmlFor="c-subject">Subject</label>
            <input id="c-subject" className="input" value={form.subject} onChange={set('subject')} required maxLength={300} autoFocus />
          </div>
          <div>
            <label className="label" htmlFor="c-description">Description</label>
            <textarea id="c-description" className="input min-h-28" value={form.description} onChange={set('description')} required />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="c-rname">Requester name</label>
              <input id="c-rname" className="input" value={form.requester_name} onChange={set('requester_name')} required />
            </div>
            <div>
              <label className="label" htmlFor="c-remail">Requester email</label>
              <input id="c-remail" type="email" className="input" value={form.requester_email} onChange={set('requester_email')} required />
            </div>
            <div>
              <label className="label" htmlFor="c-priority">Priority</label>
              <select id="c-priority" className="input" value={form.priority} onChange={set('priority')}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="c-category">Category</label>
              <select id="c-category" className="input" value={form.category} onChange={set('category')}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="c-assignee">Primary assignee</label>
              {isSupervisor ? (
                <select id="c-assignee" className="input" value={form.primary_assignee_id} onChange={set('primary_assignee_id')}>
                  <option value="">Me ({user.name})</option>
                  <option value="none">Unassigned</option>
                  {staff.filter((s) => s.id !== user.id).map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.role})</option>
                  ))}
                </select>
              ) : (
                <input id="c-assignee" className="input" value={`${user.name} (agents' tickets are assigned to themselves)`} disabled />
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Creating…' : 'Create ticket'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bulk results
// ---------------------------------------------------------------------------

function BulkResults({ result, onClose }) {
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="text-sm font-semibold">
          Bulk {result.action}: {result.succeeded} succeeded, {result.failed} failed
        </div>
        <button type="button" onClick={onClose} className="cursor-pointer text-sm text-slate-500 hover:text-slate-700">Dismiss</button>
      </div>
      <ul className="divide-y divide-slate-100">
        {result.results.map((r) => (
          <li key={String(r.ticketId)} className="flex items-start gap-3 px-4 py-2 text-sm">
            <Badge className={r.ok ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-red-50 text-red-700 ring-red-600/20'}>
              {r.ok ? 'OK' : `Failed ${r.status}`}
            </Badge>
            <Link to={`/tickets/${r.ticketId}`} className="font-medium text-indigo-700 hover:underline">#{r.ticketId}</Link>
            <span className={r.ok ? 'text-slate-600' : 'text-red-700'}>{r.reason || (r.ok ? 'Done' : '')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function QueuePage() {
  const { isSupervisor } = useAuth();
  const { staff, agents } = useStaff();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState(filters.q);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkAction, setBulkAction] = useState('close');
  const [bulkAssignee, setBulkAssignee] = useState('');
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [exporting, setExporting] = useState(false);

  const updateFilters = useCallback(
    (changes, { resetPage = true } = {}) => {
      const next = new URLSearchParams(params);
      for (const [key, value] of Object.entries(changes)) {
        if (value === '' || value === null || value === undefined || value === false || value === DEFAULTS[key]) next.delete(key);
        else next.set(key, String(value));
      }
      if (resetPage && !('page' in changes)) next.delete('page');
      setParams(next, { replace: true });
    },
    [params, setParams]
  );

  // Debounce the search box into the URL.
  useEffect(() => {
    if (search === filters.q) return undefined;
    const t = setTimeout(() => updateFilters({ q: search.trim() }), 350);
    return () => clearTimeout(t);
  }, [search, filters.q, updateFilters]);

  useEffect(() => {
    setSearch(filters.q);
  }, [filters.q]);

  const apiQuery = useMemo(() => {
    const q = {};
    for (const key of FILTER_KEYS) if (filters[key] !== '') q[key] = filters[key];
    if (q.include_archived !== 'true') delete q.include_archived;
    return q;
  }, [filters]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api('/api/tickets', { query: apiQuery });
      setData(result);
      setError('');
      // A page past the end (e.g. after filtering) jumps back to the last page.
      if (result.total > 0 && result.page > result.totalPages) updateFilters({ page: String(result.totalPages) }, { resetPage: false });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiQuery, updateFilters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setSelected(new Set());
  }, [apiQuery]);

  const items = data?.items || [];
  const allOnPageSelected = items.length > 0 && items.every((t) => selected.has(t.id));

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) items.forEach((t) => next.delete(t.id));
      else items.forEach((t) => next.add(t.id));
      return next;
    });

  const runBulk = async () => {
    setError('');
    setBulkResult(null);
    if (bulkAction === 'reassign' && bulkAssignee === '') {
      setError('Choose who to reassign the selected tickets to.');
      return;
    }
    setBulkRunning(true);
    try {
      const body = { action: bulkAction, ticketIds: [...selected] };
      if (bulkAction === 'reassign') body.assigneeId = bulkAssignee === 'none' ? null : Number(bulkAssignee);
      const result = await api('/api/tickets/bulk', { method: 'POST', body });
      setBulkResult(result);
      setSelected(new Set(result.results.filter((r) => !r.ok).map((r) => r.ticketId)));
      await load();
      notifyAlertsChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkRunning(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    setError('');
    try {
      const { page, limit, ...rest } = apiQuery;
      await downloadFile('/api/tickets/export.csv', rest, 'tickets-export.csv');
    } catch (err) {
      setError(`Export failed: ${err.message}`);
    } finally {
      setExporting(false);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setParams(new URLSearchParams(), { replace: true });
  };

  const hasFilters = ['q', 'status', 'priority', 'category', 'assignee_id', 'include_archived'].some((k) => filters[k] !== '');
  const page = data?.page || Number(filters.page);
  const totalPages = data?.totalPages || 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Ticket Queue</h1>
          <p className="text-sm text-slate-500">
            {isSupervisor ? 'All tickets.' : 'Tickets you are the primary assignee or a collaborator on.'}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" onClick={exportCsv} disabled={exporting}>
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
          <button type="button" className="btn-primary" onClick={() => setShowCreate(true)}>
            + Create Ticket
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="f-q">Search subject or description</label>
            <input id="f-q" type="search" className="input" placeholder="e.g. refund, webhook…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="f-status">Status</label>
            <select id="f-status" className="input" value={filters.status} onChange={(e) => updateFilters({ status: e.target.value })}>
              <option value="">All statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-priority">Priority</label>
            <select id="f-priority" className="input" value={filters.priority} onChange={(e) => updateFilters({ priority: e.target.value })}>
              <option value="">All priorities</option>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-category">Category</label>
            <select id="f-category" className="input" value={filters.category} onChange={(e) => updateFilters({ category: e.target.value })}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-assignee">Assignee</label>
            <select id="f-assignee" className="input" value={filters.assignee_id} onChange={(e) => updateFilters({ assignee_id: e.target.value })}>
              <option value="">Anyone</option>
              <option value="unassigned">Unassigned</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="f-sort">Sort by</label>
            <select id="f-sort" className="input" value={filters.sort} onChange={(e) => updateFilters({ sort: e.target.value })}>
              <option value="created_at">Created</option>
              <option value="updated_at">Last updated</option>
              <option value="priority">Priority</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-order">Direction</label>
            <select id="f-order" className="input" value={filters.order} onChange={(e) => updateFilters({ order: e.target.value })}>
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>
          <label className="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
              checked={filters.include_archived === 'true'}
              onChange={(e) => updateFilters({ include_archived: e.target.checked ? 'true' : '' })}
            />
            Include archived
          </label>
          {hasFilters && (
            <button type="button" onClick={clearFilters} className="mb-2 cursor-pointer text-sm font-medium text-indigo-700 hover:underline">
              Clear filters
            </button>
          )}
        </div>
      </div>

      <Banner onClose={() => setError('')}>{error}</Banner>
      <Banner kind="success" onClose={() => setNotice('')}>{notice}</Banner>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="card flex flex-wrap items-end gap-3 border-indigo-200 bg-indigo-50/50 p-3">
          <div className="mb-2 text-sm font-medium text-slate-800">{selected.size} selected</div>
          <div>
            <label className="label" htmlFor="b-action">Bulk action</label>
            <select id="b-action" className="input" value={bulkAction} onChange={(e) => setBulkAction(e.target.value)}>
              <option value="close">Close tickets</option>
              <option value="reassign">Reassign to…</option>
            </select>
          </div>
          {bulkAction === 'reassign' && (
            <div>
              <label className="label" htmlFor="b-assignee">New primary assignee</label>
              <select id="b-assignee" className="input" value={bulkAssignee} onChange={(e) => setBulkAssignee(e.target.value)}>
                <option value="">Choose…</option>
                <option value="none">Unassigned</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                {staff.filter((s) => s.role === 'supervisor').map((s) => <option key={s.id} value={s.id}>{s.name} (supervisor)</option>)}
              </select>
            </div>
          )}
          <button type="button" className="btn-primary" onClick={runBulk} disabled={bulkRunning}>
            {bulkRunning ? 'Applying…' : 'Apply'}
          </button>
          <button type="button" className="btn-secondary" onClick={() => setSelected(new Set())}>Clear selection</button>
          {!isSupervisor && (
            <p className="mb-2 w-full text-xs text-slate-600">
              Agents cannot close tickets or reassign them; the server will reject those and the reason is shown for each ticket.
            </p>
          )}
        </div>
      )}

      {bulkResult && <BulkResults result={bulkResult} onClose={() => setBulkResult(null)} />}

      {/* Table */}
      <div className="card overflow-hidden">
        {!data && loading ? (
          <div className="px-4"><Spinner label="Loading tickets…" /></div>
        ) : items.length === 0 ? (
          <EmptyState>{hasFilters ? 'No tickets match these filters.' : 'No tickets yet.'}</EmptyState>
        ) : (
          <div className={`overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="th w-10">
                    <input type="checkbox" className="h-4 w-4 accent-indigo-600" aria-label="Select all on this page" checked={allOnPageSelected} onChange={toggleAll} />
                  </th>
                  <th className="th">Ticket</th>
                  <th className="th">Status</th>
                  <th className="th">Priority</th>
                  <th className="th">Category</th>
                  <th className="th">Assignee</th>
                  <th className="th">SLA</th>
                  <th className="th">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((t) => (
                  <tr key={t.id} className={`hover:bg-slate-50 ${selected.has(t.id) ? 'bg-indigo-50/40' : ''}`}>
                    <td className="td">
                      <input type="checkbox" className="h-4 w-4 accent-indigo-600" aria-label={`Select ticket ${t.id}`} checked={selected.has(t.id)} onChange={() => toggle(t.id)} />
                    </td>
                    <td className="td max-w-md">
                      <Link to={`/tickets/${t.id}`} className="font-medium text-slate-900 hover:text-indigo-700 hover:underline">
                        <span className="text-slate-400">#{t.id}</span> {t.subject}
                      </Link>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {t.requester_name} · {t.requester_email}
                        {t.is_archived && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">Archived</span>}
                      </div>
                    </td>
                    <td className="td"><StatusBadge status={t.status} /></td>
                    <td className="td"><PriorityBadge priority={t.priority} /></td>
                    <td className="td whitespace-nowrap">{CATEGORY_LABELS[t.category]}</td>
                    <td className="td whitespace-nowrap">
                      {t.primary_assignee ? t.primary_assignee.name : <span className="text-slate-400">Unassigned</span>}
                      {t.collaborators.length > 0 && (
                        <div className="text-xs text-slate-500" title={t.collaborators.map((c) => c.name).join(', ')}>
                          +{t.collaborators.length} collaborator{t.collaborators.length > 1 ? 's' : ''}
                        </div>
                      )}
                    </td>
                    <td className="td"><SlaBadge sla={t.sla} /></td>
                    <td className="td whitespace-nowrap text-slate-500" title={new Date(t.updated_at).toLocaleString()}>{formatRelative(t.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm">
            <div className="text-slate-600">
              {data.total} matching ticket{data.total === 1 ? '' : 's'} · page {page} of {totalPages}
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="f-limit" className="text-slate-500">Per page</label>
              <select id="f-limit" className="input w-20 py-1" value={filters.limit} onChange={(e) => updateFilters({ limit: e.target.value })}>
                {['10', '25', '50', '100'].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <button type="button" className="btn-secondary btn-sm" disabled={page <= 1} onClick={() => updateFilters({ page: String(page - 1) }, { resetPage: false })}>
                ← Prev
              </button>
              <button type="button" className="btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => updateFilters({ page: String(page + 1) }, { resetPage: false })}>
                Next →
              </button>
            </div>
          </div>
        )}
      </div>

      {showCreate && (
        <CreateTicketModal
          onClose={() => setShowCreate(false)}
          onCreated={(ticket) => {
            setShowCreate(false);
            setNotice(`Ticket #${ticket.id} "${ticket.subject}" created.`);
            load();
            notifyAlertsChanged();
          }}
        />
      )}
    </div>
  );
}
