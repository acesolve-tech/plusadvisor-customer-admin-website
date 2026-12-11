// Copy the home page's data from Firestore into the PostgreSQL database on the VPS.
// Run with: npm run export:vps
// Needs the Firebase vars plus DATABASE_WRITER_URL (the pa_writer user) in .env.local.
// Safe to run any time: it upserts every row and removes journals deleted in Firestore.

import { initializeApp } from "firebase/app";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  Timestamp,
} from "firebase/firestore";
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

const journalSnap = await getDocs(collection(db, "journals"));
const journals = journalSnap.docs.map((d) => {
  const data = toPlain(d.data());
  return {
    id: d.id,
    slug: data.slug || null,
    status: data.status ?? "draft",
    publishedAt: data.publishedAt ?? null,
    data,
  };
});

await client.connect();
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

  // Remove rows first so a slug moved between journals can't hit the UNIQUE constraint.
  await client.query("DELETE FROM journals WHERE NOT (id = ANY($1::text[]))", [
    journals.map((j) => j.id),
  ]);
  for (const j of journals) {
    await client.query("UPDATE journals SET slug = NULL WHERE slug = $1 AND id <> $2", [
      j.slug,
      j.id,
    ]);
    await client.query(
      `INSERT INTO journals (id, slug, status, published_at, data, updated_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (id) DO UPDATE SET slug = EXCLUDED.slug, status = EXCLUDED.status,
         published_at = EXCLUDED.published_at, data = EXCLUDED.data, updated_at = now()`,
      [j.id, j.slug, j.status, j.publishedAt, j.data],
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
  const published = journals.filter((j) => j.status === "published").length;
  console.log(`  ✓ site_content: ${content.length} locales`);
  console.log(`  ✓ journals: ${journals.length} total, ${published} published`);
  console.log("\nDone. Rebuild or wait for the cache to refresh to see changes on the home page.");
}
process.exit(process.exitCode ?? 0);
