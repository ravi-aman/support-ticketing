import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setTokenState] = useState(() => getToken());
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [sessionMessage, setSessionMessage] = useState('');
  const [signedOutManually, setSignedOutManually] = useState(false);

  const logout = useCallback((message = '') => {
    setToken(null);
    setTokenState(null);
    setUser(null);
    setSessionMessage(message);
    setSignedOutManually(!message);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) {
      setLoading(false);
      return null;
    }
    try {
      const data = await api('/api/auth/me');
      setUser(data.user);
      return data.user;
    } catch (err) {
      if (err.status === 401) logout('Your session has expired. Please sign in again.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [logout]);

  const login = useCallback(async (email, password) => {
    const data = await api('/api/auth/login', { method: 'POST', body: { email, password }, auth: false });
    setToken(data.token);
    setTokenState(data.token);
    setUser(data.user);
    setSessionMessage('');
    setSignedOutManually(false);
    return data.user;
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => logout('Your session has expired. Please sign in again.'));
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const value = useMemo(
    () => ({
      token,
      user,
      loading,
      isSupervisor: user?.role === 'supervisor',
      sessionMessage,
      signedOutManually,
      login,
      logout,
      refreshUser,
    }),
    [token, user, loading, sessionMessage, signedOutManually, login, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
