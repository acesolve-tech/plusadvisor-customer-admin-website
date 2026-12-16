"use server";

import { getPool } from "../../lib/db";
import { PROTECTED_WHITELIST_EMAIL } from "../lib/accounts";
import type { ActionResult } from "../lib/result";
import { act } from "./act";
import { requireSection } from "./session";

export type ActivityRow = {
  id: string;
  at: string;
  actor: string | null;
  role: string | null;
  action: string;
  summary: string;
  details: Record<string, unknown> | null;
  ip: string | null;
};

export type ActivityQuery = {
  /** Only lines older than this id (for "Load more"). */
  before?: string;
  actor?: string;
  /** Action group, e.g. "market" matches market.create, market.delete… */
  group?: string;
  search?: string;
};

const PAGE = 100;

// The owner account is hidden from the admin. Its lines stay in the table
// (nothing is deleted); they're only left out of what the log shows.
const HIDDEN_ACTOR = PROTECTED_WHITELIST_EMAIL;
const HIDE_OWNER_SQL = (p: string) =>
  `(actor IS NULL OR lower(actor) <> ${p}) AND summary NOT ILIKE '%' || ${p} || '%' AND COALESCE(details::text, '') NOT ILIKE '%' || ${p} || '%'`;

export async function listActivityAction(q: ActivityQuery = {}): Promise<ActionResult<{ rows: ActivityRow[]; more: boolean; canWrite: boolean }>> {
  return act("Loading the activity log", async () => {
    await requireSection("activity");
    const args: unknown[] = [HIDDEN_ACTOR];
    const where: string[] = [HIDE_OWNER_SQL("$1")];
    const add = (sql: string, value: unknown) => {
      args.push(value);
      where.push(sql.replace("?", `$${args.length}`));
    };
    if (q.before && /^\d+$/.test(q.before)) add("id < ?", q.before);
    if (q.actor === "(visitor)") where.push("actor IS NULL");
    else if (q.actor) add("actor = ?", String(q.actor));
    if (q.group && /^[a-z-]+$/.test(q.group)) add("action LIKE ?", `${q.group}.%`);
    if (q.search?.trim()) add("(summary ILIKE ? OR action ILIKE $" + (args.length + 1) + ")", `%${q.search.trim()}%`);
    const { rows } = await getPool().query(
      `SELECT id::text, at, actor, role, action, summary, details, ip FROM activity_log
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ${PAGE + 1}`,
      args,
    );
    // Can the site actually add lines? (needs the id sequence, granted by scripts/migrate.mjs)
    const { rows: perm } = await getPool().query(
      "SELECT has_sequence_privilege('activity_log_id_seq', 'USAGE') AND has_table_privilege('activity_log', 'INSERT') AS ok",
    );
    return {
      canWrite: perm[0]?.ok === true,
      rows: rows.slice(0, PAGE).map((r) => ({ ...r, at: (r.at as Date).toISOString() })),
      more: rows.length > PAGE,
    };
  });
}

/** Everyone who appears in the log, for the filter dropdown. */
export async function listActivityActorsAction(): Promise<ActionResult<string[]>> {
  return act("Loading the activity log", async () => {
    await requireSection("activity");
    const { rows } = await getPool().query(
      "SELECT DISTINCT actor FROM activity_log WHERE actor IS NOT NULL AND lower(actor) <> $1 ORDER BY actor",
      [HIDDEN_ACTOR],
    );
    return rows.map((r) => r.actor as string);
  });
}
