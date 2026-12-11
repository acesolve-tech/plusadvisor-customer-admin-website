// Copy the site content (site-content/{en,id,zh}) from Firestore into the
// PostgreSQL database on the VPS, for the About/Stories trial.
// Images and videos used on About and Stories that live in Firebase Storage
// are downloaded into public/media/ and their addresses rewritten to /media/...,
// so those pages load everything from the VPS. Rebuild afterwards.
//
// On the VPS: node --env-file=.env.production scripts/export-to-vps.mjs
// Locally:    npm run export:vps   (reads .env.local)
// Needs the Firebase vars plus DATABASE_WRITER_URL (the pa_writer user).
// Safe to run any time: it overwrites the three rows with the current Firestore
// data and only downloads files it doesn't already have.

import { createHash } from "node:crypto";
import { copyFile, link, mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp } from "firebase/app";
import { doc, getDoc, getFirestore, Timestamp } from "firebase/firestore";
import pg from "pg";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const missing = Object.entries(config)
  .filter(([, v]) => !v)
  .map(([k]) => k);
if (!process.env.DATABASE_WRITER_URL) missing.push("DATABASE_WRITER_URL");
if (missing.length) {
  console.error(`Missing env vars: ${missing.join(", ")}. Add them to .env.local.`);
  process.exit(1);
}

const LOCALES = ["en", "id", "zh"];

// Sections rendered on the About and Stories pages (WhistleBlower is on both).
const MIRRORED_SECTIONS = ["about", "stories", "whistleBlower"];
const MEDIA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "public", "media");
const isFirebaseStorage = (v) =>
  typeof v === "string" && v.startsWith("https://firebasestorage.googleapis.com/");
const exists = (path) => stat(path).then(() => true, () => false);

// One file per storage object: same object (even with a new token) → same name.
function localNameFor(url) {
  const objectPath = decodeURIComponent(new URL(url).pathname.split("/o/")[1] ?? url);
  const base = objectPath.split("/").pop() ?? "file";
  const ext = extname(base).toLowerCase() || ".bin";
  const stem = base.slice(0, base.length - extname(base).length).replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 40);
  const hash = createHash("sha1").update(objectPath).digest("hex").slice(0, 8);
  return `${stem || "file"}-${hash}${ext}`;
}

// Downloads url into public/media unless it's already there; returns /media/<name>.
async function mirror(url) {
  const name = localNameFor(url);
  const target = resolve(MEDIA_DIR, name);
  if (!(await exists(target))) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download failed (${res.status}) for ${url}`);
    const tmp = `${target}.part`;
    await writeFile(tmp, Buffer.from(await res.arrayBuffer()));
    await rename(tmp, target);
    console.log(`  ↓ ${name}  (${((await stat(target)).size / 1048576).toFixed(1)} MB)`);
  }
  // The hero video player asks phones for <name>-720.mp4 next to a local .mp4.
  // Point it at the same file until a real 720p version is made.
  if (extname(name) === ".mp4") {
    const mobile = target.replace(/\.mp4$/, "-720.mp4");
    if (!(await exists(mobile))) await link(target, mobile).catch(() => copyFile(target, mobile));
  }
  return `/media/${name}`;
}

// Replaces every Firebase Storage address inside value with its /media/ copy.
async function mirrorAll(value) {
  if (isFirebaseStorage(value)) return mirror(value);
  if (Array.isArray(value)) return Promise.all(value.map(mirrorAll));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = await mirrorAll(v);
    return out;
  }
  return value;
}

// Firestore Timestamps become ISO strings so the data fits in jsonb.
function toPlain(value) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toPlain);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toPlain(v)]));
  }
  return value;
}

const db = getFirestore(initializeApp(config));
const client = new pg.Client({ connectionString: process.env.DATABASE_WRITER_URL });

// Read everything from Firestore first, so a Firestore error changes nothing in Postgres.
const content = [];
for (const locale of LOCALES) {
  const snap = await getDoc(doc(db, "site-content", locale));
  if (snap.exists()) content.push({ locale, data: toPlain(snap.data()) });
  else console.warn(`  ! site-content/${locale} not found in Firestore, skipped`);
}

// Download media before touching Postgres, so a failed download changes nothing.
await mkdir(MEDIA_DIR, { recursive: true });
for (const row of content) {
  for (const section of MIRRORED_SECTIONS) {
    if (row.data[section]) row.data[section] = await mirrorAll(row.data[section]);
  }
}

try {
  await client.connect();
} catch (err) {
  console.error("Could not connect to PostgreSQL, nothing was changed:", err.message ?? err);
  process.exit(1);
}
try {
  await client.query("BEGIN");

  for (const { locale, data } of content) {
    await client.query(
      `INSERT INTO site_content (locale, data, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (locale) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [locale, data],
    );
  }

  await client.query("COMMIT");
} catch (err) {
  await client.query("ROLLBACK");
  console.error("Export failed, nothing was changed:", err.message ?? err);
  process.exitCode = 1;
} finally {
  await client.end();
}

if (!process.exitCode) {
  console.log(`  ✓ site_content: ${content.map((c) => c.locale).join(", ")}`);
  console.log(`  ✓ About/Stories media served from ${MEDIA_DIR}`);
  console.log("\nDone. Rebuild (npm run build) to see changes on the About and Stories pages.");
}
process.exit(process.exitCode ?? 0);
