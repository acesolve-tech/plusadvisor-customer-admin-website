import "server-only";
import { createSign, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

// Firebase Storage for the market archive, through the Google Cloud Storage
// JSON API with the same service-account key the weekly backup uses.
//
// Every read, write and delete is limited to MARKET_ARCHIVE_PREFIX (e.g.
// "market-archive/" on production, "market-archive-staging/" on staging).
// Nothing else in Firebase is ever touched. Without the prefix setting the
// archive is switched off, so staging can never write into production's folder
// by accident.
//
// Settings: MARKET_ARCHIVE_PREFIX, NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET and
// FIREBASE_BACKUP_KEY (default C:\secrets\firebase-backup.json).

const PREFIX_RE = /^[a-z0-9][a-z0-9_-]*\/$/;

const keyFilePath = () =>
  process.env.FIREBASE_BACKUP_KEY ?? (process.platform === "win32" ? "C:\\secrets\\firebase-backup.json" : "");

/** What is missing for the archive to work on this server (empty = ready). */
export function archiveSetupProblems(): string[] {
  const problems: string[] = [];
  const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  const prefix = process.env.MARKET_ARCHIVE_PREFIX;
  if (!bucket) problems.push("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET is not set in this site's env file.");
  if (!prefix) problems.push("MARKET_ARCHIVE_PREFIX is not set in this site's env file (e.g. market-archive/).");
  else if (!PREFIX_RE.test(prefix) || prefix === "backups/") {
    problems.push(`MARKET_ARCHIVE_PREFIX "${prefix}" is not valid: use lowercase letters, numbers, - or _, ending with "/" (e.g. market-archive/).`);
  }
  const keyFile = keyFilePath();
  if (!keyFile) problems.push("FIREBASE_BACKUP_KEY (path to the Firebase service-account key) is not set.");
  else if (!existsSync(keyFile)) problems.push(`The Firebase key file was not found at ${keyFile}.`);
  return problems;
}

function config(): { bucket: string; prefix: string; keyFile: string } | null {
  if (archiveSetupProblems().length) return null;
  return {
    bucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET!,
    prefix: process.env.MARKET_ARCHIVE_PREFIX!,
    keyFile: keyFilePath(),
  };
}

export function archiveConfigured(): boolean {
  return config() !== null;
}

function requireConfig() {
  const cfg = config();
  if (!cfg) {
    throw new Error(`The market archive isn't set up on this server: ${archiveSetupProblems().join(" ")}`);
  }
  return cfg;
}

/** Throws unless the object name is inside this site's archive folder. */
export function assertArchivePath(name: string): void {
  const { prefix } = requireConfig();
  if (!name.startsWith(prefix) || name.includes("..") || name.length <= prefix.length) {
    throw new Error("This file is outside the archive folder and can't be changed here.");
  }
}

/** New object name for an archived PDF. */
export function archiveObjectName(fileName: string): string {
  const { prefix } = requireConfig();
  const clean =
    fileName
      .toLowerCase()
      .replace(/[^a-z0-9.\-_]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[.-]+/, "")
      .slice(-120) || "file.pdf";
  return `${prefix}${Date.now()}-${randomUUID().slice(0, 8)}-${clean}`;
}

// ---------- sign-in (token cached for ~50 minutes) ----------

let cached: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const { keyFile } = requireConfig();
  let key: { client_email: string; private_key: string; token_uri: string };
  try {
    key = JSON.parse(await readFile(keyFile, "utf8"));
  } catch {
    throw new Error("The Firebase key file for the market archive can't be read on this server.");
  }
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/devstorage.read_write",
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
  if (!res.ok) {
    console.error("[archive] Google sign-in failed", res.status, await res.text());
    throw new Error("Couldn't sign in to Firebase Storage.");
  }
  const token = (await res.json()).access_token as string;
  cached = { token, until: Date.now() + 50 * 60_000 };
  return token;
}

const objectUrl = (bucket: string, name: string) =>
  `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}`;

/** Uploads a PDF to the archive folder; returns its saved size in bytes. */
export async function putArchiveObject(
  name: string,
  body: ReadableStream<Uint8Array> | Uint8Array,
  size?: number,
): Promise<number> {
  assertArchivePath(name);
  const { bucket } = requireConfig();
  const qs = new URLSearchParams({ uploadType: "media", name });
  const headers: Record<string, string> = {
    Authorization: `Bearer ${await accessToken()}`,
    "Content-Type": "application/pdf",
  };
  if (size !== undefined) headers["Content-Length"] = String(size);
  const res = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?${qs}`, {
    method: "POST",
    headers,
    body: body as BodyInit,
    // @ts-expect-error -- Node's fetch needs this to stream a request body
    duplex: "half",
  });
  if (!res.ok) {
    console.error("[archive] upload failed", name, res.status, await res.text());
    throw new Error("Uploading to Firebase Storage failed. Please try again.");
  }
  const saved = (await res.json()) as { size: string };
  return Number(saved.size);
}

/** Streams an archived PDF back (for download or restore). */
export async function getArchiveObject(name: string): Promise<Response> {
  assertArchivePath(name);
  const { bucket } = requireConfig();
  const res = await fetch(`${objectUrl(bucket, name)}?alt=media`, {
    headers: { Authorization: `Bearer ${await accessToken()}` },
  });
  if (!res.ok) {
    console.error("[archive] download failed", name, res.status);
    throw new Error(res.status === 404 ? "This file is missing from Firebase Storage." : "Couldn't load the file from Firebase Storage.");
  }
  return res;
}

export async function deleteArchiveObject(name: string): Promise<void> {
  assertArchivePath(name);
  const { bucket } = requireConfig();
  const res = await fetch(objectUrl(bucket, name), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${await accessToken()}` },
  });
  if (!res.ok && res.status !== 404) {
    console.error("[archive] delete failed", name, res.status, await res.text());
    throw new Error("Deleting the file from Firebase Storage failed.");
  }
}
