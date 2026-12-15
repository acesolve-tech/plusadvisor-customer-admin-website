import {
  createMarketAction,
  deleteMarketAction,
  getMarketAction,
  getSettingsAction,
  listMarketAction,
  reorderMarketAction,
  saveSettingsAction,
  updateMarketAction,
} from "../server/data-actions";
import { liveList } from "./live-list";
import { unwrap } from "./result";
import { Timestamp } from "./timestamp";

export const MARKET_UPDATE_COLLECTION = "market-updates";
export const MARKET_SETTINGS_DOC = "settings/market";
export const MARKET_PDF_FOLDER = "market-updates/pdfs";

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

export const CATEGORY_KEYS: CategoryKey[] = [
  ...PERIOD_CATEGORY_KEYS,
  ...INSIGHT_CATEGORY_KEYS,
];

export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  semester: "Quarterly",
  yearly: "Yearly",
  mutualFunds: "Mutual Funds Insight",
  fixedIncome: "Fixed Income Insight",
  equity: "Equity Insight",
  macroPulse: "Macro Pulse",
};

export function isPeriodCategory(key: CategoryKey): key is PeriodCategoryKey {
  return (PERIOD_CATEGORY_KEYS as readonly string[]).includes(key);
}

export type MarketUpdateLocale = "en" | "id" | "zh";
export const MARKET_UPDATE_LOCALES: MarketUpdateLocale[] = ["en", "id", "zh"];

export type MarketUpdateTranslations = Partial<
  Record<Exclude<MarketUpdateLocale, "en">, { label: string }>
>;

export type MarketUpdateEntry = {
  id: string;
  categoryKey: CategoryKey;
  label: string;
  translations: MarketUpdateTranslations;
  pdfUrl: string;
  pdfPath: string;
  order: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
};

export type MarketUpdateDraft = Omit<
  MarketUpdateEntry,
  "id" | "createdAt" | "updatedAt"
>;

export const EMPTY_MARKET_UPDATE: MarketUpdateDraft = {
  categoryKey: "monthly",
  label: "",
  translations: {},
  pdfUrl: "",
  pdfPath: "",
  order: 0,
};

export function getMarketLabelFor(
  draft: Pick<MarketUpdateDraft, "label" | "translations">,
  locale: MarketUpdateLocale,
): string {
  if (locale === "en") return draft.label;
  return draft.translations[locale]?.label ?? "";
}

export function setMarketLabelFor(
  draft: MarketUpdateDraft,
  locale: MarketUpdateLocale,
  label: string,
): MarketUpdateDraft {
  if (locale === "en") return { ...draft, label };
  return {
    ...draft,
    translations: { ...draft.translations, [locale]: { label } },
  };
}

function normalizeTranslations(input: unknown): MarketUpdateTranslations {
  if (!input || typeof input !== "object") return {};
  const out: MarketUpdateTranslations = {};
  for (const key of ["id", "zh"] as const) {
    const raw = (input as Record<string, unknown>)[key];
    if (!raw || typeof raw !== "object") continue;
    const label = (raw as Record<string, unknown>).label;
    if (typeof label === "string") out[key] = { label };
  }
  return out;
}

function mapDoc(id: string, data: Record<string, unknown>): MarketUpdateEntry {
  return {
    id,
    categoryKey: (data.categoryKey as CategoryKey) ?? "monthly",
    label: (data.label as string) ?? "",
    translations: normalizeTranslations(data.translations),
    pdfUrl: (data.pdfUrl as string) ?? "",
    pdfPath: (data.pdfPath as string) ?? "",
    order: typeof data.order === "number" ? (data.order as number) : 0,
    createdAt: Timestamp.fromIso(data.createdAt),
    updatedAt: Timestamp.fromIso(data.updatedAt),
  };
}

const entries = liveList(async () =>
  unwrap(await listMarketAction()).map((r) => mapDoc(r.id, r.data)),
);

// Drafts hold no dates, so they go to the server as they are.
type Plain = Record<string, unknown>;

export async function getMarketEntry(
  id: string,
): Promise<MarketUpdateEntry | null> {
  const row = unwrap(await getMarketAction(id));
  return row ? mapDoc(row.id, row.data) : null;
}

export async function createMarketEntry(
  draft: MarketUpdateDraft,
): Promise<string> {
  const id = unwrap(await createMarketAction(draft as unknown as Plain));
  void entries.refresh();
  return id;
}

export async function updateMarketEntry(
  id: string,
  patch: Partial<MarketUpdateDraft>,
): Promise<void> {
  unwrap(await updateMarketAction(id, patch as unknown as Plain));
  void entries.refresh();
}

export async function deleteMarketEntry(id: string): Promise<void> {
  unwrap(await deleteMarketAction(id));
  void entries.refresh();
}

export async function reorderMarketEntries(
  updates: { id: string; order: number }[],
): Promise<void> {
  if (updates.length === 0) return;
  unwrap(await reorderMarketAction(updates));
  void entries.refresh();
}

/** Reloads the list (e.g. after an entry was archived). */
export function refreshMarketEntries(): Promise<void> {
  return entries.refresh();
}

/** Sorted by order. Refreshes after changes made in this tab. */
export function subscribeToMarketEntries(
  onChange: (entries: MarketUpdateEntry[]) => void,
  onError: (err: Error) => void,
): () => void {
  return entries.subscribe(onChange, onError);
}

export type MarketSettings = {
  reportYear: string;
};

export const DEFAULT_MARKET_SETTINGS: MarketSettings = {
  reportYear: String(new Date().getFullYear()),
};

export async function getMarketSettings(): Promise<MarketSettings> {
  const data = unwrap(await getSettingsAction("market"));
  return {
    reportYear:
      typeof data?.reportYear === "string" && data.reportYear
        ? data.reportYear
        : DEFAULT_MARKET_SETTINGS.reportYear,
  };
}

export async function saveMarketSettings(
  patch: Partial<MarketSettings>,
): Promise<void> {
  unwrap(await saveSettingsAction("market", patch));
}
