// Copy everything from Firebase into this site's PostgreSQL database and
// uploads folder. Firebase is only READ: nothing there is written, changed or
// deleted.
//
//  - Firestore: site-content, journals, market-updates, settings, whitelist,
//    contact-submissions
//  - Storage: every file, downloaded to UPLOADS_DIR (skipped if already there)
//  - Every Firebase Storage address in the data becomes /uploads/<path>
//
// The site's content tables are REPLACED with Firebase's current data (journals,
// market updates, settings, site content, contact submissions). Admin users are
// added or have their role updated; existing passwords are kept.
//
// Run:  $env:SNAPSHOT_EMAIL = "..."; $env:SNAPSHOT_PASSWORD = "..."
//       node --env-file=.env.production scripts/import-from-firebase.mjs
// Needs the Firebase vars, DATABASE_WRITER_URL and UPLOADS_DIR.
//
// SAFETY: once a site is live on PostgreSQL, its database holds the real,
// newer data. So the script refuses to run when the database already has
// journals, market updates or contact submissions. Only add --replace if you
// really mean to throw that data away and go back to Firebase's copy.

import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, getDocs, getFirestore, Timestamp } from "firebase/firestore";
import { getBytes, getMetadata, getStorage, listAll, ref } from "firebase/storage";
import pg from "pg";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
const missing = Object.entries(config).filter(([, v]) => !v).map(([k]) => k);
for (const k of ["SNAPSHOT_EMAIL", "SNAPSHOT_PASSWORD", "DATABASE_WRITER_URL", "UPLOADS_DIR"]) {
  if (!process.env[k]) missing.push(k);
}
if (missing.length) {
  console.error(`Missing env vars: ${missing.join(", ")}`);
  process.exit(1);
}
const UPLOADS_DIR = resolve(process.env.UPLOADS_DIR);

{
  const check = new pg.Client({ connectionString: process.env.DATABASE_WRITER_URL });
  await check.connect();
  const { rows } = await check.query(
    `SELECT (SELECT count(*) FROM journals)::int AS journals,
            (SELECT count(*) FROM market_updates)::int AS market,
            (SELECT count(*) FROM contact_submissions)::int AS contact`,
  );
  await check.end();
  const { journals, market, contact } = rows[0];
  if ((journals || market || contact) && !process.argv.includes("--replace")) {
    console.error(
      `STOPPED: this database already has data (${journals} journals, ${market} market updates, ${contact} contact submissions).\n` +
        "Importing would REPLACE it with Firebase's older copy, so nothing was changed.\n" +
        "Only if you really want that, run again with --replace.",
    );
    process.exit(1);
  }
}

// ---------- read Firebase (read-only) ----------

function toPlain(value) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toPlain);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toPlain(v)]));
  }
  return value;
}

async function listFiles(folderRef, out = []) {
  const res = await listAll(folderRef);
  out.push(...res.items);
  for (const p of res.prefixes) await listFiles(p, out);
  return out;
}

const exists = (p) => stat(p).then((s) => s, () => null);

const app = initializeApp(config);
const auth = getAuth(app);
await signInWithEmailAndPassword(auth, process.env.SNAPSHOT_EMAIL, process.env.SNAPSHOT_PASSWORD);
const fs = getFirestore(app);

const read = async (name) =>
  (await getDocs(collection(fs, name))).docs.map((d) => ({ id: d.id, data: toPlain(d.data()) }));

console.log("Reading Firestore (read-only)...");
const firestore = {};
for (const name of ["site-content", "journals", "market-updates", "settings", "whitelist", "contact-submissions"]) {
  firestore[name] = await read(name);
  console.log(`  ${name.padEnd(20)} ${firestore[name].length}`);
}

console.log(`\nDownloading Storage files to ${UPLOADS_DIR} ...`);
const files = await listFiles(ref(getStorage(app)));
const available = new Set();
let downloaded = 0;
for (const f of files) {
  const target = resolve(UPLOADS_DIR, ...f.fullPath.split("/"));
  if (!target.startsWith(UPLOADS_DIR + sep)) throw new Error(`Unsafe storage path: ${f.fullPath}`);
  const { size } = await getMetadata(f);
  const have = await exists(target);
  if (!have || have.size !== size) {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(`${target}.part`, Buffer.from(await getBytes(f)));
    await rename(`${target}.part`, target);
    downloaded++;
  }
  available.add(f.fullPath);
}
console.log(`  ${files.length} files (${downloaded} downloaded, ${files.length - downloaded} already there)`);
await signOut(auth);

// ---------- rewrite Firebase Storage addresses ----------

const STORAGE_URL = /https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?"'\s)<>\\]+)(?:\?[^"'\s)<>\\]*)?/g;
const notFound = new Set();
let rewritten = 0;

function localUrl(objectPath) {
  return "/uploads/" + objectPath.split("/").map(encodeURIComponent).join("/");
}

function rewrite(data) {
  const json = JSON.stringify(data).replace(STORAGE_URL, (match, encoded) => {
    let path;
    try {
      path = decodeURIComponent(encoded);
    } catch {
      return match;
    }
    if (!available.has(path)) {
      notFound.add(path);
      return match;
    }
    rewritten++;
    return localUrl(path);
  });
  return JSON.parse(json);
}

for (const docs of Object.values(firestore)) {
  for (const d of docs) d.data = rewrite(d.data);
}

// ---------- write PostgreSQL ----------

const client = new pg.Client({ connectionString: process.env.DATABASE_WRITER_URL });
try {
  await client.connect();
} catch (err) {
  console.error("Could not connect to PostgreSQL, the database was not changed:", err.message ?? err);
  process.exit(1);
}

const dupSlugs = [];
try {
  await client.query("BEGIN");

  for (const { id, data } of firestore["site-content"]) {
    await client.query(
      `INSERT INTO site_content (locale, data, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (locale) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [id, data],
    );
  }

  await client.query("DELETE FROM journals");
  const slugs = new Set();
  for (const { id, data } of firestore.journals) {
    let slug = typeof data.slug === "string" && data.slug ? data.slug : null;
    if (slug && slugs.has(slug)) {
      dupSlugs.push(`${slug} (${id})`);
      slug = null;
    }
    if (slug) slugs.add(slug);
    await client.query(
      `INSERT INTO journals (id, slug, status, published_at, data, views, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, now()))`,
      [
        id,
        slug,
        data.status ?? "draft",
        data.publishedAt ?? null,
        data,
        typeof data.views === "number" ? Math.trunc(data.views) : 0,
        data.createdAt ?? null,
        data.updatedAt ?? null,
      ],
    );
  }

  await client.query("DELETE FROM market_updates");
  for (const { id, data } of firestore["market-updates"]) {
    await client.query(
      `INSERT INTO market_updates (id, category_key, sort_order, data, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, now()))`,
      [
        id,
        data.categoryKey ?? "monthly",
        typeof data.order === "number" ? Math.trunc(data.order) : 0,
        data,
        data.createdAt ?? null,
        data.updatedAt ?? null,
      ],
    );
  }

  await client.query("DELETE FROM settings");
  for (const { id, data } of firestore.settings) {
    await client.query("INSERT INTO settings (key, data, updated_at) VALUES ($1, $2, now())", [id, data]);
  }

  await client.query("DELETE FROM contact_submissions");
  for (const { id, data } of firestore["contact-submissions"]) {
    await client.query(
      "INSERT INTO contact_submissions (id, data, created_at) VALUES ($1, $2, COALESCE($3, now()))",
      [id, data, data.submittedAt ?? data.createdAt ?? null],
    );
  }

  // Never removes admins or touches passwords; only adds accounts and syncs roles.
  for (const { id, data } of firestore.whitelist) {
    const email = String(data.email ?? id).trim().toLowerCase();
    const role = typeof data.role === "string" && data.role ? data.role : "super_admin";
    await client.query(
      `INSERT INTO admin_users (email, role, created_at) VALUES ($1, $2, COALESCE($3, now()))
       ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, updated_at = now()`,
      [email, role, data.addedAt ?? null],
    );
  }

  await client.query("COMMIT");
} catch (err) {
  await client.query("ROLLBACK");
  console.error("\nImport failed, the database was not changed:", err.message ?? err);
  await client.end();
  process.exit(1);
}
await client.end();

console.log("\nPostgreSQL updated:");
console.log(`  site_content ${firestore["site-content"].length}, journals ${firestore.journals.length}, market_updates ${firestore["market-updates"].length}`);
console.log(`  settings ${firestore.settings.length}, contact_submissions ${firestore["contact-submissions"].length}, admin_users ${firestore.whitelist.length} (passwords kept)`);
console.log(`  ${rewritten} Firebase file addresses now point to /uploads/`);
if (dupSlugs.length) console.log(`  ! duplicate slugs kept without a slug: ${dupSlugs.join(", ")}`);
if (notFound.size) console.log(`  ! addresses left on Firebase (file not in Storage): ${[...notFound].join(", ")}`);
console.log("\nDone. Firebase was not changed.");
process.exit(0);
