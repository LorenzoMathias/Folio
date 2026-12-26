import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api, getStoredToken, setStoredToken, setUnauthorizedHandler } from "../lib/api";
import type { Department, User } from "../types/api";

interface AuthContextValue {
  user: User | null;
  departments: Department[];
  departmentMap: Record<string, Department>;
  loading: boolean;
  canWrite: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  const logout = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setDepartments([]);
    setLoading(false);
  }, []);

  const loadSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const [me, depts] = await Promise.all([api.me(), api.listDepartments()]);
      setUser(me);
      setDepartments(depts);
    } catch {
      setStoredToken(null);
      setUser(null);
      setDepartments([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const tokenRes = await api.login(email, password);
      setStoredToken(tokenRes.access_token);
      await loadSession();
    },
    [loadSession],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      await api.register({ name, email, password });
      await login(email, password);
    },
    [login],
  );

  const departmentMap = useMemo(() => {
    const map: Record<string, Department> = {};
    for (const dept of departments) {
      map[dept.id] = dept;
    }
    return map;
  }, [departments]);

  const isAdmin = user?.role === "admin";
  const canWrite = user?.role === "admin" || user?.role === "editor";

  return (
    <AuthContext.Provider
      value={{
        user,
        departments,
        departmentMap,
        loading,
        canWrite,
        isAdmin,
        login,
        register,
        logout,
        refreshUser: loadSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
