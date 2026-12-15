import "server-only";
import { getPool } from "../../lib/db";
import { clientIp, type AdminSession } from "./session";

// Records one line in the activity log (Super Admin → Activity Log).
// Never throws: a logging problem must not break the action being logged.

const KEEP_DAYS = 365;

export async function logActivity(
  actor: Pick<AdminSession, "email"> & Partial<Pick<AdminSession, "role">> | null,
  action: string,
  summary: string,
  details?: Record<string, unknown>,
): Promise<void> {
  try {
    let ip: string | null = null;
    try {
      ip = await clientIp();
    } catch {
      // outside a request (scripts): no IP
    }
    const pool = getPool();
    await pool.query(
      "INSERT INTO activity_log (actor, role, action, summary, details, ip) VALUES ($1, $2, $3, $4, $5, $6)",
      [actor?.email ?? null, actor?.role ?? null, action, summary.slice(0, 500), details ?? null, ip],
    );
    // Now and then, drop lines older than a year so the table stays small.
    if (Math.random() < 0.01) {
      await pool.query(`DELETE FROM activity_log WHERE at < now() - interval '${KEEP_DAYS} days'`);
    }
  } catch (err) {
    console.error("[activity] could not record", action, err);
  }
}
