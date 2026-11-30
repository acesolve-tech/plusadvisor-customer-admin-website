"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { requestGridScroll } from "./ScrollTopOnPageChange";

// Pagination link that asks the grid to scroll back to its top once the new
// page has rendered.
export default function PagerLink({
  onClick,
  ...props
}: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      scroll={false}
      onClick={(e) => {
        onClick?.(e);
        // Clicking the page you're already on doesn't navigate, so don't queue.
        if (props["aria-current"] !== "page") requestGridScroll();
      }}
    />
  );
}
