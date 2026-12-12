// Read-only snapshot of everything in Firebase: all Firestore collections and
// all Storage files, saved to a dated folder and zipped. Nothing in Firebase is
// written, changed or deleted.
//
// Run (VPS):  $env:SNAPSHOT_EMAIL="..."; $env:SNAPSHOT_PASSWORD="..."
//             node --env-file=.env.production scripts/firebase-snapshot.mjs
// Count only: add --list-only (no downloads, prints counts and sizes).
//
// The admin login is needed because admin users (whitelist) and contact
// submissions are readable only by admins. It is read from env vars and never
// stored.

import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, getDocs, getFirestore, Timestamp } from "firebase/firestore";
import { getBytes, getMetadata, getStorage, listAll, ref } from "firebase/storage";

const LIST_ONLY = process.argv.includes("--list-only");
const COLLECTIONS = [
  "site-content",
  "journals",
  "market-updates",
  "settings",
  "whitelist",
  "contact-submissions",
];

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
const missing = Object.entries(config).filter(([, v]) => !v).map(([k]) => k);
for (const k of ["SNAPSHOT_EMAIL", "SNAPSHOT_PASSWORD"]) if (!process.env[k]) missing.push(k);
if (missing.length) {
  console.error(`Missing env vars: ${missing.join(", ")}`);
  process.exit(1);
}

// Timestamps keep their type so the snapshot can be restored exactly.
function toPlain(value) {
  if (value instanceof Timestamp) return { __timestamp: value.toDate().toISOString() };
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

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const app = initializeApp(config);
const auth = getAuth(app);
await signInWithEmailAndPassword(auth, process.env.SNAPSHOT_EMAIL, process.env.SNAPSHOT_PASSWORD);
console.log(`Signed in (read-only use). Mode: ${LIST_ONLY ? "count only" : "full snapshot"}\n`);

const stamp = new Date().toISOString().slice(0, 10);
const outDir = resolve(`firebase-snapshot-${stamp}`);
const db = getFirestore(app);

console.log("Firestore");
for (const name of COLLECTIONS) {
  const snap = await getDocs(collection(db, name));
  const docs = snap.docs.map((d) => ({ id: d.id, data: toPlain(d.data()) }));
  const bytes = Buffer.byteLength(JSON.stringify(docs));
  console.log(`  ${name.padEnd(20)} ${String(docs.length).padStart(5)} docs  ${mb(bytes)}`);
  if (!LIST_ONLY) {
    await mkdir(join(outDir, "firestore"), { recursive: true });
    await writeFile(join(outDir, "firestore", `${name}.json`), JSON.stringify(docs, null, 2));
  }
}

console.log("\nStorage");
const files = await listFiles(ref(getStorage(app)));
const byFolder = {};
let total = 0;
for (const f of files) {
  const { size } = await getMetadata(f);
  total += size;
  const top = f.fullPath.split("/")[0];
  byFolder[top] = byFolder[top] ?? { n: 0, size: 0 };
  byFolder[top].n++;
  byFolder[top].size += size;
  if (!LIST_ONLY) {
    const target = join(outDir, "storage", f.fullPath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(await getBytes(f)));
  }
}
for (const [folder, v] of Object.entries(byFolder)) {
  console.log(`  ${folder.padEnd(20)} ${String(v.n).padStart(5)} files ${mb(v.size)}`);
}
console.log(`  ${"total".padEnd(20)} ${String(files.length).padStart(5)} files ${mb(total)}`);

await signOut(auth);

if (!LIST_ONLY) {
  const zip = `${outDir}.zip`;
  execFileSync("tar", ["-a", "-c", "-f", zip, "-C", dirname(outDir), `firebase-snapshot-${stamp}`]);
  console.log(`\nSaved ${zip}\nCopy it off the VPS (laptop or Google Drive), then delete the folder and zip from the VPS.`);
}
process.exit(0);
