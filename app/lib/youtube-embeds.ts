// Turns a YouTube link that sits on its own line in an article body into an
// embedded player. Writers just paste the URL in the editor; links inside a
// sentence, or with custom link text, are left as ordinary links.

// A paragraph whose only content is one link (optionally padded with <br>s).
const LINK_ONLY_PARAGRAPH_RE =
  /<p\b[^>]*>\s*(?:<br\s*\/?>\s*)*<a\b[^>]*?\shref="([^"]+)"[^>]*>([^<]*)<\/a>\s*(?:<br\s*\/?>\s*)*<\/p>/gi;

const YOUTUBE_TEXT_RE = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

// "90", "90s", "1m30s", "1h2m3s" -> seconds
function parseStart(value: string | null): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const m = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export function parseYouTubeUrl(raw: string): { id: string; start: number } | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(?:www\.|m\.)/, "");
  let id: string | null = null;

  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") {
      id = url.searchParams.get("v");
    } else {
      const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/);
      id = m?.[1] ?? null;
    }
  }

  if (!id || !VIDEO_ID_RE.test(id)) return null;
  return { id, start: parseStart(url.searchParams.get("t") ?? url.searchParams.get("start")) };
}

export function embedYouTubeLinks(html: string): string {
  return html.replace(LINK_ONLY_PARAGRAPH_RE, (match, href: string, text: string) => {
    // Only bare pasted URLs; a link labelled "Watch here" stays a link.
    if (!YOUTUBE_TEXT_RE.test(decodeEntities(text))) return match;
    const video = parseYouTubeUrl(decodeEntities(href));
    if (!video) return match;
    const src =
      `https://www.youtube-nocookie.com/embed/${video.id}` +
      (video.start ? `?start=${video.start}` : "");
    return (
      `<div class="video-embed"><iframe src="${src}" title="YouTube video" ` +
      `loading="lazy" referrerpolicy="strict-origin-when-cross-origin" ` +
      `allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" ` +
      `allowfullscreen></iframe></div>`
    );
  });
}
