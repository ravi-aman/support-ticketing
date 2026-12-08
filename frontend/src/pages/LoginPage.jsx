import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Banner } from '../components/ui.jsx';

const DEMO_PASSWORD = 'Password123!';
const DEMO_ACCOUNTS = [
  { label: 'Supervisor', name: 'Maya Patel', email: 'maya@supportqueue.local' },
  { label: 'Agent 1', name: 'Liam Chen', email: 'liam@supportqueue.local' },
  { label: 'Agent 2', name: 'Sofia Rivera', email: 'sofia@supportqueue.local' },
  { label: 'Agent 3', name: 'Noah Kim', email: 'noah@supportqueue.local' },
];

export default function LoginPage() {
  const { token, login, sessionMessage } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname && location.state.from.pathname !== '/login'
    ? `${location.state.from.pathname}${location.state.from.search || ''}`
    : '/';

  if (token) return <Navigate to={from} replace />;

  const signIn = async (e, p) => {
    setError('');
    setSubmitting(true);
    try {
      await login(e, p);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  const onSubmit = (event) => {
    event.preventDefault();
    signIn(email.trim(), password);
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">SQ</span>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Support Queue</h1>
            <p className="text-sm text-slate-500">Sign in to work the support queue</p>
          </div>
        </div>

        <div className="card p-6">
          <form onSubmit={onSubmit} className="space-y-4">
            {sessionMessage && !error && <Banner kind="info">{sessionMessage}</Banner>}
            <Banner>{error}</Banner>
            <div>
              <label htmlFor="email" className="label">Email</label>
              <input
                id="email"
                type="email"
                className="input"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="password" className="label">Password</label>
              <input
                id="password"
                type="password"
                className="input"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn-primary w-full" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="mt-6 border-t border-slate-200 pt-5">
            <p className="mb-3 text-xs font-medium text-slate-500">Demo accounts (password {DEMO_PASSWORD})</p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setEmail(account.email);
                    setPassword(DEMO_PASSWORD);
                    signIn(account.email, DEMO_PASSWORD);
                  }}
                  className="cursor-pointer rounded-md border border-slate-200 px-3 py-2 text-left hover:border-indigo-300 hover:bg-indigo-50 disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-slate-800">{account.label}</div>
                  <div className="text-xs text-slate-500">{account.name}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
