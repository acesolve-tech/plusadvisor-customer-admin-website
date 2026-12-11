import type { NextRequest } from "next/server";
import { fileResponse, resolveUpload, uploadSegments } from "../../lib/uploads";

export const runtime = "nodejs";

// Market Update PDFs live in Firebase Storage (another origin), where the
// <a download> attribute is ignored and browsers just open the PDF. This route
// fetches the file and re-serves it with `Content-Disposition: attachment` so
// the browser downloads it instead.
//
// Only objects under market-updates/ in this project's bucket are allowed, so
// the route can't be used as an open proxy. After the move off Firebase the
// PDFs are local (/uploads/market-updates/...) and served straight from disk.

const BUCKET = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "";
const ALLOWED_PREFIX = "market-updates/";

function storageObjectPath(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "firebasestorage.googleapis.com") {
    return null;
  }
  const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
  if (!match || !BUCKET || match[1] !== BUCKET) return null;
  let objectPath: string;
  try {
    objectPath = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  if (!objectPath.startsWith(ALLOWED_PREFIX) || objectPath.includes("..")) {
    return null;
  }
  return objectPath;
}

function downloadName(objectPath: string): string {
  const base = objectPath.split("/").pop() ?? "market-update.pdf";
  // Uploads are stored as `<timestamp>-<original name>`; drop the timestamp.
  const name = base.replace(/^\d{10,}-/, "") || "market-update.pdf";
  return name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`;
}

function attachmentHeaders(name: string): Record<string, string> {
  const asciiName = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  };
}

export async function GET(request: NextRequest) {
  const src = request.nextUrl.searchParams.get("url") ?? "";

  const local = uploadSegments(src);
  if (local) {
    const file = local[0] === "market-updates" ? resolveUpload(local) : null;
    if (!file) return new Response("Invalid PDF URL.", { status: 400 });
    return fileResponse(file, request, attachmentHeaders(downloadName(local.join("/"))));
  }

  const objectPath = storageObjectPath(src);
  if (!objectPath) {
    return new Response("Invalid PDF URL.", { status: 400 });
  }

  const upstream = await fetch(src, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) {
    return new Response("PDF not found.", { status: upstream.status === 404 ? 404 : 502 });
  }

  const headers = new Headers(attachmentHeaders(downloadName(objectPath)));
  const length = upstream.headers.get("content-length");
  if (length) headers.set("Content-Length", length);

  return new Response(upstream.body, { status: 200, headers });
}
