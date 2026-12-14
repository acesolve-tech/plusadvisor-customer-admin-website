// Sets the password of an existing admin account directly.
// Same hashing as the app (app/admin/server/password.ts). It also logs the
// account out everywhere, like a normal password reset does.
//
//   node --env-file=.env.production scripts/admin-set-password.mjs you@example.com "NewPassword123"
//
// Put the password in quotes if it has spaces or special characters.
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";

const scrypt = promisify(scryptCb);
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 64;

const [email, password] = process.argv.slice(2);
if (!email || password === undefined) {
  console.error('Usage: node --env-file=.env.production scripts/admin-set-password.mjs <email> "<new password>"');
  process.exit(1);
}
if (password.length < 8) {
  console.error("Use at least 8 characters.");
  process.exit(1);
}
if (password.length > 200) {
  console.error("That password is too long.");
  process.exit(1);
}
const url = process.env.DATABASE_WRITER_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_WRITER_URL is not set (run with --env-file=.env.production).");
  process.exit(1);
}

const salt = randomBytes(16);
const hash = await scrypt(password, salt, KEYLEN, PARAMS);
const stored = ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64"), hash.toString("base64")].join("$");

const id = email.trim().toLowerCase();
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const { rows } = await client.query("SELECT role FROM admin_users WHERE email = $1", [id]);
  if (!rows.length) {
    console.error(`${id} has no admin account. Existing accounts:`);
    const all = await client.query("SELECT email, role FROM admin_users ORDER BY email");
    for (const r of all.rows) console.error(`  ${r.email} (${r.role})`);
    process.exit(1);
  }
  await client.query("BEGIN");
  await client.query(
    "UPDATE admin_users SET password_hash = $2, must_change_password = false, updated_at = now() WHERE email = $1",
    [id, stored],
  );
  const out = await client.query("DELETE FROM admin_sessions WHERE email = $1", [id]);
  await client.query("COMMIT");
  console.log(`Password changed for ${id} (${rows[0].role}). Logged out of ${out.rowCount} session(s).`);
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  throw err;
} finally {
  await client.end();
}
