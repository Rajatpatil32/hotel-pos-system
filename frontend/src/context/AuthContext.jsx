import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../utils/api';
import { applyTheme, resetTheme } from '../utils/applyTheme';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser]     = useState(null);
  const [loading, setLoad]  = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('hpos_token');
    if (!token) { setLoad(false); return; }
    api.me()
      .then(r => {
        setUser(r.user);
        // Apply tenant theme on page reload
        if (r.user?.theme) applyTheme(r.user.theme);
      })
      .catch(() => localStorage.removeItem('hpos_token'))
      .finally(() => setLoad(false));
  }, []);

  useEffect(() => {
    const h = () => setUser(null);
    window.addEventListener('hpos:unauthorized', h);
    return () => window.removeEventListener('hpos:unauthorized', h);
  }, []);

  const login = useCallback(async (email, password) => {
    const r = await api.login({ email, password });
    localStorage.setItem('hpos_token', r.token);
    setUser(r.user);
    // Apply tenant theme immediately on login
    if (r.user?.theme) applyTheme(r.user.theme);
    else resetTheme();
    return r.user;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('hpos_token');
    resetTheme();
    setUser(null);
  }, []);

  return <Ctx.Provider value={{ user, loading, login, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);