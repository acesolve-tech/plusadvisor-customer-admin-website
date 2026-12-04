// Restore in-article journal images that still point at the old WordPress
// site (https://www.plusadvisor.co.id/wp-content/uploads/...), using the local
// backup in old-wordpress-backup/wp-content/.
//
// For every journal (English content + translations):
//   1. find <img> tags whose src is an old WordPress upload
//   2. convert the local backup file to WebP (same settings as the admin editor)
//   3. upload it to Firebase Storage at journal/legacy/<slug>/<name>.webp
//   4. replace the src with the new download URL and drop srcset/sizes
//      (those list old-site resized copies that no longer exist)
//
// Dry run (default) changes nothing and writes the plan to
// old-wordpress-backup/data/image-map.json.
//
//   npm run restore:journal-images
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=... npm run restore:journal-images -- --apply
//
// The storage and Firestore rules only allow writes from a signed-in
// admin/article_manager, hence the login.

import { readFile, writeFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve, basename, extname } from "node:path";
import sharp from "sharp";
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  collection,
  doc,
  getDocs,
  getFirestore,
  updateDoc,
} from "firebase/firestore";
import { getDownloadURL, getStorage, ref, uploadBytes } from "firebase/storage";

const __dirname = dirname(fileURLToPath(import.meta.url));
const BACKUP_DIR = resolve(__dirname, "..", "old-wordpress-backup");
const REPORT_PATH = resolve(BACKUP_DIR, "data", "image-map.json");

const OLD_UPLOADS = /https?:\/\/(?:www\.)?plusadvisor\.co\.id\/wp-content\/(uploads\/[^"'\s?#]+)/;
const IMG_TAG = /<img\b[^>]*>/gi;
const WEBP_QUALITY = 85; // matches app/admin/lib/storage.ts (0.85)
const MAX_DIMENSION = 3840;
const CACHE_CONTROL = "public, max-age=31536000, immutable";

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
const storage = getStorage(app);

if (apply) {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.error("--apply needs ADMIN_EMAIL and ADMIN_PASSWORD (an admin or article_manager account).");
    process.exit(1);
  }
  await signInWithEmailAndPassword(getAuth(app), ADMIN_EMAIL, ADMIN_PASSWORD);
  console.log(`Signed in as ${ADMIN_EMAIL}`);
}

const exists = (p) => access(p).then(() => true, () => false);
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i"))?.[1];
const dropAttr = (tag, name) => tag.replace(new RegExp(`\\s${name}\\s*=\\s*"[^"]*"`, "gi"), "");
const setSrc = (tag, url) => tag.replace(/(\ssrc\s*=\s*")[^"]*(")/i, `$1${url}$2`);
const decode = (s) => s.replace(/&amp;/g, "&");

// One upload per (slug, old file) even if it appears in several locales.
const uploaded = new Map();

async function uploadFor(slug, relPath) {
  const key = `${slug}|${relPath}`;
  if (uploaded.has(key)) return uploaded.get(key);
  const local = resolve(BACKUP_DIR, "wp-content", relPath);
  const name = basename(relPath, extname(relPath)).toLowerCase().replace(/[^a-z0-9._-]/g, "-");
  const storagePath = `journal/legacy/${slug}/${name}.webp`;
  let url = null;
  if (apply) {
    const buf = await sharp(local)
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    const r = ref(storage, storagePath);
    await uploadBytes(r, buf, { contentType: "image/webp", cacheControl: CACHE_CONTROL });
    url = await getDownloadURL(r);
  }
  const result = { storagePath, url };
  uploaded.set(key, result);
  return result;
}

async function rewrite(html, slug, entries, locale) {
  if (!html) return { html, changed: false };
  let changed = false;
  let out = "";
  let last = 0;
  for (const m of html.matchAll(IMG_TAG)) {
    const tag = m[0];
    const src = decode(attr(tag, "src") ?? "");
    const hit = src.match(OLD_UPLOADS);
    if (!hit) continue;
    const relPath = decodeURIComponent(hit[1]);
    const local = resolve(BACKUP_DIR, "wp-content", relPath);
    const entry = { locale, oldUrl: src, localFile: local, storagePath: null, newUrl: null, status: "" };
    if (!(await exists(local))) {
      entry.status = "missing-local-file";
    } else {
      const up = await uploadFor(slug, relPath);
      entry.storagePath = up.storagePath;
      entry.newUrl = up.url;
      entry.status = apply ? "uploaded" : "planned";
      if (apply) {
        let next = setSrc(dropAttr(dropAttr(tag, "srcset"), "sizes"), up.url);
        next = next.replace(/\sclass="([^"]*)"/i, (_, c) => ` class="${c.replace(/\bwp-image-\d+\b/g, "").trim()}"`);
        out += html.slice(last, m.index) + next;
        last = m.index + tag.length;
        changed = true;
      }
    }
    entries.push(entry);
  }
  return { html: changed ? out + html.slice(last) : html, changed };
}

const snap = await getDocs(collection(db, "journals"));
const report = [];
let journalsChanged = 0;
let imagesDone = 0;
let failures = 0;

for (const d of snap.docs) {
  const data = d.data();
  const slug = data.slug || d.id;
  const entries = [];
  const update = {};
  try {
    const en = await rewrite(data.content, slug, entries, "en");
    if (en.changed) update.content = en.html;
    for (const [loc, fields] of Object.entries(data.translations ?? {})) {
      const t = await rewrite(fields?.content, slug, entries, loc);
      if (t.changed) update[`translations.${loc}.content`] = t.html;
    }
    if (!entries.length) continue;
    if (apply && Object.keys(update).length) {
      await updateDoc(doc(db, "journals", d.id), update);
      journalsChanged++;
    }
    imagesDone += entries.filter((e) => e.status !== "missing-local-file").length;
    console.log(`${apply ? "✓" : "•"} ${slug}  (${entries.length} image${entries.length > 1 ? "s" : ""})`);
    for (const e of entries) console.log(`    [${e.locale}] ${basename(e.oldUrl)} → ${e.storagePath ?? e.status}`);
  } catch (err) {
    failures++;
    console.error(`✗ ${slug}: ${err.message ?? err}`);
    entries.forEach((e) => { if (e.status === "planned" || e.status === "") e.status = `error: ${err.message ?? err}`; });
  }
  report.push({ docId: d.id, slug, title: data.title, images: entries });
}

await writeFile(REPORT_PATH, JSON.stringify(report, null, 2));
console.log(
  `\n${apply ? "Applied" : "Dry run"}: ${report.length} journals with old images, ` +
    `${imagesDone} image references${apply ? ` restored, ${journalsChanged} journals updated` : " to restore"}, ` +
    `${failures} failures.\nMap written to ${REPORT_PATH}`,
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
