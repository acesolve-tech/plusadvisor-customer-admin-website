import { logActivity } from "../../../../admin/server/activity";
import { getArchiveObject } from "../../../../admin/server/firebase-archive";
import { AuthError, requireSection } from "../../../../admin/server/session";
import { getPool } from "../../../../lib/db";

// Opens an archived PDF for a signed-in admin (streamed from Firebase Storage).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  let me;
  try {
    me = await requireSection("market-update");
  } catch (err) {
    return new Response(err instanceof Error ? err.message : "Not allowed.", { status: err instanceof AuthError ? 401 : 500 });
  }
  const { id } = await ctx.params;
  const { rows } = await getPool().query(
    "SELECT label, category_key, storage_path, external_url, file_name FROM market_archive WHERE id = $1",
    [id],
  );
  const row = rows[0];
  if (!row) return new Response("Not found.", { status: 404 });
  if (!row.storage_path) {
    return row.external_url ? Response.redirect(new URL(row.external_url, request.url), 302) : new Response("Not found.", { status: 404 });
  }

  let upstream: Response;
  try {
    upstream = await getArchiveObject(row.storage_path);
  } catch (err) {
    return new Response(err instanceof Error ? err.message : "Couldn't load the file.", { status: 502 });
  }
  await logActivity(me, "archive.view", `Opened archived PDF "${row.label || id}" (${row.category_key})`, { id });
  const fileName = String(row.file_name || "market-update.pdf").replace(/[^\w.\-]/g, "_");
  const headers = new Headers({
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="${fileName}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const length = upstream.headers.get("content-length");
  if (length) headers.set("Content-Length", length);
  return new Response(upstream.body, { status: 200, headers });
}
