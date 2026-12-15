"use server";

// Staging only: copy production's content into this site.
//
// Direction is fixed: production (SYNC_SOURCE_*) → this site. Production's
// database is read with a read-only user, and its uploads folder is only
// read, so a sync can never change production. Production has no SYNC_SOURCE_*
// settings, so the feature is off there; and it also only answers on the
// staging address (old.*), so it never appears on www or admin.
//
// Copied: site content, journals (with view counts), market updates, settings,
// and every uploaded file. Not copied: admin accounts and sessions (you stay
// signed in) and contact submissions (personal data, not needed for testing).
import { copyFile, mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { revalidateTag } from "next/cache";
import { headers } from "next/headers";
import { Client } from "pg";
import { CACHE_TAGS } from "../../lib/cache-tags";
import { getPool } from "../../lib/db";
import type { ActionResult } from "../lib/result";
import { act } from "./act";
import { logActivity } from "./activity";
import { requireSection } from "./session";

const TABLES = ["site_content", "journals", "market_updates", "settings"] as const;
const STATUS_KEY = "_last_sync";

type SyncConfig = { sourceDb: string; sourceUploads: string; targetUploads: string };

async function onStagingHost(): Promise<boolean> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(":")[0].toLowerCase();
  return host.startsWith("old.");
}

async function syncConfig(): Promise<SyncConfig | null> {
  if (!(await onStagingHost())) return null;
  const sourceDb = process.env.SYNC_SOURCE_DATABASE_URL;
  const sourceUploads = process.env.SYNC_SOURCE_UPLOADS_DIR;
  const targetUploads = process.env.UPLOADS_DIR;
  if (!sourceDb || !sourceUploads || !targetUploads) return null;
  const from = resolve(sourceUploads);
  const to = resolve(targetUploads);
  // Never let a mistake point the copy at the same place or inside each other.
  if (from === to || from.startsWith(to + sep) || to.startsWith(from + sep)) return null;
  if (sourceDb === process.env.DATABASE_URL || sourceDb === process.env.DATABASE_WRITER_URL) return null;
  return { sourceDb, sourceUploads: from, targetUploads: to };
}

/** Used by the admin menu: is "Sync from production" available on this site? */
export async function syncAvailable(): Promise<boolean> {
  return (await syncConfig()) !== null;
}

export type SyncStatus = {
  available: boolean;
  last: { at: string; by: string; summary: string } | null;
};

export async function getSyncStatus(): Promise<ActionResult<SyncStatus>> {
  return act("Loading sync status", async () => {
    await requireSection("sync");
    const { rows } = await getPool().query("SELECT data FROM settings WHERE key = $1", [STATUS_KEY]);
    return { available: (await syncConfig()) !== null, last: rows[0]?.data ?? null };
  });
}

// ---------- files ----------

type FileInfo = { size: number; mtimeMs: number };

async function listFiles(root: string, dir = root, out = new Map<string, FileInfo>()) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await listFiles(root, full, out);
    else if (entry.isFile() && !entry.name.endsWith(".part")) {
      const s = await stat(full);
      out.set(relative(root, full), { size: s.size, mtimeMs: s.mtimeMs });
    }
  }
  return out;
}

/** Copies new or changed files; returns the target files production doesn't have. */
async function copyUploads(cfg: SyncConfig) {
  const source = await listFiles(cfg.sourceUploads);
  await mkdir(cfg.targetUploads, { recursive: true });
  const target = await listFiles(cfg.targetUploads);
  let copied = 0;
  for (const [rel, info] of source) {
    const have = target.get(rel);
    if (have && have.size === info.size && Math.abs(have.mtimeMs - info.mtimeMs) < 2000) continue;
    const to = join(cfg.targetUploads, rel);
    await mkdir(join(to, ".."), { recursive: true });
    await copyFile(join(cfg.sourceUploads, rel), `${to}.part`);
    await rename(`${to}.part`, to);
    const when = new Date(info.mtimeMs);
    await utimes(to, when, when);
    copied++;
  }
  const extra = [...target.keys()].filter((rel) => !source.has(rel));
  return { total: source.size, copied, extra };
}

// ---------- database ----------

async function copyTables(sourceUrl: string) {
  const source = new Client({ connectionString: sourceUrl, connectionTimeoutMillis: 5000 });
  await source.connect();
  const counts: Record<string, number> = {};
  const target = await getPool().connect();
  try {
    // Read everything first, then replace in one transaction.
    const data: Record<string, Record<string, unknown>[]> = {};
    for (const t of TABLES) data[t] = (await source.query(`SELECT * FROM ${t}`)).rows;
    await target.query("BEGIN");
    for (const t of TABLES) {
      const { rows: cols } = await target.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
        [t],
      );
      const targetCols = new Set(cols.map((c) => c.column_name as string));
      await target.query(`DELETE FROM ${t}`);
      for (const row of data[t]) {
        const keys = Object.keys(row).filter((k) => targetCols.has(k));
        const values = keys.map((k) => {
          const v = row[k];
          // jsonb comes back parsed; send it back as JSON text.
          return v !== null && typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v;
        });
        await target.query(
          `INSERT INTO ${t} (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
          values,
        );
      }
      counts[t] = data[t].length;
    }
    await target.query("COMMIT");
  } catch (err) {
    await target.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    target.release();
    await source.end();
  }
  return counts;
}

// ---------- action ----------

let running = false;

export async function syncFromProduction(): Promise<ActionResult<string>> {
  return act("Syncing from production", async () => {
    const me = await requireSection("sync");
    const cfg = await syncConfig();
    if (!cfg) throw new Error("Sync is only available on staging.");
    if (running) throw new Error("A sync is already running. Wait for it to finish.");
    running = true;
    const started = Date.now();
    try {
      // 1. files first (only adds or updates), so new content never points at a missing file
      const files = await copyUploads(cfg);
      // 2. database content, all or nothing
      const counts = await copyTables(cfg.sourceDb);
      // 3. now remove files production no longer has
      for (const rel of files.extra) await rm(join(cfg.targetUploads, rel), { force: true });

      const seconds = Math.round((Date.now() - started) / 1000);
      const summary =
        `${counts.journals} journals, ${counts.market_updates} market updates, ` +
        `${counts.site_content} languages of site content, ${counts.settings} settings; ` +
        `${files.total} files (${files.copied} copied, ${files.extra.length} removed) in ${seconds}s`;
      await getPool().query(
        `INSERT INTO settings (key, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [STATUS_KEY, { at: new Date().toISOString(), by: me.email, summary }],
      );
      for (const tag of Object.values(CACHE_TAGS)) revalidateTag(tag, { expire: 0 });
      console.log(`[sync] by ${me.email}: ${summary}`);
      await logActivity(me, "sync.run", `Synced staging from production: ${summary}`);
      return summary;
    } finally {
      running = false;
    }
  });
}
