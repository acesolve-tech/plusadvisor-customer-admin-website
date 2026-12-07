"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Locale } from "../../[lang]/dictionaries";
import { DEFAULT_SORT, type SortKey } from "./journalSort";

const OPTION_LABELS: Record<SortKey, Record<Locale, string>> = {
  latest: { en: "Latest Journal", id: "Jurnal Terbaru", zh: "最新期刊" },
  oldest: { en: "Oldest Journal", id: "Jurnal Terlama", zh: "最早期刊" },
  az: { en: "Title A → Z", id: "Judul A → Z", zh: "标题 A → Z" },
  za: { en: "Title Z → A", id: "Judul Z → A", zh: "标题 Z → A" },
};

const SECTION_LABELS: Record<"sort" | "year", Record<Locale, string>> = {
  sort: { en: "Sort By", id: "Urutkan", zh: "排序" },
  year: { en: "Year", id: "Tahun", zh: "年份" },
};

const ALL_YEARS_LABEL: Record<Locale, string> = {
  en: "All Years",
  id: "Semua Tahun",
  zh: "全部年份",
};

type Props = {
  lang: Locale;
  currentSort: SortKey;
  currentYear: number | null;
  years: number[];
  line1: string;
  line2: string;
};

export default function JournalsFilter({
  lang,
  currentSort,
  currentYear,
  years,
  line1,
  line2,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [yearOpen, setYearOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const yearPanelRef = useRef<HTMLDivElement>(null);
  const graceCleanupRef = useRef<(() => void) | null>(null);

  function clearGrace() {
    graceCleanupRef.current?.();
    graceCleanupRef.current = null;
  }

  useEffect(() => clearGrace, []);

  function onYearPointerEnter(e: React.PointerEvent) {
    if (e.pointerType !== "mouse") return;
    clearGrace();
    setYearOpen(true);
  }

  // "Safe triangle": when the cursor leaves the Year row heading diagonally
  // toward the flyout, keep the submenu open as long as it stays inside the
  // triangle between the exit point and the flyout's left edge.
  function onYearPointerLeave(e: React.PointerEvent) {
    if (e.pointerType !== "mouse") return;
    clearGrace();
    const panel = yearPanelRef.current;
    const rect = panel?.getBoundingClientRect();
    // No flyout, or it's not to the right (mobile inline layout): close now.
    if (!rect || rect.left < e.clientX) {
      setYearOpen(false);
      return;
    }
    const ax = e.clientX - 4;
    const ay = e.clientY;
    const bx = rect.left;
    const by = rect.top - 8;
    const cx = rect.left;
    const cy = rect.bottom + 8;
    const sign = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
      (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
    const inTriangle = (x: number, y: number) => {
      const d1 = sign(x, y, ax, ay, bx, by);
      const d2 = sign(x, y, bx, by, cx, cy);
      const d3 = sign(x, y, cx, cy, ax, ay);
      const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
      const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
      return !(hasNeg && hasPos);
    };

    const close = () => {
      clearGrace();
      setYearOpen(false);
    };
    // If the cursor rests in the triangle (user is aiming at a Sort item, not
    // the flyout), give up after a short pause.
    let timer = window.setTimeout(close, 300);
    const onMove = (ev: PointerEvent) => {
      if (!inTriangle(ev.clientX, ev.clientY)) return close();
      window.clearTimeout(timer);
      timer = window.setTimeout(close, 300);
    };
    document.addEventListener("pointermove", onMove);
    graceCleanupRef.current = () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointermove", onMove);
    };
  }

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function navigate(update: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    update(params);
    params.delete("page");
    const qs = params.toString();
    router.push(`/${lang}/journals${qs ? `?${qs}` : ""}`, { scroll: false });
    setOpen(false);
  }

  function selectSort(sort: SortKey) {
    navigate((params) => {
      if (sort === DEFAULT_SORT) params.delete("sort");
      else params.set("sort", sort);
    });
  }

  function selectYear(year: number | null) {
    navigate((params) => {
      if (year === null) params.delete("year");
      else params.set("year", String(year));
    });
  }

  const itemClass = (isActive: boolean) =>
    `w-full text-left px-5 py-2.5 font-catalog text-[14px] md:text-[15px] tracking-widest transition-colors cursor-pointer ${
      isActive
        ? "text-gold bg-gold/10 font-bold"
        : "text-navy hover:bg-gold/5 hover:text-gold"
    }`;
  const headingClass =
    "px-5 pt-2 pb-1 font-catalog text-[11px] md:text-[12px] uppercase tracking-[0.2em] text-navy/50";

  return (
    <div ref={ref} className="relative w-fit">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          clearGrace();
          setYearOpen(false);
          setOpen((o) => !o);
        }}
        className="flex items-center gap-3 cursor-pointer transition-opacity duration-300 hover:opacity-80"
      >
        <div className="size-14 md:size-16 lg:size-18 rounded-full bg-gold flex items-center justify-center shrink-0">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="white"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="w-8 h-8 md:w-9 md:h-9 lg:w-10 lg:h-10 overflow-visible"
          >
            <line x1="0" y1="4" x2="24" y2="4" />
            <line x1="5" y1="12" x2="19" y2="12" />
            <line x1="8" y1="20" x2="16" y2="20" />
          </svg>
        </div>
        <p className="text-left font-catalog font-bold text-[16px] sm:text-[17px] md:text-[19px] lg:text-[20px] xl:text-[22px] leading-[1.4] tracking-[0.15em] text-gold">
          {line1}
          <br />
          {line2}
        </p>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute z-30 left-0 top-full mt-3 min-w-64 max-md:max-h-[70vh] max-md:overflow-y-auto rounded-xl bg-white shadow-[0px_8px_24px_0px_#00000026] border border-gold/20 py-2"
        >
          {years.length > 0 && (
            <div
              className="relative mb-2 pb-2 border-b border-gold/20"
              onPointerEnter={onYearPointerEnter}
              onPointerLeave={onYearPointerLeave}
            >
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={yearOpen}
                onClick={() => setYearOpen((o) => !o)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") setYearOpen(true);
                  if (e.key === "ArrowLeft") setYearOpen(false);
                }}
                className={`flex items-center justify-between gap-3 ${itemClass(
                  yearOpen || currentYear !== null,
                )}`}
              >
                <span>
                  {SECTION_LABELS.year[lang]}
                  {currentYear !== null && (
                    <span className="ml-2 text-navy/50 font-normal">
                      {currentYear}
                    </span>
                  )}
                </span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                    yearOpen ? "rotate-90 md:rotate-0" : ""
                  }`}
                >
                  <polyline points="9 6 15 12 9 18" />
                </svg>
              </button>

              {yearOpen && (
                // Desktop: flyout to the right of the "Year" row (pl-2 is a
                // transparent hover bridge so the pointer can cross the gap).
                // Mobile: no hover, so it expands inline below the row.
                <div className="md:absolute md:left-full md:top-0 md:pl-2 md:z-40">
                  <div
                    ref={yearPanelRef}
                    role="menu"
                    aria-label={SECTION_LABELS.year[lang]}
                    className="md:min-w-40 md:max-h-[60vh] md:overflow-y-auto md:rounded-xl md:bg-white md:shadow-[0px_8px_24px_0px_#00000026] md:border md:border-gold/20 md:py-2 max-md:pl-4"
                  >
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={currentYear === null}
                      onClick={() => selectYear(null)}
                      className={itemClass(currentYear === null)}
                    >
                      {ALL_YEARS_LABEL[lang]}
                    </button>
                    {years.map((y) => {
                      const isActive = currentYear === y;
                      return (
                        <button
                          key={y}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isActive}
                          onClick={() => selectYear(y)}
                          className={itemClass(isActive)}
                        >
                          {y}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div role="group" aria-label={SECTION_LABELS.sort[lang]}>
            <p aria-hidden="true" className={headingClass}>
              {SECTION_LABELS.sort[lang]}
            </p>
            {(Object.keys(OPTION_LABELS) as SortKey[]).map((key) => {
              const isActive = currentSort === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  onClick={() => selectSort(key)}
                  className={itemClass(isActive)}
                >
                  {OPTION_LABELS[key][lang]}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
