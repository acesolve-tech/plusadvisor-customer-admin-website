import { notFound } from "next/navigation";

// Any /{lang}/... URL that doesn't match a real route lands here, so it
// renders app/[lang]/not-found.tsx inside the localized layout (header +
// footer) instead of Next's bare default 404.
export default function CatchAll() {
  notFound();
}
