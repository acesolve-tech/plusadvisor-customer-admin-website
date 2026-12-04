import Image from "next/image";
import type { JournalsHeroDict } from "../../[lang]/dictionaries";
import ScrollReveal from "../ScrollReveal";
import Parallax from "../Parallax";

type Props = { dict: JournalsHeroDict };

export default function Hero({ dict }: Props) {
  return (
    <section
      data-scroll-section
      className="relative h-full py-24 md:h-screen overflow-hidden bg-white md:py-0 flex flex-col-reverse lg:flex-row justify-center items-center px-5 sm:px-10 xl:px-20"
    >
      <div className="relative z-10 flex flex-col max-w-xl">
        <ScrollReveal
          as="h1"
          variant="fade-up"
          delay={300}
          duration={1800}
          className="font-catalog font-normal text-[26px] sm:text-[32px] md:text-[38px] lg:text-[42px] xl:text-[48px] leading-normal tracking-widest text-gold"
        >
          {dict.title}
        </ScrollReveal>

        <ScrollReveal
          as="p"
          variant="fade-up"
          delay={600}
          duration={1600}
          className="mt-4 md:mt-5 lg:mt-6 max-w-lg font-raleway font-normal text-[12px] sm:text-[14px] md:text-[16px] lg:text-[18px] xl:text-[20px] leading-normal tracking-widest text-navy"
        >
          {dict.body}
        </ScrollReveal>
      </div>

      <div className="relative aspect-square h-64 sm:h-80 md:h-96 lg:h-[calc(100%-200px)] max-h-[85vw] lg:max-h-none mx-auto lg:mx-0 shrink-0 z-10">
        <ScrollReveal
          variant="fade-up"
          delay={200}
          duration={1800}
          className="absolute inset-0 flex items-center justify-center"
        >
          <Parallax speed={0.06} data-scroll className="relative w-full h-full">
            <Image
              src="/journals/lily.png"
              alt=""
              fill
              sizes="(min-width: 1024px) 500px, 90vw"
              className="object-contain opacity-50 scale-150"
            />
          </Parallax>
        </ScrollReveal>

        <ScrollReveal
          variant="fade-in"
          delay={200}
          duration={1800}
          className="block absolute top-[20%] left-[6%] w-1/5 aspect-square pointer-events-none z-10"
        >
          <Parallax
            speed={-0.06}
            data-scroll
            className="relative w-full h-full"
          >
            <Image
              src="/home/line-ball.svg"
              alt=""
              fill
              sizes="(min-width: 1024px) 100px, 80px"
              className="object-contain"
            />
          </Parallax>
        </ScrollReveal>

        <ScrollReveal
          variant="fade-right"
          delay={0}
          duration={1600}
          distance={60}
          className="bg-white absolute top-[10%] right-[10%] w-1/4 aspect-square rounded-full overflow-hidden"
        >
          <Parallax speed={0.05} data-scroll className="relative w-full h-full">
            <Image
              src="/shared/quote-ellipse-large.webp"
              alt=""
              fill
              sizes="(min-width: 1024px) 220px, 160px"
              className="object-cover -rotate-60"
            />
          </Parallax>
        </ScrollReveal>

        <ScrollReveal
          variant="zoom-in"
          delay={400}
          duration={1600}
          className="absolute bottom-[10%] left-[17%] w-1/5 aspect-square"
        >
          <Parallax
            speed={-0.05}
            data-scroll
            className="relative w-full h-full bg-white rounded-full overflow-hidden"
          >
            <Image
              src="/shared/family-legacy-ellipse.webp"
              alt=""
              fill
              sizes="(min-width: 1280px) 128px, 96px"
              className="object-cover opacity-70"
            />
          </Parallax>
        </ScrollReveal>
      </div>

      <ScrollReveal
        variant="fade-up"
        delay={200}
        duration={1800}
        className="absolute inset-x-0 bottom-0 h-[min(22.22vw,20rem)] pointer-events-none"
      >
        {/* Height is set explicitly (9:2 of the viewport, capped at 20rem) rather
            than via aspect-ratio + max-height: some browsers (notably Safari)
            shrink the width to honour that combo, leaving the wave boxed in. */}
        {/* No overflow-hidden here: the parallax lift must never clip the top of
            the wave. The section's own overflow-hidden clips the bottom. */}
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
            className="pointer-events-none object-cover object-top"
          />
          {/* Moves with the image so its top edge always stays faded to white */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[-10%] bg-linear-to-b from-white to-transparent" />
        </Parallax>
      </ScrollReveal>
    </section>
  );
}
