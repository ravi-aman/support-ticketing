import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import Navbar from './components/Navbar.jsx';
import { Spinner } from './components/ui.jsx';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import QueuePage from './pages/QueuePage.jsx';
import TicketDetailPage from './pages/TicketDetailPage.jsx';
import AlertsPage from './pages/AlertsPage.jsx';

function ProtectedLayout() {
  const { token, user, loading, signedOutManually } = useAuth();
  const location = useLocation();

  // Remember where to come back to, except after a deliberate logout (the next person starts fresh).
  if (!token) return <Navigate to="/login" replace state={signedOutManually ? undefined : { from: location }} />;
  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Checking your session…" />
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}

function NotFound() {
  return (
    <div className="card p-8 text-center">
      <h1 className="text-lg font-semibold">Page not found</h1>
      <p className="mt-1 text-sm text-slate-500">The page you asked for does not exist.</p>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<ProtectedLayout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/tickets" element={<QueuePage />} />
        <Route path="/tickets/:id" element={<TicketDetailPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
