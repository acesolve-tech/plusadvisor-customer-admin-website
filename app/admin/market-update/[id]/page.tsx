"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import MarketUpdateForm from "../../components/MarketUpdateForm";
import {
  getMarketEntry,
  updateMarketEntry,
  type MarketUpdateDraft,
  type MarketUpdateEntry,
} from "../../lib/market-updates";
import { revalidateMarketUpdates } from "../../../lib/revalidate";
import { useRouter } from "next/navigation";
import { archiveMarketAction } from "../../server/archive-actions";
import { unwrap } from "../../lib/result";

export default function EditMarketUpdatePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const id = params?.id;
  const [entry, setEntry] = useState<MarketUpdateEntry | null | undefined>(
    undefined,
  );

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    getMarketEntry(id)
      .then((e) => {
        if (!cancelled) setEntry(e);
      })
      .catch(() => {
        if (!cancelled) setEntry(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (entry === undefined) {
    return <div className="text-sm text-neutral-500">Loading…</div>;
  }
  if (entry === null) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Entry not found.
      </div>
    );
  }

  const handleSubmit = async (draft: MarketUpdateDraft) => {
    await updateMarketEntry(entry.id, draft);
    await revalidateMarketUpdates();
  };

  const handleArchive = async () => {
    const ok = window.confirm(
      `Move "${entry.label || "this entry"}" to the archive?\n\nIt disappears from the website and its PDF moves to Firebase Storage. You can move it back from the Archive page.`,
    );
    if (!ok) return;
    setArchiving(true);
    setArchiveError(null);
    try {
      unwrap(await archiveMarketAction(entry.id));
      router.push("/admin/market-update/archive");
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : "Archiving failed.");
      setArchiving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end gap-3">
        {archiveError && <span className="text-sm text-red-700">{archiveError}</span>}
        <button
          type="button"
          onClick={() => void handleArchive()}
          disabled={archiving}
          className="rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
        >
          {archiving ? "Moving…" : "Move to Archive"}
        </button>
      </div>
      <MarketUpdateForm mode="edit" initial={entry} onSubmit={handleSubmit} />
    </div>
  );
}
