import {
  createJournalAction,
  deleteJournalAction,
  getJournalAction,
  listJournalsAction,
  updateJournalAction,
} from "../server/data-actions";
import { liveList } from "./live-list";
import { unwrap } from "./result";
import { Timestamp, toIso } from "./timestamp";

export { Timestamp };

export const JOURNAL_COLLECTION = "journals";

export type JournalStatus = "draft" | "published" | "archived";

export type JournalLocale = "en" | "id" | "zh";
export const JOURNAL_LOCALES: JournalLocale[] = ["en", "id", "zh"];

export type JournalSeo = {
  title: string;
  description: string;
  keywords: string[];
};

export type JournalLocaleFields = {
  title: string;
  content: string;
  seo: JournalSeo;
};

export type JournalTranslations = Partial<
  Record<Exclude<JournalLocale, "en">, JournalLocaleFields>
>;

export type JournalPost = {
  id: string;
  title: string;
  slug: string;
  author: string;
  status: JournalStatus;
  publishedAt: Timestamp | null;
  featured: boolean;
  coverImage: string;
  readingTimeMinutes: number | null;
  content: string;
  seo: JournalSeo;
  translations: JournalTranslations;
  views: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
};

export type JournalDraft = Omit<
  JournalPost,
  "id" | "createdAt" | "updatedAt" | "views"
>;

export const EMPTY_JOURNAL: JournalDraft = {
  title: "",
  slug: "",
  author: "",
  status: "draft",
  publishedAt: null,
  featured: false,
  coverImage: "",
  readingTimeMinutes: null,
  content: "",
  seo: { title: "", description: "", keywords: [] },
  translations: {},
};

export const EMPTY_LOCALE_FIELDS: JournalLocaleFields = {
  title: "",
  content: "",
  seo: { title: "", description: "", keywords: [] },
};

export function getLocaleFields(
  draft: Pick<JournalDraft, "title" | "content" | "seo" | "translations">,
  locale: JournalLocale,
): JournalLocaleFields {
  if (locale === "en") {
    return { title: draft.title, content: draft.content, seo: draft.seo };
  }
  return draft.translations[locale] ?? { ...EMPTY_LOCALE_FIELDS };
}

export function setLocaleFields(
  draft: JournalDraft,
  locale: JournalLocale,
  fields: JournalLocaleFields,
): JournalDraft {
  if (locale === "en") {
    return {
      ...draft,
      title: fields.title,
      content: fields.content,
      seo: fields.seo,
    };
  }
  return {
    ...draft,
    translations: { ...draft.translations, [locale]: fields },
  };
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function estimateReadingMinutes(html: string): number {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = text ? text.split(" ").length : 0;
  return Math.max(1, Math.round(words / 200));
}

function normalizeSeo(input: unknown): JournalSeo {
  const seo = (input as Partial<JournalSeo> | undefined) ?? {};
  return {
    title: seo.title ?? "",
    description: seo.description ?? "",
    keywords: Array.isArray(seo.keywords) ? seo.keywords : [],
  };
}

function normalizeTranslations(input: unknown): JournalTranslations {
  if (!input || typeof input !== "object") return {};
  const out: JournalTranslations = {};
  for (const key of ["id", "zh"] as const) {
    const raw = (input as Record<string, unknown>)[key];
    if (!raw || typeof raw !== "object") continue;
    const t = raw as Record<string, unknown>;
    out[key] = {
      title: (t.title as string) ?? "",
      content: (t.content as string) ?? "",
      seo: normalizeSeo(t.seo),
    };
  }
  return out;
}

function mapDoc(id: string, data: Record<string, unknown>): JournalPost {
  return {
    id,
    title: (data.title as string) ?? "",
    slug: (data.slug as string) ?? "",
    author: (data.author as string) ?? "",
    status: ((data.status as JournalStatus) ?? "draft") as JournalStatus,
    publishedAt: Timestamp.fromIso(data.publishedAt),
    featured: Boolean(data.featured),
    coverImage: (data.coverImage as string) ?? "",
    readingTimeMinutes:
      typeof data.readingTimeMinutes === "number"
        ? (data.readingTimeMinutes as number)
        : null,
    content: (data.content as string) ?? "",
    seo: normalizeSeo(data.seo),
    translations: normalizeTranslations(data.translations),
    views: typeof data.views === "number" ? (data.views as number) : 0,
    createdAt: Timestamp.fromIso(data.createdAt),
    updatedAt: Timestamp.fromIso(data.updatedAt),
  };
}

/** The form's draft as plain JSON for the server (dates as ISO strings). */
function serialize(patch: Partial<JournalDraft>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...patch };
  if ("publishedAt" in patch) out.publishedAt = toIso(patch.publishedAt);
  return out;
}

const journals = liveList(async () =>
  unwrap(await listJournalsAction()).map((r) => mapDoc(r.id, r.data)),
);

export async function getJournal(id: string): Promise<JournalPost | null> {
  const row = unwrap(await getJournalAction(id));
  return row ? mapDoc(row.id, row.data) : null;
}

export async function createJournal(draft: JournalDraft): Promise<string> {
  const id = unwrap(await createJournalAction(serialize(draft)));
  void journals.refresh();
  return id;
}

export async function updateJournal(
  id: string,
  patch: Partial<JournalDraft>,
): Promise<void> {
  unwrap(await updateJournalAction(id, serialize(patch)));
  void journals.refresh();
}

export async function deleteJournal(id: string): Promise<void> {
  unwrap(await deleteJournalAction(id));
  void journals.refresh();
}

/** Newest-edited first. Refreshes after changes made in this tab. */
export function subscribeToJournals(
  onChange: (posts: JournalPost[]) => void,
  onError: (err: Error) => void,
): () => void {
  return journals.subscribe(onChange, onError);
}

export function toDateInputValue(ts: Timestamp | null): string {
  if (!ts) return "";
  const d = ts.toDate();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function fromDateInputValue(value: string): Timestamp | null {
  if (!value) return null;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return null;
  return Timestamp.fromDate(new Date(y, m - 1, d));
}
