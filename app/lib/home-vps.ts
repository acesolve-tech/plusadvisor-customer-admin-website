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
import { mapDoc, type FirestoreJournal } from "./journals-server";
import { getAllPosts, toBlogPost, type BlogPost } from "./posts";

// Home-page trial: read the home page's data from the PostgreSQL copy on the
// VPS instead of Firestore. Every other page keeps using Firestore.
// HOME_DATA_SOURCE=vps turns it on; anything else (or unset) keeps Firebase.
// If the database is unreachable, the home page falls back to Firebase.

const HOME_JOURNAL_LIMIT = 4;

const vpsEnabled = () =>
  process.env.HOME_DATA_SOURCE === "vps" && !!process.env.DATABASE_URL;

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

const getVpsLatestJournals = unstable_cache(
  async (): Promise<FirestoreJournal[]> => {
    console.log("[cache-miss] getVpsLatestJournals");
    const { rows } = await getPool().query(
      `SELECT id, data FROM journals
       WHERE status = 'published'
       ORDER BY published_at DESC NULLS LAST
       LIMIT $1`,
      [HOME_JOURNAL_LIMIT],
    );
    return rows.map((r: { id: string; data: Record<string, unknown> }) =>
      mapDoc(r.id, r.data),
    );
  },
  ["vps-latest-journals"],
  { tags: [CACHE_TAGS.journals], revalidate: CACHE_TTL_SECONDS },
);

export async function getHomeDictionary(locale: Locale): Promise<Dictionary> {
  if (vpsEnabled()) {
    try {
      const [stored, bundled] = await Promise.all([
        getVpsSiteContent(locale),
        loadFallback(locale),
      ]);
      console.log(`[home] source=vps content locale=${locale}`);
      return upgradeLegacyDefaults(mergeWithSchema(bundled, stored), bundled);
    } catch (err) {
      console.warn(`[home] VPS content read failed for ${locale}; using Firebase.`, err);
    }
  }
  console.log(`[home] source=firebase content locale=${locale}`);
  return getDictionary(locale);
}

export async function getHomePosts(lang: Locale): Promise<BlogPost[]> {
  if (vpsEnabled()) {
    try {
      const journals = await getVpsLatestJournals();
      console.log(`[home] source=vps journals=${journals.length} locale=${lang}`);
      return journals.map((j) => toBlogPost(j, lang));
    } catch (err) {
      console.warn("[home] VPS journals read failed; using Firebase.", err);
    }
  }
  console.log(`[home] source=firebase journals locale=${lang}`);
  return (await getAllPosts(lang)).slice(0, HOME_JOURNAL_LIMIT);
}
