"use server";

// Admin reads and writes for site content, journals, market updates,
// settings and contact submissions, all in this site's PostgreSQL database.
// Every action checks the signed-in admin's role first. Dates travel as ISO
// strings; documents keep the same shape they had in Firestore.
import { randomBytes } from "node:crypto";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "../../lib/cache-tags";
import { getPool } from "../../lib/db";
import type { ActionResult } from "../lib/result";
import { act } from "./act";
import { logActivity } from "./activity";
import { requireSection } from "./session";

type Doc = Record<string, unknown>;
export type Row = { id: string; data: Doc };

const LOCALES = new Set(["en", "id", "zh"]);
const now = () => new Date().toISOString();

/** Expire the public pages' cached data so the next visit shows the change. */
const expireNow = (tag: string) => revalidateTag(tag, { expire: 0 });

/** 20-character id like Firestore's auto ids. */
function newId(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(randomBytes(20), (b) => chars[b % 62]).join("");
}

function plainObject(value: unknown, what: string): Doc {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid ${what}.`);
  return value as Doc;
}

function slugError(err: unknown): never {
  if ((err as { code?: string }).code === "23505") {
    throw new Error("Another article already uses this URL slug. Change the slug and save again.");
  }
  throw err;
}

// ---------- site content ----------

export async function loadContentAction(locale: string): Promise<ActionResult<Doc | null>> {
  return act("Loading content", async () => {
    await requireSection("content");
    if (!LOCALES.has(locale)) throw new Error("Unknown language.");
    const { rows } = await getPool().query("SELECT data FROM site_content WHERE locale = $1", [locale]);
    return rows[0]?.data ?? null;
  });
}

export async function saveContentAction(locale: string, tree: Doc): Promise<ActionResult<null>> {
  return act("Saving content", async () => {
    const me = await requireSection("content");
    if (!LOCALES.has(locale)) throw new Error("Unknown language.");
    await getPool().query(
      `INSERT INTO site_content (locale, data, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (locale) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [locale, plainObject(tree, "content")],
    );
    expireNow(CACHE_TAGS.siteContent);
    await logActivity(me, "content.save", `Saved site content (${locale.toUpperCase()})`, { locale });
    return null;
  });
}

// ---------- journals ----------

const JOURNAL_SELECT = "SELECT id, data || jsonb_build_object('views', views) AS data FROM journals";

export async function listJournalsAction(): Promise<ActionResult<Row[]>> {
  return act("Loading articles", async () => {
    await requireSection("journal", "dashboard");
    const { rows } = await getPool().query(`${JOURNAL_SELECT} ORDER BY updated_at DESC NULLS LAST`);
    return rows;
  });
}

export async function getJournalAction(id: string): Promise<ActionResult<Row | null>> {
  return act("Loading the article", async () => {
    await requireSection("journal");
    const { rows } = await getPool().query(`${JOURNAL_SELECT} WHERE id = $1`, [String(id)]);
    return rows[0] ?? null;
  });
}

function journalColumns(data: Doc) {
  const slug = typeof data.slug === "string" && data.slug.trim() ? data.slug.trim() : null;
  const status = typeof data.status === "string" ? data.status : "draft";
  const publishedAt = typeof data.publishedAt === "string" ? data.publishedAt : null;
  return { slug, status, publishedAt };
}

export async function createJournalAction(draft: Doc): Promise<ActionResult<string>> {
  return act("Creating the article", async () => {
    const me = await requireSection("journal");
    const id = newId();
    const stamp = now();
    const data = { ...plainObject(draft, "article"), views: 0, createdAt: stamp, updatedAt: stamp };
    const c = journalColumns(data);
    await getPool()
      .query(
        `INSERT INTO journals (id, slug, status, published_at, data, views, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $6)`,
        [id, c.slug, c.status, c.publishedAt, data, stamp],
      )
      .catch(slugError);
    expireNow(CACHE_TAGS.journals);
    await logActivity(me, "journal.create", `Created article "${titleOf(data)}" (${c.status})`, { id });
    return id;
  });
}

export async function updateJournalAction(id: string, patch: Doc): Promise<ActionResult<null>> {
  return act("Saving the article", async () => {
    const me = await requireSection("journal");
    const pool = getPool();
    const { rows } = await pool.query("SELECT data FROM journals WHERE id = $1", [String(id)]);
    if (!rows.length) throw new Error("This article no longer exists.");
    const { views: _views, createdAt: _created, ...rest } = plainObject(patch, "article");
    void _views;
    void _created;
    const stamp = now();
    const data = { ...rows[0].data, ...rest, updatedAt: stamp };
    const c = journalColumns(data);
    await pool
      .query(
        `UPDATE journals SET slug = $2, status = $3, published_at = $4, data = $5, updated_at = $6 WHERE id = $1`,
        [String(id), c.slug, c.status, c.publishedAt, data, stamp],
      )
      .catch(slugError);
    expireNow(CACHE_TAGS.journals);
    const before = rows[0].data as Doc;
    const statusChange = before.status !== c.status ? ` (${String(before.status ?? "draft")} → ${c.status})` : "";
    await logActivity(me, "journal.update", `Edited article "${titleOf(data)}"${statusChange}`, { id: String(id) });
    return null;
  });
}

export async function deleteJournalAction(id: string): Promise<ActionResult<null>> {
  return act("Deleting the article", async () => {
    const me = await requireSection("journal");
    const { rows } = await getPool().query("DELETE FROM journals WHERE id = $1 RETURNING data", [String(id)]);
    expireNow(CACHE_TAGS.journals);
    if (rows.length) await logActivity(me, "journal.delete", `Deleted article "${titleOf(rows[0].data)}"`, { id: String(id) });
    return null;
  });
}

// ---------- market updates ----------

const MARKET_SELECT = "SELECT id, data FROM market_updates";

export async function listMarketAction(): Promise<ActionResult<Row[]>> {
  return act("Loading market updates", async () => {
    await requireSection("market-update", "dashboard");
    const { rows } = await getPool().query(`${MARKET_SELECT} ORDER BY sort_order, created_at`);
    return rows;
  });
}

export async function getMarketAction(id: string): Promise<ActionResult<Row | null>> {
  return act("Loading the market update", async () => {
    await requireSection("market-update");
    const { rows } = await getPool().query(`${MARKET_SELECT} WHERE id = $1`, [String(id)]);
    return rows[0] ?? null;
  });
}

const titleOf = (data: Doc) => (typeof data?.title === "string" && data.title.trim() ? data.title.trim() : "(untitled)");
const labelOf = (data: Doc) => (typeof data?.label === "string" && data.label.trim() ? data.label.trim() : "(no label)");
const orderOf = (data: Doc) => (typeof data.order === "number" ? Math.trunc(data.order) : 0);
const categoryOf = (data: Doc) => (typeof data.categoryKey === "string" ? data.categoryKey : "monthly");

export async function createMarketAction(draft: Doc): Promise<ActionResult<string>> {
  return act("Creating the market update", async () => {
    const me = await requireSection("market-update");
    const id = newId();
    const stamp = now();
    const data = { ...plainObject(draft, "market update"), createdAt: stamp, updatedAt: stamp };
    await getPool().query(
      `INSERT INTO market_updates (id, category_key, sort_order, data, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $5)`,
      [id, categoryOf(data), orderOf(data), data, stamp],
    );
    expireNow(CACHE_TAGS.marketUpdates);
    await logActivity(me, "market.create", `Added market update "${labelOf(data)}" (${categoryOf(data)})`, { id });
    return id;
  });
}

export async function updateMarketAction(id: string, patch: Doc): Promise<ActionResult<null>> {
  return act("Saving the market update", async () => {
    const me = await requireSection("market-update");
    const pool = getPool();
    const { rows } = await pool.query("SELECT data FROM market_updates WHERE id = $1", [String(id)]);
    if (!rows.length) throw new Error("This market update no longer exists.");
    const { createdAt: _created, ...rest } = plainObject(patch, "market update");
    void _created;
    const stamp = now();
    const data = { ...rows[0].data, ...rest, updatedAt: stamp };
    await pool.query(
      "UPDATE market_updates SET category_key = $2, sort_order = $3, data = $4, updated_at = $5 WHERE id = $1",
      [String(id), categoryOf(data), orderOf(data), data, stamp],
    );
    expireNow(CACHE_TAGS.marketUpdates);
    await logActivity(me, "market.update", `Edited market update "${labelOf(data)}" (${categoryOf(data)})`, { id: String(id) });
    return null;
  });
}

export async function deleteMarketAction(id: string): Promise<ActionResult<null>> {
  return act("Deleting the market update", async () => {
    const me = await requireSection("market-update");
    const { rows } = await getPool().query("DELETE FROM market_updates WHERE id = $1 RETURNING data", [String(id)]);
    expireNow(CACHE_TAGS.marketUpdates);
    if (rows.length) {
      await logActivity(me, "market.delete", `Deleted market update "${labelOf(rows[0].data)}" (${categoryOf(rows[0].data)})`, { id: String(id) });
    }
    return null;
  });
}

export async function reorderMarketAction(updates: { id: string; order: number }[]): Promise<ActionResult<null>> {
  return act("Saving the new order", async () => {
    const me = await requireSection("market-update");
    if (!Array.isArray(updates)) throw new Error("Invalid order.");
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const stamp = now();
      for (const u of updates) {
        const order = Math.trunc(Number(u.order));
        await client.query(
          `UPDATE market_updates SET sort_order = $2, updated_at = $3,
             data = data || jsonb_build_object('order', $2::int, 'updatedAt', $3::text) WHERE id = $1`,
          [String(u.id), order, stamp],
        );
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    expireNow(CACHE_TAGS.marketUpdates);
    await logActivity(me, "market.reorder", `Reordered ${updates.length} market update(s)`);
    return null;
  });
}

// ---------- settings (market report year, contact email) ----------

const SETTINGS_SECTION = { market: "market-update", contact: "contact" } as const;
type SettingsKey = keyof typeof SETTINGS_SECTION;

export async function getSettingsAction(key: SettingsKey): Promise<ActionResult<Doc | null>> {
  return act("Loading settings", async () => {
    if (!(key in SETTINGS_SECTION)) throw new Error("Unknown setting.");
    await requireSection(SETTINGS_SECTION[key]);
    const { rows } = await getPool().query("SELECT data FROM settings WHERE key = $1", [key]);
    return rows[0]?.data ?? null;
  });
}

export async function saveSettingsAction(key: SettingsKey, patch: Doc): Promise<ActionResult<null>> {
  return act("Saving settings", async () => {
    if (!(key in SETTINGS_SECTION)) throw new Error("Unknown setting.");
    const me = await requireSection(SETTINGS_SECTION[key]);
    const data = { ...plainObject(patch, "settings"), updatedAt: now() };
    await getPool().query(
      `INSERT INTO settings (key, data, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET data = settings.data || EXCLUDED.data, updated_at = now()`,
      [key, data],
    );
    if (key === "market") expireNow(CACHE_TAGS.marketUpdates);
    const { updatedAt: _u, ...changed } = data;
    void _u;
    await logActivity(me, `${SETTINGS_SECTION[key] === "contact" ? "contact" : "market"}.settings`,
      `Changed ${key} settings: ${Object.entries(changed).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(", ")}`, changed);
    return null;
  });
}

// ---------- contact submissions ----------

export async function listContactAction(): Promise<ActionResult<Row[]>> {
  return act("Loading contact submissions", async () => {
    await requireSection("contact");
    const { rows } = await getPool().query(
      `SELECT id, data || jsonb_build_object('submittedAt', COALESCE(data->'submittedAt', to_jsonb(created_at))) AS data
       FROM contact_submissions ORDER BY created_at DESC`,
    );
    return rows;
  });
}

export async function deleteContactAction(id: string): Promise<ActionResult<null>> {
  return act("Deleting the submission", async () => {
    const me = await requireSection("contact");
    const { rows } = await getPool().query("DELETE FROM contact_submissions WHERE id = $1 RETURNING data", [String(id)]);
    if (rows.length) {
      await logActivity(me, "contact.delete", `Deleted contact submission from ${String(rows[0].data?.name ?? "unknown")}`, { id: String(id) });
    }
    return null;
  });
}
