"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { Locale } from "../[lang]/dictionaries";
import ScrollReveal from "./ScrollReveal";
import Parallax from "./Parallax";

// not-found.tsx receives no params, so the locale is read on the client.
const COPY: Record<
  Locale,
  { title: string; body: string; cta: string; meta: string }
> = {
  en: {
    title: "Page Not Found",
    body: "The page you are looking for may have been moved, renamed, or no longer exists.",
    cta: "Back to Home",
    meta: "Page Not Found",
  },
  id: {
    title: "Halaman Tidak Ditemukan",
    body: "Halaman yang Anda cari mungkin telah dipindahkan, diganti namanya, atau sudah tidak tersedia.",
    cta: "Kembali ke Beranda",
    meta: "Halaman Tidak Ditemukan",
  },
  zh: {
    title: "页面未找到",
    body: "您要查找的页面可能已被移动、重命名或已不存在。",
    cta: "返回首页",
    meta: "页面未找到",
  },
};

function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "id" || value === "zh";
}

export default function NotFoundContent() {
  const params = useParams<{ lang?: string }>();
  const lang: Locale = isLocale(params?.lang) ? params.lang : "en";
  const t = COPY[lang];

  return (
    <section
      data-scroll-section
      className="relative min-h-screen overflow-hidden bg-white flex items-center justify-center px-5 sm:px-10 xl:px-20 py-32"
    >
      <title>{`404 — ${t.meta}`}</title>
      <meta name="robots" content="noindex" />

      <div className="relative z-10 flex flex-col items-center text-center max-w-2xl">
        <ScrollReveal
          as="p"
          variant="fade-up"
          delay={100}
          duration={1800}
          className="font-catalog font-bold text-[88px] sm:text-[110px] md:text-[140px] lg:text-[160px] xl:text-[180px] leading-[0.8] tracking-[0.15em] text-gold"
        >
          404
        </ScrollReveal>

        <ScrollReveal
          as="h1"
          variant="fade-up"
          delay={300}
          duration={1800}
          className="mt-4 md:mt-5 font-catalog font-normal text-[24px] sm:text-[28px] md:text-[34px] lg:text-[38px] xl:text-[42px] leading-tight tracking-widest text-navy"
        >
          {t.title}
        </ScrollReveal>

        <ScrollReveal
          as="p"
          variant="fade-up"
          delay={500}
          duration={1600}
          className="mt-2 max-w-lg font-raleway font-normal text-[13px] sm:text-[14px] md:text-[16px] lg:text-[18px] leading-snug tracking-widest text-navy/80"
        >
          {t.body}
        </ScrollReveal>

        <ScrollReveal
          variant="fade-up"
          delay={700}
          duration={1600}
          className="mt-5 md:mt-6"
        >
          <Link
            href={`/${lang}`}
            className="inline-flex justify-center items-center rounded-[15px] bg-gold border border-gold h-11 md:h-12 px-8 md:px-10 font-saira font-normal text-[15px] md:text-[17px] lg:text-[18px] leading-none tracking-normal text-white transition-colors duration-300 ease-in-out hover:bg-navy hover:border-navy"
          >
            {t.cta}
          </Link>
        </ScrollReveal>
      </div>

      <ScrollReveal
        variant="fade-up"
        delay={200}
        duration={1800}
        className="absolute inset-x-0 bottom-0 h-[min(22.22vw,20rem)] pointer-events-none"
      >
        <Parallax
          speed={0.05}
          data-scroll
          className="relative w-full h-full bottom-[-10%]"
        >
          <Image
            src="/journals/blue-wave-sand.png"
            alt=""
            fill
            sizes="100vw"
            className="pointer-events-none object-cover object-top opacity-40"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[-10%] bg-linear-to-b from-white to-transparent" />
        </Parallax>
      </ScrollReveal>

      {/* Lily sits above the mountain strip (so its white fade can't cut it)
          and below the text. No parallax, so it never shifts out of frame. */}
      <ScrollReveal
        variant="fade-in"
        delay={200}
        duration={1800}
        aria-hidden="true"
        className="pointer-events-none absolute z-5 inset-0 flex items-center justify-center"
      >
        <div className="relative w-[min(90vw,640px)] aspect-square">
          <Image
            src="/journals/lily.png"
            alt=""
            fill
            sizes="(min-width: 768px) 640px, 90vw"
            className="object-contain opacity-15"
          />
        </div>
      </ScrollReveal>
    </section>
  );
}
