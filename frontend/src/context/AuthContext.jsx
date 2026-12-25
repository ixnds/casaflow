import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  api,
  clearStoredTokens,
  getStoredTokens,
  setStoredTokens,
} from "../lib/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async () => {
    const tokens = getStoredTokens();
    if (!tokens?.access) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await api.me();
      setUser(me);
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
    const handleUnauthorized = () => {
      clearStoredTokens();
      setUser(null);
    };
    window.addEventListener("casaflow:unauthorized", handleUnauthorized);
    return () =>
      window.removeEventListener("casaflow:unauthorized", handleUnauthorized);
  }, [loadProfile]);

  const login = useCallback(async (username, password) => {
    const tokens = await api.login(username, password);
    setStoredTokens(tokens);
    const me = await api.me();
    setUser(me);
    return me;
  }, []);

  const register = useCallback(async (payload) => {
    const res = await api.register(payload);
    setStoredTokens({ access: res.access, refresh: res.refresh });
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    clearStoredTokens();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}
