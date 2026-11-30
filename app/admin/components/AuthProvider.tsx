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
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  type User,
} from "firebase/auth";
import { getFirebaseAuth } from "../lib/firebase";
import {
  authErrorMessage,
  getRoleForEmail,
  sendPasswordSetupEmail,
} from "../lib/whitelist";
import { canAccessPath, homePathForRole, type Role } from "../lib/roles";

type AuthState = {
  user: User | null;
  role: Role | null;
  loading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const auth = getFirebaseAuth();
    return onAuthStateChanged(auth, async (u) => {
      if (!u) {
        setUser(null);
        setRole(null);
        setLoading(false);
        return;
      }

      const email = u.email ?? "";
      try {
        const r = await getRoleForEmail(email);
        if (!r) {
          await fbSignOut(auth);
          setUser(null);
          setRole(null);
          setAuthError(
            `${email || "This account"} is not authorized to access the admin.`,
          );
        } else {
          setUser(u);
          setRole(r);
          setAuthError(null);
        }
      } catch (e) {
        await fbSignOut(auth);
        setUser(null);
        setRole(null);
        setAuthError(
          e instanceof Error
            ? `Access check failed: ${e.message}`
            : "Access check failed.",
        );
      } finally {
        setLoading(false);
      }
    });
  }, []);

  // Route guard: send signed-out users to login, and keep each role inside
  // the pages it's allowed to see.
  useEffect(() => {
    if (loading) return;
    const onLoginPage = pathname === LOGIN_PATH;
    if (!user || !role) {
      if (!onLoginPage) router.replace(LOGIN_PATH);
      return;
    }
    if (onLoginPage || !canAccessPath(role, pathname)) {
      router.replace(homePathForRole(role));
    }
  }, [user, role, loading, pathname, router]);

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password);
    } catch (err) {
      throw new Error(authErrorMessage(err, "Sign-in failed."));
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordSetupEmail(email);
  }, []);

  const signOut = useCallback(async () => {
    await fbSignOut(getFirebaseAuth());
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, role, loading, authError, signIn, sendPasswordReset, signOut }),
    [user, role, loading, authError, signIn, sendPasswordReset, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
