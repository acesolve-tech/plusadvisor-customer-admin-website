// Re-point in-article links that still go to the old WordPress site
// (https://www.plusadvisor.co.id/blog/<slug>/, /layanan/, /kontak/, ...) at the
// new site's pages.
//
// Links are rewritten to locale-less paths (/journals/<slug>, /office, ...);
// NewsDetail adds the reader's locale when it renders the article. Old slugs
// that were renamed in the new CMS are mapped via app/lib/legacy-slugs.json.
// Internal links also lose target="_blank" so they open in the same tab.
// Links to external sites are left untouched.
//
// Dry run (default) changes nothing and writes the plan to
// old-wordpress-backup/data/link-map.json.
//
//   npm run relink:journals
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=... npm run relink:journals -- --apply

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { collection, doc, getDocs, getFirestore, updateDoc } from "firebase/firestore";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const REPORT_PATH = resolve(ROOT, "old-wordpress-backup", "data", "link-map.json");
const legacySlugs = JSON.parse(await readFile(resolve(ROOT, "app", "lib", "legacy-slugs.json"), "utf8"));

const apply = process.argv.includes("--apply");

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
const missing = Object.entries(config).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error(`Missing Firebase env vars: ${missing.join(", ")}. Pass .env.local via --env-file.`);
  process.exit(1);
}

const app = initializeApp(config);
const db = getFirestore(app);

if (apply) {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.error("--apply needs ADMIN_EMAIL and ADMIN_PASSWORD (an admin or article_manager account).");
    process.exit(1);
  }
  await signInWithEmailAndPassword(getAuth(app), ADMIN_EMAIL, ADMIN_PASSWORD);
  console.log(`Signed in as ${ADMIN_EMAIL}`);
}

const snap = await getDocs(collection(db, "journals"));
const slugs = new Set(snap.docs.map((d) => d.data().slug).filter(Boolean));

const OLD_SITE = /^https?:\/\/(?:www\.)?plusadvisor\.co\.id(\/[^"]*)?$/i;
const A_TAG = /<a\b[^>]*>/gi;
const PAGE_MAP = { "": "/", layanan: "/office", kontak: "/contact", blog: "/journals" };

/** Map an old-site path to a new locale-less path, or null if unknown. */
function mapPath(rawPath) {
  const [pathOnly, hash = ""] = (rawPath || "/").split("#");
  const path = pathOnly.split("?")[0];
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const suffix = hash ? `#${hash}` : "";
  if (parts.length <= 1 && (parts[0] ?? "") in PAGE_MAP) return PAGE_MAP[parts[0] ?? ""] + suffix;
  if (parts[0] === "blog" && parts.length === 2) {
    const slug = legacySlugs[parts[1]] ?? parts[1];
    return slugs.has(slug) ? `/journals/${slug}${suffix}` : null;
  }
  if (parts[0] === "blog" && ["category", "tag", "author", "page"].includes(parts[1])) return "/journals";
  return null;
}

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i"))?.[1];
const dropAttr = (tag, name) => tag.replace(new RegExp(`\\s${name}\\s*=\\s*"[^"]*"`, "gi"), "");

function rewrite(html, locale, entries) {
  if (!html) return { html, changed: false };
  let changed = false;
  const out = html.replace(A_TAG, (tag) => {
    const href = (attr(tag, "href") ?? "").replace(/&amp;/g, "&");
    const hit = href.match(OLD_SITE);
    if (!hit) return tag;
    const next = mapPath(hit[1]);
    entries.push({ locale, oldHref: href, newHref: next, status: next ? "mapped" : "unmapped" });
    if (!next) return tag;
    changed = true;
    let t = tag.replace(/(\shref\s*=\s*")[^"]*(")/i, `$1${next}$2`);
    t = dropAttr(dropAttr(t, "target"), "rel");
    if (attr(t, "title") === "") t = dropAttr(t, "title");
    return t;
  });
  return { html: out, changed };
}

const report = [];
let mapped = 0;
let unmapped = 0;
let journalsChanged = 0;
let failures = 0;

for (const d of snap.docs) {
  const data = d.data();
  const slug = data.slug || d.id;
  const entries = [];
  const update = {};
  const en = rewrite(data.content, "en", entries);
  if (en.changed) update.content = en.html;
  for (const [loc, fields] of Object.entries(data.translations ?? {})) {
    const t = rewrite(fields?.content, loc, entries);
    if (t.changed) update[`translations.${loc}.content`] = t.html;
  }
  if (!entries.length) continue;
  const ok = entries.filter((e) => e.newHref).length;
  mapped += ok;
  unmapped += entries.length - ok;
  try {
    if (apply && Object.keys(update).length) {
      await updateDoc(doc(db, "journals", d.id), update);
      journalsChanged++;
    }
    console.log(`${apply ? "✓" : "•"} ${slug}  (${ok}/${entries.length} links)`);
    for (const e of entries.filter((x) => !x.newHref)) console.log(`    [${e.locale}] UNMAPPED ${e.oldHref}`);
  } catch (err) {
    failures++;
    console.error(`✗ ${slug}: ${err.message ?? err}`);
  }
  report.push({ docId: d.id, slug, title: data.title, links: entries });
}

await writeFile(REPORT_PATH, JSON.stringify(report, null, 2));
console.log(
  `\n${apply ? "Applied" : "Dry run"}: ${report.length} journals with old-site links, ` +
    `${mapped} links ${apply ? "rewritten" : "to rewrite"}, ${unmapped} left as-is (no matching page), ` +
    `${apply ? `${journalsChanged} journals updated, ` : ""}${failures} failures.\nMap written to ${REPORT_PATH}`,
);

if (apply && journalsChanged) {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const secret = process.env.REVALIDATE_SECRET;
  if (site && secret) {
    try {
      const res = await fetch(`${site.replace(/\/$/, "")}/api/revalidate?tag=journals`, {
        method: "POST",
        headers: { "x-revalidate-secret": secret },
      });
      console.log(`Revalidate journals cache: HTTP ${res.status}`);
    } catch (err) {
      console.warn(`Could not revalidate the site cache (${err.message}). Edit/save any journal in the admin to refresh.`);
    }
  }
}
process.exit(failures ? 1 : 0);
