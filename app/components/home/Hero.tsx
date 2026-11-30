import Image from "next/image";
import type { HeroDict } from "../../[lang]/dictionaries";
import ScrollReveal from "../ScrollReveal";
import HeroBackground from "../HeroBackground";

type Props = { dict: HeroDict };

export default function Hero({ dict }: Props) {
  return (
    <section data-scroll-section className="relative pt-20 xl:pt-24">
      <HeroBackground
        src={dict.background ?? ""}
        fallback="/home/hero-video.mp4"
        ariaLabel="Jakarta city skyline"
      />

      <div className="relative md:absolute flex flex-col items-start justify-start md:justify-end md:top-20 xl:top-24 md:h-[calc(100vh-5rem)] xl:h-[calc(100vh-6rem)] z-10 w-full bg-navy md:bg-transparent px-5 sm:px-10 xl:px-20 pt-6 md:pt-0 pb-28 md:pb-10 xl:pb-14">
        <ScrollReveal
          as="p"
          variant="fade-up"
          delay={300}
          duration={1600}
          className="mb-2 md:mb-3.5 font-raleway text-[14px] sm:text-[16px] md:text-[18px] xl:text-[24px] font-light leading-normal tracking-widest text-white"
        >
          {dict.eyebrow}
        </ScrollReveal>

        <ScrollReveal
          as="h1"
          variant="fade-up"
          delay={700}
          duration={1800}
          className="lg:text-nowrap font-catalog text-[28px] sm:text-[32px] md:text-[36px] lg:text-[40px] xl:text-[48px] font-normal leading-normal tracking-widest text-white"
        >
          {dict.titleLine1}
          <br />
          <span className="italic pr-10 sm:pr-20 lg:pr-0 pl-0 lg:pl-[20%] xl:pl-[37%]">
            {dict.titleLine2}
          </span>
        </ScrollReveal>

        <ScrollReveal
          variant="fade-in"
          delay={1500}
          duration={1400}
          className="hidden md:block mt-4 md:mt-6 xl:mt-16"
        >
          <Image
            src="/home/mouse-scroll.svg"
            alt=""
            width={35}
            height={35}
            className="w-4 md:w-5 xl:w-5.5 h-auto"
          />
        </ScrollReveal>
      </div>
    </section>
  );
}
