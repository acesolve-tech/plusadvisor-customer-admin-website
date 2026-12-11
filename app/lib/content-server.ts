import "server-only";
import { unstable_cache } from "next/cache";
import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  doc,
  getDoc,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import type { Dictionary, Locale } from "../[lang]/dictionaries";
import { CACHE_TAGS, CACHE_TTL_SECONDS } from "./cache-tags";
import { getPool, postgresEnabled } from "./db";

export const CONTENT_COLLECTION = "site-content";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

function getApp(): FirebaseApp {
  return getApps()[0] ?? initializeApp(firebaseConfig);
}

function getDb(): Firestore {
  return getFirestore(getApp());
}

export async function loadFallback(locale: Locale): Promise<Dictionary> {
  const mod = await import(`../[lang]/dictionaries/${locale}.json`);
  return mod.default as Dictionary;
}

/**
 * Deep-merge the Firestore doc onto the bundled JSON. Schema-strict:
 * only keys present in the bundled JSON survive so removing a field
 * from the schema hides it on the site. Missing keys in the override
 * fall back to the bundled default.
 */
export function mergeWithSchema<T>(base: T, override: unknown): T {
  if (override === undefined || override === null) return base;

  if (Array.isArray(base)) {
    if (!Array.isArray(override)) return base;
    const template = base[0];
    return override.map((item) =>
      template !== undefined ? mergeWithSchema(template, item) : item,
    ) as unknown as T;
  }

  if (base && typeof base === "object") {
    if (typeof override !== "object" || Array.isArray(override)) return base;
    const out: Record<string, unknown> = {};
    const baseObj = base as Record<string, unknown>;
    const overrideObj = override as Record<string, unknown>;
    for (const k of Object.keys(baseObj)) {
      out[k] = mergeWithSchema(baseObj[k], overrideObj[k]);
    }
    return out as T;
  }

  return override as T;
}

const getStoredContentForLocale = unstable_cache(
  async (locale: Locale): Promise<Dictionary> => {
    console.log("[cache-miss] getContentForLocale", locale);
    const fallback = await loadFallback(locale);
    if (postgresEnabled()) {
      // Throws on a database error, so a failed read is never cached.
      const { rows } = await getPool().query(
        "SELECT data FROM site_content WHERE locale = $1",
        [locale],
      );
      return rows.length ? mergeWithSchema(fallback, rows[0].data) : fallback;
    }
    try {
      const snap = await getDoc(doc(getDb(), CONTENT_COLLECTION, locale));
      if (snap.exists()) {
        return mergeWithSchema(fallback, snap.data());
      }
    } catch (err) {
      console.warn(
        `[content] Firestore read failed for ${locale}; falling back to bundled JSON.`,
        err,
      );
    }
    return fallback;
  },
  ["site-content-by-locale"],
  { tags: [CACHE_TAGS.siteContent], revalidate: CACHE_TTL_SECONDS },
);

/**
 * Values that were the bundled defaults before a copy change. Site content
 * saved in Firestore still holds them, so they're swapped for the current
 * bundled value. Anything an admin customised is left alone.
 */
const LEGACY_MARKET_DEFAULTS: {
  field: "categories" | "description";
  key: "semester";
  values: string[];
}[] = [
  // Semester → Quarterly (Dec 2026). The internal key stays "semester".
  { field: "categories", key: "semester", values: ["Semester", "半年度"] },
  {
    field: "description",
    key: "semester",
    values: [
      "A six-month review of macro themes, portfolio positioning, and structural shifts — providing context for mid-cycle decisions.",
    ],
  },
];

export function upgradeLegacyDefaults(content: Dictionary, bundled: Dictionary): Dictionary {
  let market = content.market;
  for (const { field, key, values } of LEGACY_MARKET_DEFAULTS) {
    const current = market[field][key];
    const next = bundled.market[field][key];
    if (values.includes(current.trim()) && current !== next) {
      market = { ...market, [field]: { ...market[field], [key]: next } };
    }
  }
  return market === content.market ? content : { ...content, market };
}

export async function getContentForLocale(locale: Locale): Promise<Dictionary> {
  const [content, bundled] = await Promise.all([
    getStoredContentForLocale(locale),
    loadFallback(locale),
  ]);
  return upgradeLegacyDefaults(content, bundled);
}
