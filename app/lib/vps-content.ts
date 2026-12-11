import "server-only";
import { unstable_cache } from "next/cache";
import { Pool } from "pg";
import type { Dictionary, Locale } from "../[lang]/dictionaries";
import { getDictionary } from "../[lang]/dictionaries";
import { CACHE_TAGS, CACHE_TTL_SECONDS } from "./cache-tags";
import {
  loadFallback,
  mergeWithSchema,
  upgradeLegacyDefaults,
} from "./content-server";

// VPS trial: the About and Stories pages read the site content from the
// PostgreSQL copy on the VPS instead of Firestore. Every other page keeps
// using Firestore. TRIAL_DATA_SOURCE=vps turns it on; anything else (or
// unset) keeps Firebase. If the database is unreachable, it falls back to
// Firebase.

const vpsEnabled = () =>
  process.env.TRIAL_DATA_SOURCE === "vps" && !!process.env.DATABASE_URL;

let pool: Pool | undefined;
function getPool(): Pool {
  pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 3000,
  });
  return pool;
}

// Throws on failure so unstable_cache never stores a failed read.
const getVpsSiteContent = unstable_cache(
  async (locale: Locale): Promise<unknown> => {
    console.log("[cache-miss] getVpsSiteContent", locale);
    const { rows } = await getPool().query(
      "SELECT data FROM site_content WHERE locale = $1",
      [locale],
    );
    if (rows.length === 0) throw new Error(`no site_content row for ${locale}`);
    return rows[0].data;
  },
  ["vps-site-content-by-locale"],
  { tags: [CACHE_TAGS.siteContent], revalidate: CACHE_TTL_SECONDS },
);

/** Same result as getDictionary, read from the VPS when the trial is on. */
export async function getTrialDictionary(
  locale: Locale,
  page: string,
): Promise<Dictionary> {
  if (vpsEnabled()) {
    try {
      const [stored, bundled] = await Promise.all([
        getVpsSiteContent(locale),
        loadFallback(locale),
      ]);
      console.log(`[trial] source=vps page=${page} locale=${locale}`);
      return upgradeLegacyDefaults(mergeWithSchema(bundled, stored), bundled);
    } catch (err) {
      console.warn(`[trial] VPS read failed for ${page}/${locale}; using Firebase.`, err);
    }
  }
  console.log(`[trial] source=firebase page=${page} locale=${locale}`);
  return getDictionary(locale);
}
