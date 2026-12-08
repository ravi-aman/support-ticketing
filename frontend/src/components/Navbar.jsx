import { useCallback, useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { RoleBadge } from './ui.jsx';

const linkClass = ({ isActive }) =>
  `inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
  }`;

export default function Navbar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [alertCount, setAlertCount] = useState(null);

  const loadAlerts = useCallback(async () => {
    try {
      const data = await api('/api/sla-alerts');
      setAlertCount(data.counts ? data.counts.total : data.alerts.length);
    } catch {
      setAlertCount(null);
    }
  }, []);

  // Refresh on every navigation, when a page reports a change, and once a minute.
  useEffect(() => {
    loadAlerts();
  }, [loadAlerts, location.pathname]);

  useEffect(() => {
    const onChange = () => loadAlerts();
    window.addEventListener('sla-alerts:changed', onChange);
    const timer = setInterval(loadAlerts, 60000);
    return () => {
      window.removeEventListener('sla-alerts:changed', onChange);
      clearInterval(timer);
    };
  }, [loadAlerts]);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
        <NavLink to="/" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-indigo-600 text-xs font-bold text-white">SQ</span>
          Support Queue
        </NavLink>

        <nav className="flex items-center gap-1">
          <NavLink to="/" end className={linkClass}>
            Dashboard
          </NavLink>
          <NavLink to="/tickets" className={linkClass}>
            Queue
          </NavLink>
          <NavLink to="/alerts" className={linkClass}>
            SLA Alerts
            {alertCount !== null && (
              <span
                className={`min-w-5 rounded-full px-1.5 py-0.5 text-center text-xs font-semibold ${
                  alertCount > 0 ? 'bg-red-600 text-white' : 'bg-slate-200 text-slate-600'
                }`}
                aria-label={`${alertCount} open alerts`}
              >
                {alertCount}
              </span>
            )}
          </NavLink>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <div className="text-right leading-tight">
            <div className="text-sm font-medium text-slate-900">{user.name}</div>
            <div className="text-xs text-slate-500">{user.email}</div>
          </div>
          <RoleBadge role={user.role} />
          <button type="button" onClick={handleLogout} className="btn-secondary btn-sm">
            Logout
          </button>
        </div>
      </div>
    </header>
  );
}
