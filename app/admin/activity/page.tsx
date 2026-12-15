"use client";

import { useCallback, useEffect, useState } from "react";
import { unwrap } from "../lib/result";
import {
  listActivityAction,
  listActivityActorsAction,
  type ActivityQuery,
  type ActivityRow,
} from "../server/activity-actions";

const GROUPS: { value: string; label: string }[] = [
  { value: "", label: "All actions" },
  { value: "auth", label: "Sign-ins" },
  { value: "content", label: "Site content" },
  { value: "journal", label: "Journal" },
  { value: "market", label: "Market update" },
  { value: "archive", label: "Market archive" },
  { value: "file", label: "Files" },
  { value: "contact", label: "Contact" },
  { value: "users", label: "Users & roles" },
  { value: "sync", label: "Sync" },
];

const GROUP_STYLES: Record<string, string> = {
  auth: "bg-sky-50 text-sky-700",
  content: "bg-violet-50 text-violet-700",
  journal: "bg-emerald-50 text-emerald-700",
  market: "bg-amber-50 text-amber-800",
  archive: "bg-orange-50 text-orange-800",
  file: "bg-neutral-100 text-neutral-700",
  contact: "bg-pink-50 text-pink-700",
  users: "bg-indigo-50 text-indigo-700",
  sync: "bg-teal-50 text-teal-700",
};

const inputCls =
  "rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500";

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function ActivityLogPage() {
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actors, setActors] = useState<string[]>([]);
  const [actor, setActor] = useState("");
  const [group, setGroup] = useState("");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [canWrite, setCanWrite] = useState(true);

  const fetchPage = useCallback(
    async (before?: string) => {
      setLoading(true);
      try {
        const q: ActivityQuery = { actor, group, search: appliedSearch, before };
        const page = unwrap(await listActivityAction(q));
        setRows((prev) => (before && prev ? [...prev, ...page.rows] : page.rows));
        setMore(page.more);
        setCanWrite(page.canWrite);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load the activity log.");
      } finally {
        setLoading(false);
      }
    },
    [actor, group, appliedSearch],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload when the filters change
    void fetchPage();
  }, [fetchPage]);

  useEffect(() => {
    listActivityActorsAction()
      .then((r) => r.ok && setActors(r.data))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy">Activity Log</h1>
        <p className="mt-1 text-sm text-navy/60">
          Every change made in the admin, sign-ins and contact form submissions. Only Super Admins can see this page.
          Entries older than a year are removed automatically.
        </p>
      </div>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setAppliedSearch(search);
        }}
      >
        <select value={group} onChange={(e) => setGroup(e.target.value)} className={inputCls}>
          {GROUPS.map((g) => (
            <option key={g.value} value={g.value}>
              {g.label}
            </option>
          ))}
        </select>
        <select value={actor} onChange={(e) => setActor(e.target.value)} className={inputCls}>
          <option value="">Everyone</option>
          <option value="(visitor)">Website visitors</option>
          {actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search…"
          className={`${inputCls} w-64`}
        />
        <button type="submit" className="rounded-md bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90">
          Search
        </button>
        <button
          type="button"
          onClick={() => void fetchPage()}
          disabled={loading}
          className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
        >
          Refresh
        </button>
      </form>

      {!canWrite && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          New activity can&apos;t be recorded: the website&apos;s database user isn&apos;t allowed to add log lines. Run the
          deploy script (it runs scripts/migrate.mjs, which grants this) and reload this page.
        </div>
      )}

      {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {rows === null && !error && <div className="text-sm text-neutral-500">Loading…</div>}

      {rows && (
        <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
          {rows.length === 0 ? (
            <div className="px-4 py-6 text-sm text-neutral-500">No activity found.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wider text-neutral-500">
                <tr>
                  <th className="w-44 px-4 py-2 font-medium">When</th>
                  <th className="w-56 px-4 py-2 font-medium">Who</th>
                  <th className="w-40 px-4 py-2 font-medium">Action</th>
                  <th className="px-4 py-2 font-medium">What happened</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {rows.map((row) => {
                  const grp = row.action.split(".")[0];
                  const open = openId === row.id;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => setOpenId(open ? null : row.id)}
                      className={`cursor-pointer align-top hover:bg-gold/5 ${open ? "bg-gold/5" : ""}`}
                    >
                      <td className="whitespace-nowrap px-4 py-2 text-xs text-neutral-500">{when(row.at)}</td>
                      <td className="px-4 py-2 text-neutral-800">
                        {row.actor ?? <span className="text-neutral-400">Website visitor</span>}
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                            row.action.endsWith("failed") ? "bg-red-50 text-red-700" : GROUP_STYLES[grp] ?? "bg-neutral-100 text-neutral-700"
                          }`}
                        >
                          {row.action}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-neutral-700">
                        {row.summary}
                        {open && (
                          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md bg-neutral-50 p-3 text-xs text-neutral-600">
                            <dt className="font-medium">IP</dt>
                            <dd>{row.ip ?? "—"}</dd>
                            <dt className="font-medium">Role</dt>
                            <dd>{row.role ?? "—"}</dd>
                            {row.details && (
                              <>
                                <dt className="font-medium">Details</dt>
                                <dd className="break-all font-mono">{JSON.stringify(row.details)}</dd>
                              </>
                            )}
                          </dl>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {more && rows && (
        <button
          type="button"
          onClick={() => void fetchPage(rows[rows.length - 1]?.id)}
          disabled={loading}
          className="rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"
        >
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}
