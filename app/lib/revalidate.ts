"use server";

import { revalidateTag } from "next/cache";
import { CACHE_TAGS, KNOWN_TAGS, type CacheTag } from "./cache-tags";

// Called by the admin after a save. { expire: 0 } expires the data at once, so
// the very next visit shows the change ("max" would serve the old page once
// more and refresh it in the background).
const PROFILE = { expire: 0 };

export async function revalidateSiteContent(): Promise<void> {
  revalidateTag(CACHE_TAGS.siteContent, PROFILE);
}

export async function revalidateJournals(): Promise<void> {
  revalidateTag(CACHE_TAGS.journals, PROFILE);
}

export async function revalidateMarketUpdates(): Promise<void> {
  revalidateTag(CACHE_TAGS.marketUpdates, PROFILE);
}

export async function revalidateCacheTag(tag: string): Promise<void> {
  if (!KNOWN_TAGS.has(tag)) {
    throw new Error(`Unknown cache tag: ${tag}`);
  }
  revalidateTag(tag as CacheTag, PROFILE);
}
