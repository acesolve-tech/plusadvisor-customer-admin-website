import "server-only";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";

// Uploaded files (first copied from Firebase Storage by
// scripts/import-from-firebase.mjs, then saved by the admin) live in UPLOADS_DIR, outside the project folder so
// deploys never touch them. They are served at /uploads/<path>.

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".pdf": "application/pdf",
};

export function contentTypeFor(path: string): string {
  return TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
}

/** Absolute file path for decoded URL segments, or null if outside UPLOADS_DIR. */
export function resolveUpload(segments: string[]): string | null {
  const root = process.env.UPLOADS_DIR;
  if (!root || segments.length === 0) return null;
  if (segments.some((s) => !s || s === "." || s === ".." || s.includes("\\") || s.includes("/"))) {
    return null;
  }
  const base = resolve(root);
  const full = resolve(base, ...segments);
  return full.startsWith(base + sep) ? full : null;
}

/** /uploads/a/b%20c.pdf → ["a", "b c.pdf"], or null if not an /uploads URL. */
export function uploadSegments(url: string): string[] | null {
  if (!url.startsWith("/uploads/")) return null;
  try {
    return url.slice("/uploads/".length).split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
}

/** Streams a file, honouring a single Range request (video seeking, Safari). */
export async function fileResponse(
  file: string,
  request: Request,
  headers: Record<string, string>,
): Promise<Response> {
  let size: number;
  try {
    const info = await stat(file);
    if (!info.isFile()) return new Response("Not found.", { status: 404 });
    size = info.size;
  } catch {
    return new Response("Not found.", { status: 404 });
  }

  const base = new Headers({ "Accept-Ranges": "bytes", ...headers });
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end || start >= size) {
      base.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, headers: base });
    }
    status = 206;
    base.set("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  base.set("Content-Length", String(end - start + 1));
  if (request.method === "HEAD") return new Response(null, { status, headers: base });
  const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
  return new Response(stream, { status, headers: base });
}
