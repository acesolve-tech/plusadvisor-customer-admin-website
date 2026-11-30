"use client";

import { useState } from "react";
import { useAuth } from "../components/AuthProvider";
import { isValidEmail } from "../lib/whitelist";

const inputClass =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500 disabled:opacity-60";

export default function LoginPage() {
  const { signIn, sendPasswordReset, loading, user, authError } = useAuth();
  const [mode, setMode] = useState<"signin" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!isValidEmail(email)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      await sendPasswordReset(email);
      // Same message whether or not the email exists, so this form can't be
      // used to discover which addresses have accounts.
      setNotice(
        "If that email has an account, a link to reset the password is on its way. Check your inbox (and spam folder).",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the email.");
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: "signin" | "reset") => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const displayError = error ?? (mode === "signin" ? authError : null);
  const disabled = busy || loading || !!user;

  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight">
          Plus Advisor Admin
        </h1>
        <p className="mt-2 text-sm text-neutral-500">
          {mode === "signin"
            ? "Sign in with your email and password."
            : "Enter your email and we'll send you a link to set a new password."}
        </p>

        <form
          onSubmit={mode === "signin" ? handleSignIn : handleReset}
          className="mt-6 space-y-4"
        >
          <div>
            <label htmlFor="email" className="mb-1 block text-xs font-medium text-neutral-600">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={disabled}
              className={inputClass}
            />
          </div>

          {mode === "signin" && (
            <div>
              <div className="mb-1 flex items-baseline justify-between">
                <label htmlFor="password" className="block text-xs font-medium text-neutral-600">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => switchMode("reset")}
                  className="text-xs text-neutral-500 underline hover:text-neutral-800"
                >
                  Forgot password?
                </button>
              </div>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={disabled}
                className={inputClass}
              />
            </div>
          )}

          <button
            type="submit"
            disabled={disabled}
            className="w-full rounded-md bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
          >
            {mode === "signin"
              ? busy
                ? "Signing in…"
                : "Sign in"
              : busy
                ? "Sending…"
                : "Send reset link"}
          </button>

          {mode === "reset" && (
            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="w-full text-center text-xs text-neutral-500 underline hover:text-neutral-800"
            >
              Back to sign in
            </button>
          )}
        </form>

        {notice && (
          <p className="mt-4 text-sm text-green-700" role="status">
            {notice}
          </p>
        )}
        {displayError && (
          <p className="mt-4 text-sm text-red-600" role="alert">
            {displayError}
          </p>
        )}
      </div>
    </div>
  );
}
