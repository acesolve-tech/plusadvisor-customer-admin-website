import "server-only";
import { Pool } from "pg";

// The site's own PostgreSQL database (DATABASE_URL). Everything the website
// and admin show or save lives here; uploaded files are in UPLOADS_DIR.

let pool: Pool | undefined;

export function getPool(): Pool {
  pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  return pool;
}
