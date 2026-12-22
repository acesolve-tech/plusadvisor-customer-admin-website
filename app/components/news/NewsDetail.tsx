import type { NewsDetailDict, Locale } from "../../[lang]/dictionaries";
import {
  authorLabel,
  formatPublishedDate,
  type BlogPost,
} from "../../lib/posts";
import { embedYouTubeLinks } from "../../lib/youtube-embeds";
import Hero from "./Hero";
import ShareButtons from "./ShareButtons";
import { User } from "lucide-react";

type Props = { dict: NewsDetailDict; lang: Locale; post: BlogPost };

const LOCAL_LABELS: Record<
  Locale,
  { latest: string; eyebrow: string; by: string }
> = {
  en: {
    latest: "Latest Journals",
    eyebrow: "Journals",
    by: "by",
  },
  id: {
    latest: "Jurnal Terbaru",
    eyebrow: "Jurnal",
    by: "oleh",
  },
  zh: {
    latest: "最新期刊",
    eyebrow: "期刊",
    by: "作者",
  },
};

const TABLE_OPEN_RE = /<table\b/gi;
const TABLE_CLOSE_RE = /<\/table>/gi;

function wrapTables(html: string): string {
  return html
    .replace(TABLE_OPEN_RE, '<div class="table-scroll"><table')
    .replace(TABLE_CLOSE_RE, "</table></div>");
}

// Internal links are stored without a locale (e.g. /journals/some-slug) so
// one article body works in every language. Point them at the reader's locale
// here instead of making the proxy redirect each click.
const BARE_INTERNAL_HREF_RE = /(<a\b[^>]*\shref=")\/(?!\/|en(?:[/"?#]|$)|id(?:[/"?#]|$)|zh(?:[/"?#]|$))/gi;

function localizeLinks(html: string, lang: Locale): string {
  return html.replace(BARE_INTERNAL_HREF_RE, `$1/${lang}/`);
}

export default function NewsDetail({ dict, lang, post }: Props) {
  const labels = LOCAL_LABELS[lang];

  return (
    <>
      <Hero
        eyebrow={labels.eyebrow}
        title={post.title}
        image={post.featured_image}
      />

      <section className="bg-[#F5F5F5]">
        <div className="flex flex-col lg:flex-row gap-0 lg:gap-16">
          <article className="order-2 lg:order-1 flex-1 min-w-0 px-5 sm:px-10 xl:px-20 py-10 sm:py-14 lg:py-20">
            <div
              className="article-content font-raleway text-navy"
              dangerouslySetInnerHTML={{
                __html: embedYouTubeLinks(wrapTables(localizeLinks(post.content_html, lang))),
              }}
            />
          </article>

          <aside className="order-1 lg:order-2 bg-white lg:shadow-[0px_4px_4px_0px_#00000040] w-full lg:w-96 xl:w-110 2xl:w-120 shrink-0">
            <div className="lg:sticky lg:top-10 px-5 sm:px-10 lg:px-8 xl:px-10 py-8 sm:py-10 lg:py-16 xl:py-20">
              <h2 className="font-catalog font-bold text-navy text-[20px] md:text-[24px] xl:text-[28px] leading-[1.35] tracking-widest">
                {post.title}
              </h2>
              <ShareButtons
                title={post.title}
                fallbackPath={`/${lang}/journals/${post.slug || post.id}`}
                labels={{
                  whatsappLabel: dict.sidebar.whatsappLabel,
                  copyLabel: dict.sidebar.copyLabel,
                  copiedLabel: dict.sidebar.copiedLabel,
                  emailLabel: dict.sidebar.emailLabel,
                }}
              />
              <p className="mt-8 font-catalog font-normal italic text-gold text-[14px] md:text-[16px] leading-snug tracking-widest">
                {formatPublishedDate(post.date_published, lang)}
              </p>
              <div className="mt-3 flex items-center gap-3">
                <User
                  aria-hidden
                  className="size-6 md:size-7 shrink-0 text-gold rounded-full rounded-gold border p-0.5"
                  strokeWidth={1.5}
                />
                <span className="font-catalog font-normal text-gold text-[14px] md:text-[16px] leading-snug tracking-widest">
                  {labels.by} {authorLabel(post.author)}
                </span>
              </div>

              {/* <h3 className="mt-10 font-catalog font-bold text-[18px] md:text-[20px] tracking-widest text-navy uppercase">
                {labels.latest}
              </h3>
              <div className="mt-6 flex flex-col gap-6">
                {recent.map((r) => (
                  <Link
                    key={r.id}
                    href={`/${lang}/journals/${r.slug || r.id}`}
                    className="group flex gap-4 items-start"
                  >
                    <div className="relative shrink-0 w-24 h-24 rounded-lg overflow-hidden">
                      <Image
                        src={r.featured_image}
                        alt=""
                        fill
                        sizes="96px"
                        className="object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-raleway text-[11px] md:text-[12px] tracking-widest text-navy/60">
                        {formatPublishedDate(r.date_published, lang)}
                      </p>
                      <h4 className="mt-1 font-catalog font-bold text-[14px] md:text-[15px] leading-snug text-navy line-clamp-3 group-hover:text-gold transition-colors">
                        {r.title}
                      </h4>
                    </div>
                  </Link>
                ))}
              </div> */}
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
