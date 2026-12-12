import type { NextConfig } from "next";
import legacySlugs from "./app/lib/legacy-slugs.json";

// The old WordPress site (same domain) was in Indonesian, so its URLs land on
// the /id pages. Permanent redirects pass the old pages' Google ranking and
// backlinks on to the new URLs.
const LEGACY_LOCALE = "id";

const nextConfig: NextConfig = {
  experimental: {
    // Admin saves (site content, articles) go through server actions. They're
    // well under 1 MB today; this leaves room for long articles.
    serverActions: { bodySizeLimit: "5mb" },
  },
  async redirects() {
    const renamed = Object.entries(legacySlugs).flatMap(([from, to]) => [
      { source: `/blog/${from}`, destination: `/${LEGACY_LOCALE}/journals/${to}`, permanent: true },
      { source: `/:lang(en|id|zh)/blog/${from}`, destination: `/:lang/journals/${to}`, permanent: true },
    ]);
    return [
      ...renamed,
      // The proxy prefixed old links with a locale (/en/blog/...) before these
      // redirects existed, so those URLs are out there too.
      { source: "/:lang(en|id|zh)/blog", destination: "/:lang/journals", permanent: true },
      { source: "/:lang(en|id|zh)/blog/:kind(category|tag|author|page)/:rest*", destination: "/:lang/journals", permanent: true },
      { source: "/:lang(en|id|zh)/blog/:slug", destination: "/:lang/journals/:slug", permanent: true },
      { source: "/:lang(en|id|zh)/layanan", destination: "/:lang/office", permanent: true },
      { source: "/:lang(en|id|zh)/kontak", destination: "/:lang/contact", permanent: true },
      { source: "/blog", destination: `/${LEGACY_LOCALE}/journals`, permanent: true },
      { source: "/blog/:kind(category|tag|author|page)/:rest*", destination: `/${LEGACY_LOCALE}/journals`, permanent: true },
      { source: "/blog/:slug", destination: `/${LEGACY_LOCALE}/journals/:slug`, permanent: true },
      { source: "/layanan", destination: `/${LEGACY_LOCALE}/office`, permanent: true },
      { source: "/kontak", destination: `/${LEGACY_LOCALE}/contact`, permanent: true },
    ];
  },
  images: {
    // Keep optimized images cached for 31 days instead of the 4-hour default.
    // Uploaded images get unique, timestamped names, so a new upload never
    // collides with a stale cache entry.
    minimumCacheTTL: 2678400,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "www.plusadvisor.co.id",
        pathname: "/wp-content/**",
      },
      {
        protocol: "https",
        hostname: "lh7-rt.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "firebasestorage.googleapis.com",
      },
    ],
  },
  async headers() {
    return [
      {
        // Media in /public (videos, posters, images). Fresh for 7 days, then
        // served from cache while revalidating in the background for 30 more,
        // so a replaced file still shows up within a week.
        source: "/:all*(mp4|webm|webp|png|jpg|jpeg|svg|avif)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=2592000",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
