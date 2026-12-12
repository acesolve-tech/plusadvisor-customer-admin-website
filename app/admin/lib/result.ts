// Server actions hide thrown error messages in production builds, so admin
// actions return { ok, data } / { ok: false, error } and the browser-side
// helpers turn a failure back into a normal Error with a readable message.
export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

export function unwrap<T>(result: ActionResult<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}
