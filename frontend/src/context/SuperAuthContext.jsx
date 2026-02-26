import { createContext, useContext, useState, useEffect } from 'react';
import { superApi } from '../utils/superApi';

const Ctx = createContext(null);

export function SuperAuthProvider({ children }) {
  const [admin,   setAdmin]   = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('hpos_super_token');
    if (!token) { setLoading(false); return; }
    superApi.me()
      .then(r => setAdmin(r.admin))
      .catch(() => localStorage.removeItem('hpos_super_token'))
      .finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const r = await superApi.login({ email, password });
    localStorage.setItem('hpos_super_token', r.token);
    setAdmin(r.admin);
    return r.admin;
  }

  function logout() {
    localStorage.removeItem('hpos_super_token');
    setAdmin(null);
  }

  return <Ctx.Provider value={{ admin, loading, login, logout }}>{children}</Ctx.Provider>;
}

export const useSuperAuth = () => useContext(Ctx);