import { randomUUID } from "node:crypto";
import { logActivity } from "../../../admin/server/activity";
import {
  archiveObjectName,
  archiveSetupProblems,
  deleteArchiveObject,
  putArchiveObject,
} from "../../../admin/server/firebase-archive";
import { AuthError, requireSection } from "../../../admin/server/session";
import { getPool } from "../../../lib/db";
import { INSIGHT_CATEGORY_KEYS, PERIOD_CATEGORY_KEYS } from "../../../lib/market-updates-server";

// New archive entry straight from a PDF (never stored on the VPS): POST the
// raw file body to
//   /api/admin/market-archive?category=monthly&label=August%202026&name=report.pdf
// The file streams through to Firebase Storage. Answers { id }.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 100 * 1024 * 1024; // Cloudflare's free plan limit
const CATEGORIES = new Set<string>([...PERIOD_CATEGORY_KEYS, ...INSIGHT_CATEGORY_KEYS]);

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request): Promise<Response> {
  let me;
  try {
    me = await requireSection("market-update");
  } catch (err) {
    return fail(err instanceof AuthError ? 401 : 500, err instanceof Error ? err.message : "Not allowed.");
  }
  const problems = archiveSetupProblems();
  if (problems.length) return fail(503, `The market archive isn't set up on this server: ${problems.join(" ")}`);

  const params = new URL(request.url).searchParams;
  const category = params.get("category") ?? "";
  const label = (params.get("label") ?? "").trim().slice(0, 200);
  const name = params.get("name") ?? "file.pdf";
  if (!CATEGORIES.has(category)) return fail(400, "Unknown category.");
  if (!label) return fail(400, "Label is required.");
  if (!name.toLowerCase().endsWith(".pdf")) return fail(400, "Only PDF files can be archived.");
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (!declared) return fail(400, "The file is empty.");
  if (declared > MAX_BYTES) return fail(413, "This file is too large (max 100 MB).");
  if (!request.body) return fail(400, "The file is empty.");

  const storagePath = archiveObjectName(name);
  let size: number;
  try {
    size = await putArchiveObject(storagePath, request.body, declared);
  } catch (err) {
    return fail(502, err instanceof Error ? err.message : "Upload failed.");
  }
  if (size !== declared) {
    await deleteArchiveObject(storagePath).catch(() => {});
    return fail(502, "The upload was incomplete. Please try again.");
  }

  const id = randomUUID().replace(/-/g, "").slice(0, 20);
  const fileName = storagePath.split("/").pop() ?? name;
  try {
    await getPool().query(
      `INSERT INTO market_archive (id, category_key, label, storage_path, file_name, size_bytes, data, archived_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, category, label, storagePath, fileName, size, { categoryKey: category, label, translations: {} }, me.email],
    );
  } catch (err) {
    console.error("[archive] saving the entry failed", err);
    await deleteArchiveObject(storagePath).catch(() => {});
    return fail(500, "Saving the archive entry failed. Please try again.");
  }
  await logActivity(me, "archive.upload", `Uploaded "${label}" (${category}) directly to the archive`, {
    id,
    storagePath,
    sizeBytes: size,
  });
  return Response.json({ id });
}
