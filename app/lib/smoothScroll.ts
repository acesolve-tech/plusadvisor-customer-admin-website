// Shared access to the site's Locomotive (Lenis) smooth scroller, so client
// components can animate scrolling through it instead of fighting it with
// native window.scrollTo.

type Scroller = {
  scrollTo: (
    target: number,
    options?: { duration?: number; offset?: number; immediate?: boolean },
  ) => void;
};

let scroller: Scroller | null = null;

export function setSmoothScroller(instance: Scroller | null) {
  scroller = instance;
}

export function smoothScrollTo(top: number, duration = 1.2) {
  if (scroller) {
    scroller.scrollTo(top, { duration });
  } else {
    window.scrollTo({ top, left: 0, behavior: "smooth" });
  }
}
