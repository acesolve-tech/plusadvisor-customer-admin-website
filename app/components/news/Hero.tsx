import Image from "next/image";
import ScrollReveal from "../ScrollReveal";

type Props = { eyebrow: string; title: string; image: string };

export default function Hero({ eyebrow, title, image }: Props) {
  return (
    <section data-scroll-section className="relative pt-20 xl:pt-24">
      <div className="relative w-full md:h-[calc(100vh-5rem)] xl:h-[calc(100vh-6rem)]">
        <Image
          src={image}
          alt=""
          width={1920}
          height={1080}
          priority
          sizes="100vw"
          className="block w-full h-auto md:absolute md:inset-0 md:h-full md:object-cover"
        />
        <div className="hidden md:block absolute inset-0 bg-linear-to-t from-black/70 via-black/30 to-transparent" />
      </div>

      <div className="relative md:absolute flex flex-col items-start justify-end md:top-20 xl:top-24 md:h-[calc(100vh-5rem)] xl:h-[calc(100vh-6rem)] z-10 w-full bg-navy md:bg-transparent px-5 sm:px-10 xl:px-20 pt-6 md:pt-0 pb-8 md:pb-10 xl:pb-14">
        <ScrollReveal
          as="p"
          variant="fade-up"
          delay={300}
          duration={1600}
          className="mb-2 md:mb-3.5 font-raleway text-[14px] sm:text-[16px] md:text-[18px] xl:text-[24px] font-light leading-normal tracking-widest text-white capitalize"
        >
          {eyebrow}
        </ScrollReveal>

        <ScrollReveal
          as="h1"
          variant="fade-up"
          delay={700}
          duration={1800}
          className="max-w-5xl font-catalog text-[28px] sm:text-[32px] md:text-[36px] lg:text-[40px] xl:text-[48px] font-bold leading-normal tracking-widest text-white"
        >
          {title}
        </ScrollReveal>
      </div>
    </section>
  );
}
