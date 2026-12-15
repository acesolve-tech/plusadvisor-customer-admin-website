"use server";

import { rm } from "node:fs/promises";
import { resolveUpload } from "../../lib/uploads";
import type { ActionResult } from "../lib/result";
import { uploadSection } from "../lib/upload-folders";
import { act } from "./act";
import { logActivity } from "./activity";
import { requireSection } from "./session";

/** Deletes an uploaded file by its stored path ("market-updates/pdfs/123-x.pdf"). */
export async function deleteUploadAction(path: string): Promise<ActionResult<null>> {
  return act("Deleting the file", async () => {
    const clean = String(path ?? "");
    const me = await requireSection(uploadSection(clean));
    const file = resolveUpload(clean.split("/"));
    if (!file) throw new Error("Invalid file path.");
    await rm(file, { force: true });
    await logActivity(me, "file.delete", `Deleted file ${clean}`, { path: clean });
    return null;
  });
}
