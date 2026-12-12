"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "../components/ToastProvider";
import { getSyncStatus, syncFromProduction, type SyncStatus } from "../server/sync-actions";
import { unwrap } from "../lib/result";

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SyncPage() {
  const toast = useToast();
  const router = useRouter();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = unwrap(await getSyncStatus());
      // Not staging: this page doesn't exist here.
      if (!next.available) {
        router.replace("/admin");
        return;
      }
      setStatus(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on open
    void load();
  }, [load]);

  const handleSync = async () => {
    const ok = window.confirm(
      "Replace this staging site's journals, market updates, site content, settings and uploaded files with a copy of production?\n\nStaging's own test changes will be lost. Production is only read and won't change.",
    );
    if (!ok) return;
    setRunning(true);
    setError(null);
    try {
      const summary = unwrap(await syncFromProduction());
      toast.success(`Synced: ${summary}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Sync from Production</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Makes this staging site a fresh copy of the live site, so you can test changes on real content.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {status?.available && (
        <div className="space-y-4 rounded-lg border border-neutral-200 bg-white p-5 text-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h2 className="mb-1 font-semibold">Copied from production</h2>
              <ul className="list-disc space-y-0.5 pl-5 text-neutral-600">
                <li>Journals (with view counts)</li>
                <li>Market updates and the report year</li>
                <li>Site content (all languages)</li>
                <li>Uploaded images, videos and PDFs</li>
              </ul>
            </div>
            <div>
              <h2 className="mb-1 font-semibold">Kept as they are</h2>
              <ul className="list-disc space-y-0.5 pl-5 text-neutral-600">
                <li>Staging admin accounts (you stay signed in)</li>
                <li>Staging contact submissions</li>
                <li>Production: only read, never changed</li>
              </ul>
            </div>
          </div>
          <p className="text-neutral-500">
            Last sync:{" "}
            {status.last ? (
              <>
                {when(status.last.at)} by {status.last.by}. {status.last.summary}
              </>
            ) : (
              "never"
            )}
          </p>
          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={running}
            className="rounded-md bg-navy px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-navy/90 disabled:opacity-50"
          >
            {running ? "Syncing… (this can take a minute)" : "Sync staging from production"}
          </button>
        </div>
      )}
    </div>
  );
}
