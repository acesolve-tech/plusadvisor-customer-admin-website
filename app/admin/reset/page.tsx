"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../components/AuthProvider";
import { setPasswordWithToken } from "../server/auth-actions";
import { homePathForRole } from "../lib/roles";

const inputClass =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500 disabled:opacity-60";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const { setSignedIn } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await setPasswordWithToken(token, password);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSignedIn(res.data);
      router.replace(homePathForRole(res.data.role));
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <p className="mt-4 text-sm text-red-600" role="alert">
        This link is incomplete. Open the full link from your email, or ask a Super Admin for a new one.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-4">
      <div>
        <label htmlFor="password" className="mb-1 block text-xs font-medium text-neutral-600">
          New password (at least 8 characters)
        </label>
        <input id="password" type="password" autoComplete="new-password" required minLength={8}
          value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} className={inputClass} />
      </div>
      <div>
        <label htmlFor="confirm" className="mb-1 block text-xs font-medium text-neutral-600">
          Type it again
        </label>
        <input id="confirm" type="password" autoComplete="new-password" required minLength={8}
          value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={busy} className={inputClass} />
      </div>
      <button type="submit" disabled={busy}
        className="w-full rounded-md bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50">
        {busy ? "Saving…" : "Set password and sign in"}
      </button>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">Set your password</h1>
        <p className="mt-2 text-sm text-neutral-500">Choose the password you will use to sign in to the Plus Advisor admin.</p>
        <Suspense fallback={null}>
          <ResetForm />
        </Suspense>
      </div>
    </div>
  );
}
