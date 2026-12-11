import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Hero from "../../components/about/Hero";
import AboutPlusAdvisor from "../../components/about/AboutPlusAdvisor";
import Leadership from "../../components/about/Leadership";
import AboutHer from "../../components/about/AboutHer";
import MountainQuote from "../../components/about/MountainQuote";
import MindsetPlanning from "../../components/about/MindsetPlanning";
import StarValue from "../../components/about/StarValue";
import IntegrityCompliance from "../../components/about/IntegrityCompliance";
import WhistleBlower from "../../components/WhistleBlower";
import { hasLocale } from "../dictionaries";
import { getTrialDictionary } from "../../lib/vps-content";
import { buildPageMetadata } from "../../lib/seo";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/about">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const { about } = await getTrialDictionary(lang, "about");
  return buildPageMetadata({
    locale: lang,
    path: "/about",
    title: about.meta.title,
    description: about.meta.description,
    keywords: about.meta.keywords,
    ogImage: about.meta.ogImage,
  });
}

export default async function About({ params }: PageProps<"/[lang]/about">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { about, whistleBlower } = await getTrialDictionary(lang, "about");

  return (
    <>
      <Hero dict={about.hero} />
      <AboutPlusAdvisor dict={about.aboutPlusAdvisor} />
      <Leadership dict={about.leadership} />
      <AboutHer dict={about.aboutHer} />
      <MountainQuote dict={about.mountainQuote} />
      <MindsetPlanning dict={about.mindsetPlanning} />
      <StarValue dict={about.starValue} />
      <IntegrityCompliance dict={about.integrityCompliance} />
      <WhistleBlower dict={whistleBlower} />
    </>
  );
}
