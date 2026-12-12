import type { AdminSection } from "./roles";

/** Which admin section may upload to (or delete from) an uploads folder. */
export function uploadSection(folder: string): AdminSection {
  if (folder.startsWith("journal/") || folder.startsWith("blogs/")) return "journal";
  if (folder.startsWith("market-updates/")) return "market-update";
  return "content";
}
