import type { NextRequest } from "next/server";
import { fileResponse, resolveUpload, uploadSegments } from "../../lib/uploads";

export const runtime = "nodejs";

// Serves a Market Update PDF (/uploads/market-updates/...) with
// `Content-Disposition: attachment`, so the browser downloads it instead of
// opening it. Only files under market-updates/ in UPLOADS_DIR are allowed.

function downloadName(path: string): string {
  const base = path.split("/").pop() ?? "market-update.pdf";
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
  const file = local?.[0] === "market-updates" ? resolveUpload(local) : null;
  if (!local || !file) return new Response("Invalid PDF URL.", { status: 400 });
  return fileResponse(file, request, attachmentHeaders(downloadName(local.join("/"))));
}
