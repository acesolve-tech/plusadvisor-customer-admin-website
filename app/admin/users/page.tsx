"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../components/AuthProvider";
import { useToast } from "../components/ToastProvider";
import {
  createAccount,
  getAccounts,
  isProtectedWhitelistEmail,
  isValidEmail,
  removeFromWhitelist,
  sendPasswordSetupEmail,
  updateRole,
  whitelistDocId,
  type SetupLinkResult,
  type WhitelistEntry,
} from "../lib/whitelist";
import {
  ROLES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type Role,
} from "../lib/roles";

function formatDate(entry: WhitelistEntry): string {
  if (!entry.addedAt) return "—";
  return entry.addedAt.toDate().toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const selectClass =
  "rounded-md border border-neutral-300 bg-white px-2.5 py-2 text-sm outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500 disabled:opacity-50";
const smallButtonClass =
  "rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40";

export default function UsersPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [entries, setEntries] = useState<WhitelistEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<Role>("admin");
  const [formError, setFormError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [shared, setShared] = useState<(SetupLinkResult & { email: string }) | null>(null);

  const myId = whitelistDocId(user?.email ?? "");
  // The owner account is hidden from every list, including its own. It stays
  // fully protected (can't be demoted or removed) by the code and Firestore rules.
  const visibleEntries =
    entries?.filter((e) => !isProtectedWhitelistEmail(e.email)) ?? null;

  const reload = useCallback(async () => {
    try {
      setEntries(await getAccounts());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load accounts.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on open
    void reload();
  }, [reload]);

  const showLink = (email: string, result: SetupLinkResult) => {
    setShared({ email, ...result });
    if (result.emailed) toast.success(`Password link emailed to ${email}.`);
    else toast.success(`Link created for ${email}. Email isn't available, so copy the link below and send it to them.`);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!isValidEmail(newEmail)) {
      setFormError("Enter a valid email address.");
      return;
    }
    setAdding(true);
    try {
      const email = whitelistDocId(newEmail);
      const result = await createAccount(email, newRole);
      setNewEmail("");
      showLink(email, result);
      await reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create the account.");
    } finally {
      setAdding(false);
    }
  };

  const handleRoleChange = async (entry: WhitelistEntry, role: Role) => {
    if (role === entry.role) return;
    setBusyId(entry.id);
    try {
      await updateRole(entry.email, role);
      await reload();
      toast.success(`${entry.email} is now ${ROLE_LABELS[role]}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to change the role.");
    } finally {
      setBusyId(null);
    }
  };

  const handleResend = async (entry: WhitelistEntry) => {
    setBusyId(entry.id);
    try {
      showLink(entry.email, await sendPasswordSetupEmail(entry.email));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send the email.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (entry: WhitelistEntry) => {
    const ok = window.confirm(
      `Remove admin access for ${entry.email}? They will no longer be able to sign in to the admin.`,
    );
    if (!ok) return;
    setBusyId(entry.id);
    try {
      await removeFromWhitelist(entry.email);
      await reload();
      toast.success(`Access removed for ${entry.email}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove access.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Users & Roles</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Create admin accounts and choose what each person can access.
          </p>
        </div>
        {visibleEntries && (
          <span className="text-sm text-neutral-500">
            {visibleEntries.length} {visibleEntries.length === 1 ? "account" : "accounts"}
          </span>
        )}
      </div>

      <form
        onSubmit={handleAdd}
        className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4"
      >
        <h2 className="text-sm font-semibold">Add a user</h2>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <div className="flex-1">
            <label htmlFor="new-email" className="sr-only">
              Email
            </label>
            <input
              id="new-email"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500"
              disabled={adding}
            />
          </div>
          <label htmlFor="new-role" className="sr-only">
            Role
          </label>
          <select
            id="new-role"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as Role)}
            disabled={adding}
            className={selectClass}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={adding || !newEmail}
            className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
          >
            {adding ? "Creating…" : "Create account"}
          </button>
        </div>
        <p className="text-xs text-neutral-500">
          {ROLE_DESCRIPTIONS[newRole]} The new user gets an email with a link
          to set their own password.
        </p>
        {formError && <p className="text-xs text-red-600">{formError}</p>}
      </form>

      {shared && (
        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
          <p className="text-amber-900">
            {shared.emailed
              ? `Emailed to ${shared.email}. You can also send them this link yourself.`
              : `Send this link to ${shared.email} (email isn't available on this server).`}{" "}
            It works once and lets them choose their own password.
          </p>
          <div className="flex gap-2">
            <input readOnly value={shared.link} onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-md border border-amber-300 bg-white px-2 py-1.5 font-mono text-xs" />
            <button type="button" className={smallButtonClass}
              onClick={() => void navigator.clipboard.writeText(shared.link).then(() => toast.success("Link copied."))}>
              Copy
            </button>
            <button type="button" className={smallButtonClass} onClick={() => setShared(null)}>
              Close
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wider text-neutral-500">
            <tr>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Added</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {visibleEntries === null && !error && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-neutral-500">
                  Loading…
                </td>
              </tr>
            )}
            {visibleEntries?.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-neutral-500">
                  No accounts yet.
                </td>
              </tr>
            )}
            {visibleEntries?.map((entry) => {
              const isOwner = isProtectedWhitelistEmail(entry.email);
              const isMe = entry.id === myId;
              // Nobody can demote or remove the owner, and you can't demote
              // or remove yourself (so the last Super Admin can't lock
              // everyone out by accident).
              const locked = isOwner || isMe;
              const busy = busyId === entry.id;
              return (
                <tr key={entry.id} className="hover:bg-neutral-50">
                  <td className="px-4 py-3 font-mono text-neutral-800">
                    {entry.email}
                    {isMe && (
                      <span className="ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-neutral-600">
                        You
                      </span>
                    )}
                    {!entry.hasPassword && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-amber-800">
                        No password yet
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Role for ${entry.email}`}
                      value={entry.role}
                      onChange={(e) => void handleRoleChange(entry, e.target.value as Role)}
                      disabled={locked || busy}
                      title={locked ? "You can't change this account's role." : undefined}
                      className={selectClass}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-neutral-500">{formatDate(entry)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => void handleResend(entry)}
                        disabled={busy}
                        title="Send this user a link to set a new password"
                        className={smallButtonClass}
                      >
                        Password link
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemove(entry)}
                        disabled={locked || busy}
                        title={locked ? "This account can't be removed." : "Remove admin access"}
                        className={`${smallButtonClass} hover:border-red-300 hover:bg-red-50 hover:text-red-700`}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
