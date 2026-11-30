import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
