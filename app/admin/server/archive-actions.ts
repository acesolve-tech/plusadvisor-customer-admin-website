"use server";

// Market archive: moves old market update PDFs off the VPS into Firebase
// Storage (see firebase-archive.ts), and back again on restore. The archive
// is admin-only; archived entries are no longer shown on the public site.
import { createReadStream } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "../../lib/cache-tags";
import { getPool } from "../../lib/db";
import { INSIGHT_CATEGORY_KEYS, PERIOD_CATEGORY_KEYS } from "../../lib/market-updates-server";
import { resolveUpload, uploadSegments } from "../../lib/uploads";
import type { ActionResult } from "../lib/result";
import { act } from "./act";
import { logActivity } from "./activity";
import {
  archiveObjectName,
  archiveSetupProblems,
  assertArchivePath,
  deleteArchiveObject,
  getArchiveObject,
  putArchiveObject,
} from "./firebase-archive";
import { requireSection } from "./session";

export type ArchiveRow = {
  id: string;
  categoryKey: string;
  label: string;
  fileName: string | null;
  sizeBytes: number | null;
  isLink: boolean;
  externalUrl: string | null;
  archivedBy: string | null;
  archivedAt: string;
};

const MARKET_PDF_FOLDER = "market-updates/pdfs";
const CATEGORIES = [...PERIOD_CATEGORY_KEYS, ...INSIGHT_CATEGORY_KEYS] as const;

function toRow(r: Record<string, unknown>): ArchiveRow {
  return {
    id: r.id as string,
    categoryKey: r.category_key as string,
    label: (r.label as string) ?? "",
    fileName: (r.file_name as string) ?? null,
    sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes),
    isLink: !r.storage_path,
    externalUrl: (r.external_url as string) ?? null,
    archivedBy: (r.archived_by as string) ?? null,
    archivedAt: (r.archived_at as Date).toISOString(),
  };
}

/** Empty list = the archive is ready; otherwise what is missing. */
export async function archiveSetupAction(): Promise<ActionResult<string[]>> {
  return act("Checking the archive", async () => {
    await requireSection("market-update");
    return archiveSetupProblems();
  });
}

export async function listArchiveAction(): Promise<ActionResult<ArchiveRow[]>> {
  return act("Loading the archive", async () => {
    await requireSection("market-update");
    const { rows } = await getPool().query("SELECT * FROM market_archive ORDER BY archived_at DESC");
    return rows.map(toRow);
  });
}

/** Moves a live market update into the archive (its PDF goes to Firebase). */
export async function archiveMarketAction(id: string): Promise<ActionResult<null>> {
  return act("Archiving the market update", async () => {
    const me = await requireSection("market-update");
    const problems = archiveSetupProblems();
    if (problems.length) throw new Error(`The market archive isn't set up on this server: ${problems.join(" ")}`);
    const pool = getPool();
    const { rows } = await pool.query("SELECT id, category_key, data FROM market_updates WHERE id = $1", [String(id)]);
    const entry = rows[0];
    if (!entry) throw new Error("This market update no longer exists.");
    const data = entry.data as Record<string, unknown>;
    const pdfPath = typeof data.pdfPath === "string" ? data.pdfPath : "";
    const pdfUrl = typeof data.pdfUrl === "string" ? data.pdfUrl : "";
    const label = typeof data.label === "string" ? data.label : "";

    // 1. copy the PDF to Firebase (if it is a file on this server)
    let storagePath: string | null = null;
    let sizeBytes: number | null = null;
    let fileName: string | null = null;
    // Older entries may only have the /uploads/… address, not the path.
    const segments = pdfPath ? pdfPath.split("/") : uploadSegments(pdfUrl);
    const localFile = segments ? resolveUpload(segments) : null;
    if (localFile && segments) {
      const info = await stat(localFile).catch(() => null);
      if (!info?.isFile()) throw new Error("The PDF file for this entry is missing on the server, so it can't be archived.");
      fileName = segments[segments.length - 1] || "file.pdf";
      storagePath = archiveObjectName(fileName);
      const stream = Readable.toWeb(createReadStream(localFile)) as ReadableStream<Uint8Array>;
      sizeBytes = await putArchiveObject(storagePath, stream, info.size);
      if (sizeBytes !== info.size) {
        await deleteArchiveObject(storagePath).catch(() => {});
        throw new Error("The upload to Firebase was incomplete. Nothing was changed; please try again.");
      }
    } else if (!pdfUrl) {
      throw new Error("This entry has no PDF to archive.");
    }

    // 2. move the row: archive in, live out (all or nothing)
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO market_archive (id, category_key, label, storage_path, external_url, file_name, size_bytes, data, archived_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [entry.id, entry.category_key, label, storagePath, storagePath ? null : pdfUrl, fileName, sizeBytes, data, me.email],
      );
      await client.query("DELETE FROM market_updates WHERE id = $1", [entry.id]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (storagePath) await deleteArchiveObject(storagePath).catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    // 3. free the space on the VPS
    if (localFile) await rm(localFile, { force: true }).catch(() => {});
    revalidateTag(CACHE_TAGS.marketUpdates, { expire: 0 });
    await logActivity(me, "archive.add", `Archived market update "${label || entry.id}" (${entry.category_key})`, {
      id: entry.id,
      storagePath,
      sizeBytes,
    });
    return null;
  });
}

/** Puts an archived entry back on the live Market Update list. */
export async function restoreArchiveAction(id: string): Promise<ActionResult<null>> {
  return act("Restoring from the archive", async () => {
    const me = await requireSection("market-update");
    const pool = getPool();
    const { rows } = await pool.query("SELECT * FROM market_archive WHERE id = $1", [String(id)]);
    const row = rows[0];
    if (!row) throw new Error("This archive entry no longer exists.");

    // 1. bring the PDF back to this server
    let pdfUrl = (row.external_url as string) ?? "";
    let pdfPath = "";
    let localFile: string | null = null;
    if (row.storage_path) {
      const res = await getArchiveObject(row.storage_path);
      const fileName = `${Date.now()}-${(row.file_name as string) || "file.pdf"}`;
      const segments = [...MARKET_PDF_FOLDER.split("/"), fileName];
      localFile = resolveUpload(segments);
      if (!localFile) throw new Error("Uploads aren't set up on this server (UPLOADS_DIR).");
      await mkdir(dirname(localFile), { recursive: true });
      await writeFile(`${localFile}.part`, Buffer.from(await res.arrayBuffer()));
      await rename(`${localFile}.part`, localFile);
      pdfUrl = "/uploads/" + segments.map(encodeURIComponent).join("/");
      pdfPath = segments.join("/");
    }

    // 2. live row in, archive row out
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows: max } = await client.query(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM market_updates WHERE category_key = $1",
        [row.category_key],
      );
      const order = Number(max[0].next);
      const stamp = new Date().toISOString();
      const data = {
        ...(row.data as Record<string, unknown>),
        categoryKey: row.category_key,
        label: row.label,
        pdfUrl,
        pdfPath,
        order,
        createdAt: (row.data as Record<string, unknown>).createdAt ?? stamp,
        updatedAt: stamp,
      };
      const { rows: taken } = await client.query("SELECT 1 FROM market_updates WHERE id = $1", [row.id]);
      const newId = taken.length ? `${row.id}-r${Date.now()}` : row.id;
      await client.query(
        `INSERT INTO market_updates (id, category_key, sort_order, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [newId, row.category_key, order, data, data.createdAt, stamp],
      );
      await client.query("DELETE FROM market_archive WHERE id = $1", [row.id]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (localFile) await rm(localFile, { force: true }).catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    // 3. the Firebase copy is no longer needed
    if (row.storage_path) await deleteArchiveObject(row.storage_path).catch(() => {});
    revalidateTag(CACHE_TAGS.marketUpdates, { expire: 0 });
    await logActivity(me, "archive.restore", `Restored "${row.label || row.id}" (${row.category_key}) from the archive to the live site`, {
      id: row.id,
    });
    return null;
  });
}

/** Deletes an archive entry and its file in Firebase for good. */
export async function deleteArchiveAction(id: string): Promise<ActionResult<null>> {
  return act("Deleting from the archive", async () => {
    const me = await requireSection("market-update");
    const pool = getPool();
    const { rows } = await pool.query("SELECT * FROM market_archive WHERE id = $1", [String(id)]);
    const row = rows[0];
    if (!row) return null;
    if (row.storage_path) {
      assertArchivePath(row.storage_path);
      await deleteArchiveObject(row.storage_path);
    }
    await pool.query("DELETE FROM market_archive WHERE id = $1", [row.id]);
    await logActivity(me, "archive.delete", `Deleted "${row.label || row.id}" (${row.category_key}) from the archive`, {
      id: row.id,
      storagePath: row.storage_path,
    });
    return null;
  });
}

/** Renames an archive entry or moves it to another category. */
export async function updateArchiveAction(id: string, patch: { label?: string; categoryKey?: string }): Promise<ActionResult<null>> {
  return act("Saving the archive entry", async () => {
    const me = await requireSection("market-update");
    const label = typeof patch.label === "string" ? patch.label.trim() : undefined;
    const category = typeof patch.categoryKey === "string" ? patch.categoryKey : undefined;
    if (category && !(CATEGORIES as readonly string[]).includes(category)) throw new Error("Unknown category.");
    if (label === "") throw new Error("Label is required.");
    const { rowCount } = await getPool().query(
      `UPDATE market_archive SET label = COALESCE($2, label), category_key = COALESCE($3, category_key),
         data = data || jsonb_strip_nulls(jsonb_build_object('label', $2::text, 'categoryKey', $3::text))
       WHERE id = $1`,
      [String(id), label ?? null, category ?? null],
    );
    if (!rowCount) throw new Error("This archive entry no longer exists.");
    await logActivity(me, "archive.edit", `Edited archive entry "${label ?? id}"`, { id, ...patch });
    return null;
  });
}
