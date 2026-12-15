"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "../../components/ToastProvider";
import { CATEGORY_KEYS, CATEGORY_LABELS, type CategoryKey } from "../../lib/market-updates";
import { unwrap } from "../../lib/result";
import {
  archiveSetupAction,
  deleteArchiveAction,
  listArchiveAction,
  restoreArchiveAction,
  updateArchiveAction,
  type ArchiveRow,
} from "../../server/archive-actions";
import { refreshMarketEntries } from "../../lib/market-updates";

const inputCls =
  "rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500";

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function size(bytes: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** "1797…-0e02122b-report.pdf" → "report.pdf" (drops the internal upload numbers). */
const displayFileName = (name: string) => name.replace(/^\d{10,}-(?:[0-9a-f]{8}-)?(?:\d{10,}-)?/, "");

const categoryLabel = (key: string) => CATEGORY_LABELS[key as CategoryKey] ?? key;

export default function MarketArchivePage() {
  const toast = useToast();
  const [setupProblems, setSetupProblems] = useState<string[]>([]);
  const [rows, setRows] = useState<ArchiveRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string>("");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(unwrap(await listArchiveAction()));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the archive.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on open
    void load();
    archiveSetupAction()
      .then((r) => setSetupProblems(r.ok ? r.data : [r.error]))
      .catch(() => {});
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        (!category || r.categoryKey === category) &&
        (!q || r.label.toLowerCase().includes(q) || (r.fileName ?? "").toLowerCase().includes(q)),
    );
  }, [rows, category, search]);

  const totalBytes = useMemo(() => (rows ?? []).reduce((sum, r) => sum + (r.sizeBytes ?? 0), 0), [rows]);

  const run = async (id: string, body: () => Promise<void>) => {
    setBusyId(id);
    setError(null);
    try {
      await body();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = (row: ArchiveRow) => {
    if (!window.confirm(`Move "${row.label}" back to the active Market Update list?\n\nIt will show on the website again, at the end of ${categoryLabel(row.categoryKey)}.`)) return;
    void run(row.id, async () => {
      unwrap(await restoreArchiveAction(row.id));
      void refreshMarketEntries();
      toast.success(`Moved "${row.label}" back to active market updates.`);
    });
  };

  const handleDelete = (row: ArchiveRow) => {
    if (!window.confirm(`Delete "${row.label}" from the archive for good?\n\nIts PDF is removed from Firebase Storage. This cannot be undone.`)) return;
    void run(row.id, async () => {
      unwrap(await deleteArchiveAction(row.id));
      toast.success(`Deleted "${row.label}" from the archive.`);
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link href="/admin/market-update" className="text-sm text-navy/60 hover:text-navy">
            ← Market Update
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">Market Archive</h1>
          <p className="mt-1 text-sm text-navy/60">
            Older reports kept in Firebase Storage instead of on the server. Archived reports are not shown on the website.
            {rows && rows.length > 0 && ` ${rows.length} ${rows.length === 1 ? "report" : "reports"}, ${size(totalBytes)} in total.`}
          </p>
        </div>
      </div>

      {setupProblems.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p className="font-medium">Firebase isn&apos;t connected on this server yet, so uploading and archiving won&apos;t work:</p>
          <ul className="mt-1 list-disc pl-5">
            {setupProblems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <p className="mt-1">Add the missing settings to the site&apos;s env file, then redeploy (or restart the site).</p>
        </div>
      )}

      {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <UploadForm
          onDone={async (label) => {
            toast.success(`Uploaded "${label}" to the archive.`);
            await load();
          }}
        />

      <div className="flex flex-wrap items-center gap-2">
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
          <option value="">All categories</option>
          {CATEGORY_KEYS.map((k) => (
            <option key={k} value={k}>
              {CATEGORY_LABELS[k]}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search label or file name"
          className={`${inputCls} w-64`}
        />
      </div>

      {rows === null && !error && <div className="text-sm text-neutral-500">Loading…</div>}

      {rows && (
        <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-sm text-neutral-500">
              {rows.length === 0
                ? "Nothing archived yet. Use “Move to Archive” on a market update, or upload a PDF above."
                : "No reports match these filters."}
            </div>
          ) : (
            <table className="w-full table-fixed text-sm">
              <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wider text-neutral-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Label</th>
                  <th className="w-44 px-4 py-2 font-medium">Category</th>
                  <th className="w-24 px-4 py-2 font-medium">Size</th>
                  <th className="w-60 px-4 py-2 font-medium">Archived</th>
                  <th className="w-[25rem] px-4 py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {filtered.map((row) =>
                  editingId === row.id ? (
                    <EditRow
                      key={row.id}
                      row={row}
                      onCancel={() => setEditingId(null)}
                      onSave={(patch) =>
                        run(row.id, async () => {
                          unwrap(await updateArchiveAction(row.id, patch));
                          setEditingId(null);
                        })
                      }
                    />
                  ) : (
                    <tr key={row.id} className="align-top hover:bg-gold/5">
                      <td className="px-4 py-2 text-neutral-800">
                        <div className="truncate" title={row.label}>
                          {row.label || <span className="text-neutral-400">(no label)</span>}
                        </div>
                        {row.fileName && (
                          <div className="truncate text-xs text-neutral-400" title={displayFileName(row.fileName)}>
                            {displayFileName(row.fileName)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2 text-neutral-600">{categoryLabel(row.categoryKey)}</td>
                      <td className="px-4 py-2 text-neutral-600">{row.isLink ? "Link" : size(row.sizeBytes)}</td>
                      <td className="px-4 py-2 text-xs text-neutral-500">
                        {when(row.archivedAt)}
                        {row.archivedBy && (
                          <div className="truncate" title={row.archivedBy}>
                            by {row.archivedBy}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex gap-2">
                          <a
                            href={`/api/admin/market-archive/${encodeURIComponent(row.id)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-md border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-100"
                          >
                            Open PDF
                          </a>
                          <button
                            type="button"
                            onClick={() => setEditingId(row.id)}
                            disabled={busyId !== null}
                            className="rounded-md border border-neutral-200 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-100 disabled:opacity-40"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRestore(row)}
                            disabled={busyId !== null}
                            title="Put this report back on the live Market Update list and website"
                            className="whitespace-nowrap rounded-md bg-navy px-2 py-1 text-xs font-medium text-white hover:bg-navy/90 disabled:opacity-40"
                          >
                            {busyId === row.id ? "Moving…" : "Move to Active"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(row)}
                            disabled={busyId !== null}
                            className="rounded-md border border-neutral-200 px-2 py-1 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 disabled:opacity-40"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function EditRow({
  row,
  onCancel,
  onSave,
}: {
  row: ArchiveRow;
  onCancel: () => void;
  onSave: (patch: { label: string; categoryKey: string }) => void;
}) {
  const [label, setLabel] = useState(row.label);
  const [categoryKey, setCategoryKey] = useState(row.categoryKey);
  return (
    <tr className="bg-neutral-50">
      <td className="px-4 py-2">
        <input value={label} onChange={(e) => setLabel(e.target.value)} className={`${inputCls} w-full`} />
      </td>
      <td className="px-4 py-2" colSpan={3}>
        <select value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)} className={inputCls}>
          {CATEGORY_KEYS.map((k) => (
            <option key={k} value={k}>
              {CATEGORY_LABELS[k]}
            </option>
          ))}
        </select>
      </td>
      <td className="px-4 py-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onSave({ label: label.trim(), categoryKey })}
            disabled={!label.trim()}
            className="rounded-md bg-navy px-3 py-1 text-xs font-medium text-white hover:bg-navy/90 disabled:opacity-50"
          >
            Save
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-neutral-300 bg-white px-3 py-1 text-xs text-neutral-700 hover:bg-neutral-50"
          >
            Cancel
          </button>
        </div>
      </td>
    </tr>
  );
}

function UploadForm({ onDone }: { onDone: (label: string) => Promise<void> }) {
  const [categoryKey, setCategoryKey] = useState<CategoryKey>("monthly");
  const [label, setLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async () => {
    setError(null);
    if (!label.trim()) return setError("Label is required.");
    if (!file) {
      fileRef.current?.click();
      return setError("Choose a PDF file first.");
    }
    if (!file.name.toLowerCase().endsWith(".pdf")) return setError("File must be a PDF.");
    setUploading(true);
    try {
      const qs = new URLSearchParams({ category: categoryKey, label: label.trim(), name: file.name });
      const res = await fetch(`/api/admin/market-archive?${qs}`, {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: file,
      });
      const data = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!res.ok || !data?.id) {
        throw new Error(data?.error ?? (res.status === 413 ? "This file is too large (max 100 MB)." : `Upload failed (${res.status}).`));
      }
      await onDone(label.trim());
      setLabel("");
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border-2 border-dashed border-navy/20 bg-white p-5">
      <div>
        <h2 className="text-base font-semibold text-navy">Upload a new PDF to the archive</h2>
        <p className="text-sm text-neutral-600">
          The file goes straight to Firebase Storage (not the server) and is not shown on the website.
        </p>
      </div>
      {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-700">Category *</label>
          <select
            value={categoryKey}
            onChange={(e) => setCategoryKey(e.target.value as CategoryKey)}
            className={`${inputCls} w-full`}
          >
            {CATEGORY_KEYS.map((k) => (
              <option key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-neutral-700">Label *</label>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. August 2025"
            className={`${inputCls} w-full`}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="rounded-md border border-navy/30 bg-white px-4 py-2 text-sm font-medium text-navy hover:bg-gold/10"
        >
          {file ? "Change PDF" : "Choose PDF file…"}
        </button>
        <span className="text-sm text-neutral-600">{file ? `${file.name} (${size(file.size)})` : "No file chosen"}</span>
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => void handleUpload()}
          disabled={uploading}
          className="ml-auto rounded-md bg-navy px-4 py-2 text-sm font-medium text-white hover:bg-navy/90 disabled:opacity-50"
        >
          {uploading ? "Uploading…" : "Upload PDF"}
        </button>
      </div>
    </div>
  );
}
