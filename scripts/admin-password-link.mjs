// Prints a one-time "set your password" link for an admin account.
// Use it for the first login after the move off Firebase, or when email
// isn't working. Changes nothing except adding the one-time link.
//
//   node --env-file=.env.production scripts/admin-password-link.mjs you@example.com https://admin.plusadvisor.co.id
//
// The link is valid for 24 hours and works once.
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const [email, base] = process.argv.slice(2);
if (!email || !base) {
  console.error("Usage: node --env-file=.env.production scripts/admin-password-link.mjs <email> <site address>");
  process.exit(1);
}
const url = process.env.DATABASE_WRITER_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_WRITER_URL is not set (run with --env-file=.env.production).");
  process.exit(1);
}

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
  const token = randomBytes(32).toString("base64url");
  await client.query(
    "INSERT INTO admin_password_resets (token_hash, email, expires_at) VALUES ($1, $2, now() + interval '24 hours')",
    [createHash("sha256").update(token).digest("hex"), id],
  );
  console.log(`\nOne-time link for ${id} (${rows[0].role}), valid 24 hours:\n`);
  console.log(`${base.replace(/\/$/, "")}/admin/reset?token=${token}\n`);
} finally {
  await client.end();
}
