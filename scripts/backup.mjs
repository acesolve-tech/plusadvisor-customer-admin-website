// Weekly backup: this site's PostgreSQL database + uploads folder, zipped and
// stored in Firebase Storage under backups/. Nothing outside backups/ in
// Firebase is ever read, written or deleted.
//
//   node --env-file=.env.production scripts/backup.mjs            make + upload a backup
//   node --env-file=.env.production scripts/backup.mjs --check    sign in + list backups only
//   node --env-file=.env.production scripts/backup.mjs --upload <file.zip>
//                                                                  also keep one extra file in backups/
//   node --env-file=.env.production scripts/backup.mjs --download <name>
//                                                                  save backups/<name> to BACKUP_DIR (for a restore)
//
// Needs DATABASE_WRITER_URL (or DATABASE_URL), UPLOADS_DIR,
// NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET and the service-account key at
// C:\secrets\firebase-backup.json (or FIREBASE_BACKUP_KEY=<path>).
//
// Keeps the newest KEEP weekly backups (backups/plusadvisor-YYYY-MM-DD.zip) and
// deletes older ones of that exact name pattern. Files uploaded with --upload
// have other names and are never deleted. Writes a log to BACKUP_DIR\backup.log.
import { execFileSync } from "node:child_process";
import { createSign, randomUUID } from "node:crypto";
import { appendFileSync, cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Readable } from "node:stream";

const KEEP = 8;
const PREFIX = "backups/";
const WEEKLY = /^backups\/plusadvisor-\d{4}-\d{2}-\d{2}\.zip$/;
const isWindows = process.platform === "win32";
const BACKUP_DIR = resolve(process.env.BACKUP_DIR ?? (isWindows ? "C:\\backups" : "backups-local"));
const KEY_FILE = process.env.FIREBASE_BACKUP_KEY ?? "C:\\secrets\\firebase-backup.json";
const BUCKET = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
const DB_URL = process.env.DATABASE_WRITER_URL ?? process.env.DATABASE_URL;

mkdirSync(BACKUP_DIR, { recursive: true });
const log = (msg) => {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  appendFileSync(join(BACKUP_DIR, "backup.log"), line + "\n");
};
const fail = (msg) => {
  log(`FAILED: ${msg}`);
  process.exit(1);
};

// ---------- Google sign-in with the service account ----------

async function accessToken() {
  if (!existsSync(KEY_FILE)) fail(`key file not found: ${KEY_FILE}`);
  const key = JSON.parse(readFileSync(KEY_FILE, "utf8"));
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/devstorage.full_control", // needed to add the download token
    aud: key.token_uri,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  const res = await fetch(key.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  if (!res.ok) fail(`Google sign-in: ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

// ---------- Firebase Storage (Google Cloud Storage JSON API) ----------

const API = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(BUCKET ?? "")}/o`;

async function listBackups(token) {
  const items = [];
  let pageToken = "";
  do {
    const qs = new URLSearchParams({ prefix: PREFIX, ...(pageToken && { pageToken }) });
    const res = await fetch(`${API}?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) fail(`list backups: ${res.status} ${await res.text()}`);
    const data = await res.json();
    items.push(...(data.items ?? []));
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);
  return items.filter((o) => o.name.startsWith(PREFIX));
}

async function upload(token, file, name) {
  if (!name.startsWith(PREFIX)) fail(`refusing to write outside ${PREFIX}: ${name}`);
  const size = statSync(file).size;
  const qs = new URLSearchParams({ uploadType: "media", name });
  const res = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(BUCKET)}/o?${qs}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/zip", "Content-Length": String(size) },
    body: Readable.toWeb(createReadStream(file)),
    duplex: "half",
  });
  if (!res.ok) fail(`upload ${name}: ${res.status} ${await res.text()}`);
  const saved = await res.json();
  if (Number(saved.size) !== size) fail(`upload ${name}: size mismatch (${saved.size} vs ${size})`);
  await allowConsoleDownload(token, name);
  log(`uploaded ${name} (${(size / 1048576).toFixed(1)} MB) to ${BUCKET}`);
}

// The Firebase console's Download button needs a download token on the file
// (files uploaded through the Firebase app get one automatically).
async function allowConsoleDownload(token, name) {
  const res = await fetch(`${API}/${encodeURIComponent(name)}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ metadata: { firebaseStorageDownloadTokens: randomUUID() } }),
  });
  if (!res.ok) fail(`add download token to ${name}: ${res.status} ${await res.text()}`);
}

async function removeOld(token) {
  const weekly = (await listBackups(token)).filter((o) => WEEKLY.test(o.name)).sort((a, b) => b.name.localeCompare(a.name));
  for (const o of weekly.slice(KEEP)) {
    if (!WEEKLY.test(o.name)) continue; // belt and braces: only our own weekly files
    const res = await fetch(`${API}/${encodeURIComponent(o.name)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok && res.status !== 404) fail(`delete ${o.name}: ${res.status} ${await res.text()}`);
    log(`deleted old backup ${o.name}`);
  }
}

// ---------- local dump + zip ----------

function findPgDump() {
  if (process.env.PG_DUMP) return process.env.PG_DUMP;
  if (isWindows) {
    const base = "C:\\Program Files\\PostgreSQL";
    const versions = existsSync(base) ? readdirSync(base).sort((a, b) => Number(b) - Number(a)) : [];
    for (const v of versions) {
      const exe = join(base, v, "bin", "pg_dump.exe");
      if (existsSync(exe)) return exe;
    }
  }
  return "pg_dump";
}

function zipFolder(folder, zip) {
  rmSync(zip, { force: true });
  if (isWindows) {
    // Built entry by entry so paths use "/" (ZipFile.CreateFromDirectory on
    // Windows PowerShell 5 writes "\", which Macs unpack as odd file names).
    const q = (p) => `'${p.replace(/'/g, "''")}'`;
    const ps = [
      "$ErrorActionPreference = 'Stop'",
      "Add-Type -AssemblyName System.IO.Compression",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem",
      `$src = ${q(folder)}`,
      `$zip = [System.IO.Compression.ZipFile]::Open(${q(zip)}, [System.IO.Compression.ZipArchiveMode]::Create)`,
      "try { Get-ChildItem -LiteralPath $src -Recurse -File | ForEach-Object { $rel = $_.FullName.Substring($src.Length).TrimStart('\\').Replace('\\', '/'); [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) } } finally { $zip.Dispose() }",
    ].join("; ");
    execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], { stdio: "inherit" });
  } else {
    execFileSync("zip", ["-qr", zip, "."], { cwd: folder, stdio: "inherit" });
  }
}

// ---------- main ----------

const args = process.argv.slice(2);
if (!BUCKET) fail("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is not set (run with --env-file=.env.production)");

if (args[0] === "--check") {
  const token = await accessToken();
  const items = await listBackups(token);
  log(`check OK: signed in, ${items.length} file(s) in ${BUCKET}/${PREFIX}`);
  for (const o of items) console.log(`  ${o.name}  ${(Number(o.size) / 1048576).toFixed(1)} MB  ${o.timeCreated}`);
  process.exit(0);
}

if (args[0] === "--download") {
  const name = PREFIX + basename(args[1] ?? "");
  if (name === PREFIX) fail("give the backup file name, e.g. plusadvisor-2026-12-13.zip");
  const res = await fetch(`${API}/${encodeURIComponent(name)}?alt=media`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  if (!res.ok) fail(`download ${name}: ${res.status} ${await res.text()}`);
  const out = join(BACKUP_DIR, basename(name));
  const { writeFile } = await import("node:fs/promises");
  await writeFile(out, Buffer.from(await res.arrayBuffer()));
  log(`downloaded ${name} to ${out}`);
  process.exit(0);
}

if (args[0] === "--upload") {
  const file = args[1] && resolve(args[1]);
  if (!file || !existsSync(file)) fail(`file not found: ${args[1] ?? "(none given)"}`);
  await upload(await accessToken(), file, PREFIX + basename(file));
  process.exit(0);
}

if (!DB_URL) fail("DATABASE_WRITER_URL is not set (run with --env-file=.env.production)");
if (!process.env.UPLOADS_DIR || !existsSync(process.env.UPLOADS_DIR)) fail(`uploads folder not found: ${process.env.UPLOADS_DIR}`);

const stamp = new Date().toISOString().slice(0, 10);
const work = join(BACKUP_DIR, `plusadvisor-${stamp}`);
const zip = join(BACKUP_DIR, `plusadvisor-${stamp}.zip`);
log(`backup started (${stamp})`);
try {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });

  // 1. database: plain SQL, replays cleanly into an empty or existing database
  execFileSync(findPgDump(), ["--dbname", DB_URL, "--no-owner", "--no-privileges", "--clean", "--if-exists", "--file", join(work, "database.sql")], { stdio: "inherit" });
  log(`database dumped (${(statSync(join(work, "database.sql")).size / 1048576).toFixed(1)} MB)`);

  // 2. uploads folder (images, videos, PDFs)
  cpSync(resolve(process.env.UPLOADS_DIR), join(work, "uploads"), { recursive: true, filter: (src) => !src.endsWith(".part") });

  // 3. zip, upload, tidy
  zipFolder(work, zip);
  const token = await accessToken();
  await upload(token, zip, `${PREFIX}plusadvisor-${stamp}.zip`);
  await removeOld(token);
  rmSync(work, { recursive: true, force: true });
  rmSync(zip, { force: true });
  log("backup finished");
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
