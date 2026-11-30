"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { setSmoothScroller } from "../lib/smoothScroll";

export default function LocomotiveScrollProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    // App Router leaves scroll where it was after Lenis takes over the window.
    // Reset to top before re-initializing so each route starts at the hero.
    window.scrollTo(0, 0);

    let instance: {
      destroy: () => void;
      scrollTo: (target: number, options?: { duration?: number }) => void;
    } | null = null;
    let cancelled = false;

    (async () => {
      const { default: LocomotiveScroll } = await import("locomotive-scroll");
      if (cancelled) return;
      instance = new LocomotiveScroll({
        lenisOptions: {
          wrapper: window,
          content: document.documentElement,
          lerp: 0.1,
          duration: 1.2,
          smoothWheel: true,
        },
      }) as unknown as {
        destroy: () => void;
        scrollTo: (target: number, options?: { duration?: number }) => void;
      };
      setSmoothScroller(instance);
    })();

    return () => {
      cancelled = true;
      setSmoothScroller(null);
      instance?.destroy();
    };
  }, [pathname]);

  return (
    <div ref={containerRef} data-scroll-container>
      {children}
    </div>
  );
}
