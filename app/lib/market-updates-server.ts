import "server-only";
import { unstable_cache } from "next/cache";
import type { Locale } from "../[lang]/dictionaries";
import { CACHE_TAGS, CACHE_TTL_SECONDS } from "./cache-tags";
import { getPool } from "./db";

export const PERIOD_CATEGORY_KEYS = [
  "daily",
  "weekly",
  "monthly",
  "semester",
  "yearly",
] as const;
export type PeriodCategoryKey = (typeof PERIOD_CATEGORY_KEYS)[number];

export const INSIGHT_CATEGORY_KEYS = [
  "mutualFunds",
  "fixedIncome",
  "equity",
  "macroPulse",
] as const;
export type InsightCategoryKey = (typeof INSIGHT_CATEGORY_KEYS)[number];

export type CategoryKey = PeriodCategoryKey | InsightCategoryKey;

export const isPeriodCategory = (key: CategoryKey): key is PeriodCategoryKey =>
  (PERIOD_CATEGORY_KEYS as readonly string[]).includes(key);

export type MarketEntryTranslations = {
  id?: { label: string };
  zh?: { label: string };
};

export type MarketEntry = {
  id: string;
  categoryKey: CategoryKey;
  label: string;
  translations: MarketEntryTranslations;
  pdfUrl: string;
  order: number;
};

function normalizeTranslations(input: unknown): MarketEntryTranslations {
  if (!input || typeof input !== "object") return {};
  const out: MarketEntryTranslations = {};
  for (const key of ["id", "zh"] as const) {
    const raw = (input as Record<string, unknown>)[key];
    if (!raw || typeof raw !== "object") continue;
    const label = (raw as Record<string, unknown>).label;
    if (typeof label === "string") out[key] = { label };
  }
  return out;
}

function mapDoc(id: string, data: Record<string, unknown>): MarketEntry {
  return {
    id,
    categoryKey: (data.categoryKey as CategoryKey) ?? "monthly",
    label: (data.label as string) ?? "",
    translations: normalizeTranslations(data.translations),
    pdfUrl: (data.pdfUrl as string) ?? "",
    order: typeof data.order === "number" ? (data.order as number) : 0,
  };
}

function pickLabel(entry: MarketEntry, lang: Locale): string {
  if (lang === "en") return entry.label;
  const translated = entry.translations[lang]?.label?.trim();
  return translated || entry.label;
}

// Insight entries created before labels existed have no label. Show their
// upload month (e.g. "Dec 2026") so the chip is never blank.
// createdAt is an ISO string.
function fallbackLabel(createdAt: unknown, lang: Locale): string {
  const date = typeof createdAt === "string" && createdAt ? new Date(createdAt) : null;
  if (!date || Number.isNaN(date.getTime())) return "PDF";
  return new Intl.DateTimeFormat(lang, { month: "short", year: "numeric" }).format(date);
}

async function readMarketDocs(): Promise<{ id: string; data: Record<string, unknown> }[]> {
  const { rows } = await getPool().query("SELECT id, data FROM market_updates");
  return rows;
}

export const getMarketEntries = unstable_cache(
  async (lang: Locale): Promise<Record<CategoryKey, MarketEntry[]>> => {
    console.log("[cache-miss] getMarketEntries", lang);
    const grouped: Record<string, MarketEntry[]> = {};
    for (const { id, data } of await readMarketDocs()) {
      const entry = mapDoc(id, data);
      if (!entry.pdfUrl) continue;
      const label = pickLabel(entry, lang).trim() || fallbackLabel(data.createdAt, lang);
      const localized: MarketEntry = { ...entry, label };
      (grouped[entry.categoryKey] ||= []).push(localized);
    }
    for (const key of Object.keys(grouped)) {
      grouped[key].sort((a, b) => a.order - b.order);
    }
    // Ensure all keys are present (empty arrays for missing ones)
    const result: Record<CategoryKey, MarketEntry[]> = {} as Record<
      CategoryKey,
      MarketEntry[]
    >;
    for (const k of [...PERIOD_CATEGORY_KEYS, ...INSIGHT_CATEGORY_KEYS]) {
      result[k] = grouped[k] ?? [];
    }
    return result;
  },
  ["market-entries"],
  { tags: [CACHE_TAGS.marketUpdates], revalidate: CACHE_TTL_SECONDS },
);

export const getMarketReportYear = unstable_cache(
  async (): Promise<string> => {
    console.log("[cache-miss] getMarketReportYear");
    const { rows } = await getPool().query("SELECT data FROM settings WHERE key = 'market'");
    const data: Record<string, unknown> | undefined = rows[0]?.data;
    if (!data) return String(new Date().getFullYear());
    const year =
      typeof data.reportYear === "string" && data.reportYear
        ? data.reportYear
        : String(new Date().getFullYear());
    return year;
  },
  ["market-report-year"],
  { tags: [CACHE_TAGS.marketUpdates], revalidate: CACHE_TTL_SECONDS },
);
