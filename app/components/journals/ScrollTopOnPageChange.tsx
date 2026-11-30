"use client";

import { useEffect, useRef } from "react";
import { smoothScrollTo } from "../../lib/smoothScroll";

// Pagination only changes `?page=`, not the pathname, so neither Next.js nor
// LocomotiveScrollProvider resets the scroll. A pager click queues a scroll
// request (module-level, so it survives the grid re-mounting on navigation);
// once the new page renders we smooth-scroll to the top of the grid section,
// keeping its content clear of the fixed header.
const GAP_BELOW_HEADER = 16;

let pendingGridScroll = false;

export function requestGridScroll() {
  pendingGridScroll = true;
}

export default function ScrollTopOnPageChange({ page }: { page: number }) {
  const markerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!pendingGridScroll) return;
    pendingGridScroll = false;

    const section = markerRef.current?.parentElement;
    if (!section) return;

    const sectionTop = section.getBoundingClientRect().top + window.scrollY;
    const paddingTop = parseFloat(getComputedStyle(section).paddingTop) || 0;
    const headerHeight =
      document.querySelector("header")?.getBoundingClientRect().height ?? 0;

    const target = Math.max(
      0,
      sectionTop + paddingTop - headerHeight - GAP_BELOW_HEADER,
    );
    smoothScrollTo(target);
  }, [page]);

  return <span ref={markerRef} aria-hidden="true" className="hidden" />;
}
