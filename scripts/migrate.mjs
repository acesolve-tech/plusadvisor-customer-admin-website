// Apply new SQL files from db/migrations/ to this site's own database, in
// name order, each in its own transaction. Already-applied files are skipped
// (tracked in schema_migrations). Then gives the website's database user
// (DATABASE_URL) read/write access to every table.
//
// Run:  node --env-file=.env.production scripts/migrate.mjs
// Needs DATABASE_WRITER_URL (owner of the tables) and DATABASE_URL (the site).

import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations");
const writerUrl = process.env.DATABASE_WRITER_URL;
const appUrl = process.env.DATABASE_URL;
if (!writerUrl || !appUrl) {
  console.error("Missing DATABASE_WRITER_URL or DATABASE_URL.");
  process.exit(1);
}
const appUser = decodeURIComponent(new URL(appUrl).username);

const client = new pg.Client({ connectionString: writerUrl });
try {
  await client.connect();
} catch (err) {
  console.error("Could not connect to PostgreSQL, nothing was changed:", err.message ?? err);
  process.exit(1);
}

let failed = false;
try {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`);
  const done = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  let applied = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(join(dir, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`  applied ${file}`);
      applied++;
    } catch (err) {
      await client.query("ROLLBACK");
      throw new Error(`${file}: ${err.message}`);
    }
  }
  if (!applied) console.log("  database is up to date");

  // The website reads and writes every table (journal views, admin saves, contact form).
  const user = client.escapeIdentifier(appUser);
  await client.query(`GRANT USAGE ON SCHEMA public TO ${user}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${user}`);
  // Auto-numbered ids (activity_log) need the sequence too, or every insert is refused.
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${user}`);
  console.log(`  ${appUser} can read and write all tables and sequences`);
} catch (err) {
  console.error("Migration failed, that file was rolled back:", err.message ?? err);
  failed = true;
} finally {
  await client.end();
}
process.exit(failed ? 1 : 0);
