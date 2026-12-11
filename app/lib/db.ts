import "server-only";
import { Pool } from "pg";

// DATA_SOURCE=postgres makes the website read (and the view counter write)
// this site's own PostgreSQL database instead of Firebase. Unset = Firebase,
// exactly as before. Staging switches first; production at cutover.
export const postgresEnabled = (): boolean =>
  process.env.DATA_SOURCE === "postgres" && !!process.env.DATABASE_URL;

let pool: Pool | undefined;

export function getPool(): Pool {
  pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  return pool;
}
