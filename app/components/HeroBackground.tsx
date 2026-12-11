"use client";

import { useEffect, useRef, useState } from "react";

const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv)(\?.*)?$/i;

type Props = {
  src: string;
  fallback: string;
  ariaLabel?: string;
};

// Each bundled hero video ships with a 720p mobile version and a poster frame
// next to it: /x/hero-video.mp4 → /x/hero-video-720.mp4 and
// /x/hero-video-poster.webp.
function localVariants(path: string) {
  const base = path.replace(/\.mp4$/i, "");
  return { mobile: `${base}-720.mp4`, poster: `${base}-poster.webp` };
}

// Bundled videos only: uploaded ones (/uploads/...) have no 720p or poster file.
const isLocalMp4 = (path: string) =>
  path.startsWith("/") && !path.startsWith("/uploads/") && /\.mp4$/i.test(path);

const mediaClassName =
  "block w-full h-auto md:h-[calc(100vh-5rem)] xl:h-[calc(100vh-6rem)] md:object-cover";

// Run `fn` once the page has finished loading and the browser is idle, so the
// multi-MB hero video doesn't compete with the images, fonts and JS the page
// needs first.
function afterPageLoad(fn: () => void) {
  let idleId: number | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if ("requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(fn, { timeout: 1500 });
    } else {
      timeoutId = setTimeout(fn, 200);
    }
  };
  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule, { once: true });
  return () => {
    window.removeEventListener("load", schedule);
    if (idleId !== undefined) window.cancelIdleCallback(idleId);
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  };
}

function HeroVideo({ media, fallback, ariaLabel }: { media: string; fallback: string; ariaLabel?: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  // The poster always comes from the bundled fallback: the admin-uploaded
  // videos are the same footage, so its first frame is shown instantly while
  // the real video loads.
  const poster = isLocalMp4(fallback) ? localVariants(fallback).poster : undefined;
  const mobile = isLocalMp4(media) ? localVariants(media).mobile : undefined;

  useEffect(() => afterPageLoad(() => setShouldLoad(true)), [media]);

  useEffect(() => {
    if (!shouldLoad) return;
    const video = videoRef.current;
    if (!video) return;
    video.load();
    video.play().catch(() => {
      // Autoplay can be refused (e.g. data-saver); the poster stays visible.
    });
  }, [shouldLoad, media]);

  return (
    <video
      ref={videoRef}
      autoPlay
      loop
      muted
      playsInline
      preload="none"
      poster={poster}
      aria-label={ariaLabel}
      className={mediaClassName}
    >
      {shouldLoad && mobile && (
        <source src={mobile} type="video/mp4" media="(max-width: 767px)" />
      )}
      {shouldLoad && <source src={media} type="video/mp4" />}
    </video>
  );
}

export default function HeroBackground({ src, fallback, ariaLabel }: Props) {
  const media = src || fallback;

  if (VIDEO_EXT.test(media)) {
    return <HeroVideo key={media} media={media} fallback={fallback} ariaLabel={ariaLabel} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={media}
      src={media}
      alt={ariaLabel ?? ""}
      fetchPriority="high"
      className={mediaClassName}
    />
  );
}
