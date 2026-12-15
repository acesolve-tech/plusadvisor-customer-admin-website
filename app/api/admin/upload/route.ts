import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { requireSection, AuthError } from "../../../admin/server/session";
import { uploadSection } from "../../../admin/lib/upload-folders";
import { logActivity } from "../../../admin/server/activity";
import { contentTypeFor, resolveUpload } from "../../../lib/uploads";

// Admin file upload: POST the raw file body to
//   /api/admin/upload?folder=journal/covers&name=photo.webp
// It is saved to UPLOADS_DIR/<folder>/<timestamp>-<name> and the answer is
// { url: "/uploads/...", path: "<folder>/<file>" }.
// (Cloudflare's free plan stops uploads over 100 MB.)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 300 * 1024 * 1024;
const FOLDER_RE = /^[a-z0-9_-]+(\/[a-z0-9_-]+){0,7}$/i;

function sanitize(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9.\-_]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[.-]+/, "")
      .slice(-120) || "file"
  );
}

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const folder = params.get("folder") ?? "";
  const name = sanitize(params.get("name") ?? "");
  if (!FOLDER_RE.test(folder)) return fail(400, "Invalid folder.");

  let me;
  try {
    me = await requireSection(uploadSection(folder));
  } catch (err) {
    return fail(err instanceof AuthError ? 401 : 500, err instanceof Error ? err.message : "Not allowed.");
  }

  if (contentTypeFor(name) === "application/octet-stream") {
    return fail(400, "Only images, videos and PDF files can be uploaded.");
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) return fail(413, "This file is too large (max 300 MB).");
  if (!request.body) return fail(400, "The file is empty.");

  const fileName = `${Date.now()}-${name}`;
  const segments = [...folder.split("/"), fileName];
  const target = resolveUpload(segments);
  if (!target) return fail(500, "Uploads aren't set up on this server (UPLOADS_DIR).");

  const partial = `${target}.part`;
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      bytes += chunk.length;
      done(bytes > MAX_BYTES ? new Error("too-large") : null, chunk);
    },
  });
  try {
    await mkdir(dirname(target), { recursive: true });
    await pipeline(
      Readable.fromWeb(request.body as unknown as NodeReadableStream),
      counter,
      createWriteStream(partial),
    );
    if (bytes === 0) throw new Error("empty");
    await rename(partial, target);
  } catch (err) {
    await rm(partial, { force: true });
    const reason = (err as Error).message;
    if (reason === "too-large") return fail(413, "This file is too large (max 300 MB).");
    if (reason === "empty") return fail(400, "The file is empty.");
    console.error("[upload] failed", err);
    return fail(500, "The upload failed. Please try again.");
  }

  await logActivity(me, "file.upload", `Uploaded ${segments.join("/")} (${(bytes / 1048576).toFixed(1)} MB)`, {
    path: segments.join("/"),
    bytes,
  });
  return Response.json({
    url: "/uploads/" + segments.map(encodeURIComponent).join("/"),
    path: segments.join("/"),
  });
}
