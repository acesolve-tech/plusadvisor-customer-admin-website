// Replaces Firestore's onSnapshot for admin lists: subscribers get the list
// once on open, and again whenever this browser tab changes it (and when the
// tab comes back into view, to pick up other people's edits).
type Listener<T> = { onChange: (rows: T[]) => void; onError: (err: Error) => void };

export function liveList<T>(load: () => Promise<T[]>) {
  const listeners = new Set<Listener<T>>();
  let pending = false;

  async function refresh(): Promise<void> {
    if (pending || listeners.size === 0) return;
    pending = true;
    try {
      const rows = await load();
      listeners.forEach((l) => l.onChange(rows));
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      listeners.forEach((l) => l.onError(e));
    } finally {
      pending = false;
    }
  }

  const onVisible = () => {
    if (document.visibilityState === "visible") void refresh();
  };

  function subscribe(onChange: (rows: T[]) => void, onError: (err: Error) => void): () => void {
    const listener = { onChange, onError };
    listeners.add(listener);
    if (listeners.size === 1) document.addEventListener("visibilitychange", onVisible);
    load().then(onChange, (err) => onError(err instanceof Error ? err : new Error(String(err))));
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) document.removeEventListener("visibilitychange", onVisible);
    };
  }

  return { subscribe, refresh };
}
