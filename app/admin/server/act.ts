import "server-only";
import type { ActionResult } from "../lib/result";

/** Runs an action body and converts any failure into a readable result. */
export async function act<T>(label: string, body: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (err) {
    console.error(`[admin] ${label} failed`, err);
    return { ok: false, error: err instanceof Error && err.message ? err.message : `${label} failed.` };
  }
}
