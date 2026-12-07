export type SortKey = "latest" | "oldest" | "az" | "za";

export const DEFAULT_SORT: SortKey = "latest";

export function isSortKey(value: string | undefined): value is SortKey {
  return value === "latest" || value === "oldest" || value === "az" || value === "za";
}

// `?year=2025` → 2025; anything else (missing, garbage) → null = all years.
export function parseYear(value: string | undefined): number | null {
  if (!value || !/^\d{4}$/.test(value)) return null;
  return Number(value);
}

export function postYear(isoDate: string): number | null {
  const d = new Date(isoDate);
  return Number.isNaN(d.getTime()) ? null : d.getFullYear();
}
