import { createContext, useContext, useEffect, useState, useCallback } from "react";
import api, { setStoredToken } from "../lib/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined=loading, null=anon, object=signed in

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get("/auth/me");
      setUser(data.user);
      return data.user;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Instant local balance change; call refresh() afterwards (not awaited) to reconcile with the server.
  const adjustCoins = useCallback((delta) => {
    setUser((u) => (u ? { ...u, coins: Math.max(0, (u.coins || 0) + delta) } : u));
  }, []);

  const login = async (email, password) => {
    const { data } = await api.post("/auth/login", { email, password });
    if (data.token) setStoredToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (email, username, password, referral_code, manager_invite) => {
    const payload = { email, username, password };
    if (referral_code) payload.referral_code = referral_code;
    if (manager_invite) payload.manager_invite = manager_invite;
    const { data } = await api.post("/auth/register", payload);
    if (data.token) setStoredToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try { await api.post("/auth/logout"); } catch (_) { /* ignore */ }
    setStoredToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, setUser, login, register, logout, refresh, adjustCoins }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
