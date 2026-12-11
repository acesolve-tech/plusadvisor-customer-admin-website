import { contentTypeFor, fileResponse, resolveUpload } from "../../lib/uploads";

export const runtime = "nodejs";

// Serves files from UPLOADS_DIR at /uploads/<path>. Upload names are unique and
// timestamped, so a file's content never changes: cache it for a year.
async function handle(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const file = resolveUpload(path);
  if (!file) return new Response("Not found.", { status: 404 });
  const type = contentTypeFor(file);
  return fileResponse(file, request, {
    "Content-Type": type,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    // An SVG opened directly can run script on this origin; lock it down.
    ...(type === "image/svg+xml"
      ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
      : {}),
  });
}

export const GET = handle;
export const HEAD = handle;
