import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Hero from "../../components/stories/Hero";
import OurStory from "../../components/stories/OurStory";
import VisionMission from "../../components/stories/VisionMission";
import OurValues from "../../components/stories/OurValues";
import WhistleBlower from "../../components/WhistleBlower";
import { hasLocale } from "../dictionaries";
import { getTrialDictionary } from "../../lib/vps-content";
import { buildPageMetadata } from "../../lib/seo";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/stories">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const { stories } = await getTrialDictionary(lang, "stories");
  return buildPageMetadata({
    locale: lang,
    path: "/stories",
    title: stories.meta.title,
    description: stories.meta.description,
    keywords: stories.meta.keywords,
    ogImage: stories.meta.ogImage,
  });
}

export default async function Stories({ params }: PageProps<"/[lang]/stories">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { stories, whistleBlower } = await getTrialDictionary(lang, "stories");

  return (
    <>
      <Hero dict={stories.hero} />
      <OurStory dict={stories.ourStory} />
      <VisionMission dict={stories.visionMission} />
      <OurValues dict={stories.ourValues} />
      <WhistleBlower dict={whistleBlower} />
    </>
  );
}
