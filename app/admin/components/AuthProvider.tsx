"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  getMe,
  requestPasswordReset,
  signIn as signInAction,
  signOut as signOutAction,
  type Me,
} from "../server/auth-actions";
import { unwrap } from "../lib/result";
import { canAccessPath, homePathForRole, type Role } from "../lib/roles";

export type AdminUser = { email: string; displayName: string | null };

type AuthState = {
  user: AdminUser | null;
  role: Role | null;
  loading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  /** Call after signing in another way (e.g. a password link). */
  setSignedIn: (me: Me) => void;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}

const LOGIN_PATH = "/admin/login";
// Pages anyone can open without signing in.
export const PUBLIC_ADMIN_PATHS = [LOGIN_PATH, "/admin/reset"];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((res) => {
        if (cancelled) return;
        if (res.ok) setMe(res.data);
        else setAuthError(res.error);
      })
      .catch(() => !cancelled && setAuthError("Couldn't reach the server. Check your connection."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  // Route guard: send signed-out users to login, and keep each role inside
  // the pages it's allowed to see.
  useEffect(() => {
    if (loading) return;
    const onPublicPage = PUBLIC_ADMIN_PATHS.includes(pathname);
    if (!me) {
      if (!onPublicPage) router.replace(LOGIN_PATH);
      return;
    }
    if (pathname === LOGIN_PATH || (!onPublicPage && !canAccessPath(me.role, pathname))) {
      router.replace(homePathForRole(me.role));
    }
  }, [me, loading, pathname, router]);

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setMe(unwrap(await signInAction(email.trim(), password)));
  }, []);

  const setSignedIn = useCallback((next: Me) => {
    setAuthError(null);
    setMe(next);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    unwrap(await requestPasswordReset(email));
  }, []);

  const signOut = useCallback(async () => {
    await signOutAction();
    setMe(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user: me ? { email: me.email, displayName: null } : null,
      role: me?.role ?? null,
      loading,
      authError,
      signIn,
      setSignedIn,
      sendPasswordReset,
      signOut,
    }),
    [me, loading, authError, signIn, setSignedIn, sendPasswordReset, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
