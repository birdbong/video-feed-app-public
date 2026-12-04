// Turns a pasted link into the metadata a video card needs.
//
// Order of attempts:
//   1. provider oEmbed endpoint (YouTube, Vimeo, TikTok, ...)
//   2. page HTML: oEmbed discovery link, then Open Graph / Twitter card tags
//      (fetched again as a link-preview crawler when the browser version has no tags)
//   3. provider-specific inline player URL, else an iframe from the oEmbed html,
//      else og:video / twitter:player
//   4. a look inside the page itself: JSON-LD VideoObject, iframes pointing at
//      known players, YouTube/Vimeo ids in scripts, <video>/<source> tags, raw
//      .m3u8/.mp4 URLs
// Whatever is missing stays null; the card still saves and opens on the source site.

import { firstIframeSrc, hasScriptTag, meta, oembedDiscoveryUrl, readPageMeta, stripTags, type PageMeta } from "./html";
import { isFrameable, scanPage, type FoundEmbed, type JsonLdVideo } from "./page-scan";
import {
  detectProvider,
  getProvider,
  PLAYABLE_FILE_EXTENSIONS,
  STREAM_FILE_EXTENSIONS,
  type EmbedKind,
  type OEmbedLike,
  type ParsedLink,
  type Provider,
} from "./providers";
import { CRAWLER_USER_AGENT, FetchBlockedError, safeFetch } from "./safe-fetch";
import { fileExtension, InvalidUrlError, normalizeUrl, stripTracking } from "./url";
import { PROVIDER_LABELS } from "@/lib/utils";

export type ResolvedVideo = {
  url: string;
  canonical_url: string;
  provider: string;
  provider_video_id: string | null;
  title: string | null;
  thumbnail_url: string | null;
  author_name: string | null;
  author_url: string | null;
  duration_seconds: number | null;
  embed_url: string | null;
  embed_html: string | null;
  embed_kind: EmbedKind | null;
  embeddable: boolean;
  site_name: string | null;
  description: string | null;
  // True when the page itself may be shown inside an iframe (no X-Frame-Options
  // or frame-ancestors rule against it). Only meaningful when embeddable is false.
  frameable: boolean;
  // How the metadata was found, for the preview UI and debugging.
  sources: string[];
  warnings: string[];
};

type OEmbed = OEmbedLike;

export { InvalidUrlError, FetchBlockedError };

const PROVIDER_NOTES: Record<string, string> = {
  instagram: "Instagram embeds need a Meta developer app, so this card opens on Instagram.",
  facebook: "Facebook embeds need a Meta developer app, so this card opens on Facebook.",
  x: "X embeds are hit or miss. If the player does not load, use the card link.",
};

function absoluteUrl(candidate: string | null | undefined, base: URL): string | null {
  if (!candidate) return null;
  try {
    const u = new URL(candidate, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function looksLikeMediaFile(url: string): boolean {
  try {
    const ext = fileExtension(new URL(url));
    return PLAYABLE_FILE_EXTENSIONS.has(ext) || STREAM_FILE_EXTENSIONS.has(ext);
  } catch {
    return false;
  }
}

function isDashManifest(url: string): boolean {
  try {
    return fileExtension(new URL(url)) === "mpd";
  } catch {
    return false;
  }
}

function cleanTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  const t = stripTags(title).replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 300) : null;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

async function fetchOEmbed(
  endpoint: string,
  warnings: string[],
  map?: (json: unknown) => OEmbed | null,
): Promise<OEmbed | null> {
  try {
    let res = await safeFetch(endpoint, {
      timeoutMs: 6000,
      maxBytes: 300_000,
      headers: { accept: "application/json" },
    });
    if (res.status >= 500) {
      // Metadata APIs hiccup; one more try is usually all it takes.
      await new Promise((r) => setTimeout(r, 600));
      res = await safeFetch(endpoint, { timeoutMs: 6000, maxBytes: 300_000, headers: { accept: "application/json" } });
    }
    if (!res.ok) {
      warnings.push(`oEmbed lookup answered with status ${res.status}.`);
      return null;
    }
    const data = JSON.parse(res.body) as unknown;
    if (!data || typeof data !== "object") return null;
    return map ? map(data) : (data as OEmbed);
  } catch (err) {
    warnings.push(`oEmbed lookup failed: ${(err as Error).message}`);
    return null;
  }
}

type FetchedPage = {
  page: PageMeta;
  // The HTML as a browser would get it, then (when different) as a crawler
  // would; both get scanned for players.
  htmls: string[];
  finalUrl: string;
  // Response headers of the browser-style fetch (frameability check).
  headers: Record<string, string>;
  ok: boolean;
};

const hasOpenGraph = (page: PageMeta) => page.metas.some((m) => /^(og|twitter):/i.test(m.property ?? m.name ?? ""));

async function fetchPage(url: URL, warnings: string[]): Promise<FetchedPage | null> {
  let first: Awaited<ReturnType<typeof safeFetch>> | null = null;
  try {
    first = await safeFetch(url, { timeoutMs: 7000, maxBytes: 1_500_000 });
  } catch (err) {
    warnings.push(`Could not read the page: ${(err as Error).message}`);
  }
  if (first && first.contentType && !/html|xml/i.test(first.contentType)) return null;

  const firstPage = first?.ok && first.body ? readPageMeta(first.body) : null;

  // Sites like Reddit only send Open Graph tags to link-preview crawlers, and some
  // refuse browser-looking requests outright. One more try, as a crawler.
  let second: Awaited<ReturnType<typeof safeFetch>> | null = null;
  if (!first || !first.ok || !firstPage || !hasOpenGraph(firstPage)) {
    try {
      second = await safeFetch(url, {
        timeoutMs: 7000,
        maxBytes: 1_500_000,
        headers: { "user-agent": CRAWLER_USER_AGENT, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8" },
      });
      if (second.contentType && !/html|xml/i.test(second.contentType)) second = null;
    } catch {
      second = null;
    }
  }
  const secondPage = second?.ok && second.body ? readPageMeta(second.body) : null;

  // An error page's title ("504 Gateway Timeout") must not become the card's
  // title, so a page only counts when some fetch of it succeeded.
  if (!(first?.ok && first.body) && !(second?.ok && second.body)) {
    if (first && !first.ok) warnings.push(`The page answered with status ${first.status}.`);
    else if (second && !second.ok) warnings.push(`The page answered with status ${second.status}.`);
    return null;
  }

  const preferSecond = !!secondPage && (!firstPage || (!hasOpenGraph(firstPage) && hasOpenGraph(secondPage)) || !first?.ok);
  const page = (preferSecond ? secondPage : firstPage) ?? secondPage ?? firstPage;
  if (!page) return null;

  const htmls = [first?.ok ? first.body : null, second?.ok ? second.body : null].filter((h): h is string => !!h);
  const base = (preferSecond ? second : first) ?? first ?? second;
  return {
    page,
    htmls: preferSecond ? htmls.reverse() : htmls,
    finalUrl: base?.finalUrl ?? url.toString(),
    headers: (first?.ok ? first.headers : null) ?? second?.headers ?? {},
    ok: true,
  };
}

// Follows short links (vm.tiktok.com, b23.tv, redd.it) to their real address.
async function expandShortLink(url: URL, warnings: string[]): Promise<URL> {
  try {
    const res = await safeFetch(url, { timeoutMs: 6000, skipBody: true });
    const finalUrl = new URL(res.finalUrl);
    return finalUrl;
  } catch (err) {
    warnings.push(`Could not expand the short link: ${(err as Error).message}`);
    return url;
  }
}

// Best effort: YouTube's oEmbed has no duration, but the watch page does.
async function youtubeDuration(videoId: string): Promise<number | null> {
  try {
    const res = await safeFetch(`https://www.youtube.com/watch?v=${videoId}&hl=en`, {
      timeoutMs: 6000,
      maxBytes: 1_200_000,
    });
    const m = res.body.match(/"lengthSeconds":"(\d+)"/) ?? res.body.match(/itemprop="duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/);
    if (!m) return null;
    if (m.length === 2) return Number(m[1]);
    return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  } catch {
    return null;
  }
}

function describeFound(found: FoundEmbed): string {
  const name = found.providerId ? PROVIDER_LABELS[found.providerId] ?? found.providerId : null;
  switch (found.source) {
    case "json-ld":
      return name ? `The card plays the ${name} video this page lists.` : "The card plays the video this page lists.";
    case "provider-iframe":
    case "script":
      return `The card plays the ${name ?? "video"} player embedded on this page.`;
    case "player-iframe":
    case "iframe":
      return `The card shows the player embedded on this page (${hostOf(found.url)}).`;
    case "video-tag":
    case "media-url":
      return /\.m3u8(\?|$)/i.test(found.url)
        ? `The card plays the live stream found on this page (${hostOf(found.url)}). Some streams only allow playback on their own site.`
        : `The card plays the video file found on this page (${hostOf(found.url)}).`;
  }
}

export async function resolveVideoUrl(input: string): Promise<ResolvedVideo> {
  const warnings: string[] = [];
  const sources: string[] = [];

  let url = normalizeUrl(input);
  let provider: Provider = detectProvider(url);

  if (provider.followRedirects?.(url)) {
    url = await expandShortLink(url, warnings);
    provider = detectProvider(url);
  }

  const parsed: ParsedLink | null = provider.parse?.(url) ?? null;
  const cleanUrl = stripTracking(url).toString();
  const canonical = provider.canonical ? provider.canonical(url, parsed) : cleanUrl;

  const result: ResolvedVideo = {
    url: cleanUrl,
    canonical_url: canonical,
    provider: provider.id,
    provider_video_id: parsed?.id ?? null,
    title: null,
    thumbnail_url: null,
    author_name: null,
    author_url: null,
    duration_seconds: null,
    embed_url: null,
    embed_html: null,
    embed_kind: null,
    embeddable: false,
    site_name: null,
    description: null,
    frameable: false,
    sources,
    warnings,
  };

  // Direct media files: nothing to look up.
  if (provider.id === "file") {
    const ext = fileExtension(url);
    result.title = decodeURIComponent(parsed?.id ?? url.pathname.split("/").pop() ?? url.hostname);
    result.site_name = url.hostname.replace(/^www\./, "");
    if (PLAYABLE_FILE_EXTENSIONS.has(ext) || ext === "m3u8") {
      result.embed_url = cleanUrl;
      result.embed_kind = "video";
      result.embeddable = true;
      sources.push("file");
      if (ext === "m3u8") {
        warnings.push("Live streams (.m3u8) play through hls.js. Some streams only allow playback on their own site.");
      }
    } else {
      warnings.push("DASH manifests (.mpd) are not supported inline, so this card opens the link directly.");
    }
    return result;
  }

  // 1. Provider oEmbed (or the provider's own JSON API, mapped to the same shape)
  let oembed: OEmbed | null = null;
  if (provider.oembed) {
    const endpoint = provider.oembed(url);
    if (endpoint) {
      oembed = await fetchOEmbed(endpoint, warnings, provider.oembedMap);
      if (oembed) sources.push(provider.oembedMap ? "api" : "oembed");
    }
  }

  // 2. Page HTML (oEmbed discovery + Open Graph), unless the provider's oEmbed already answered.
  let page: PageMeta | null = null;
  let fetched: FetchedPage | null = null;
  let pageUrl = url;
  const needPage = !oembed || !provider.oembedOnly;
  if (needPage) {
    fetched = await fetchPage(url, warnings);
    if (fetched) {
      page = fetched.page;
      pageUrl = new URL(fetched.finalUrl);
      if (!oembed) {
        const discovered = oembedDiscoveryUrl(page);
        if (discovered) {
          const abs = absoluteUrl(discovered, pageUrl);
          if (abs) {
            oembed = await fetchOEmbed(abs, warnings);
            if (oembed) sources.push("oembed");
          }
        }
      }
      if (page.metas.length || page.title) sources.push("opengraph");
    }
  }

  // Apply oEmbed fields
  if (oembed) {
    result.title = cleanTitle(oembed.title) ?? result.title;
    result.author_name = oembed.author_name?.trim() || null;
    result.author_url = absoluteUrl(oembed.author_url, url);
    result.thumbnail_url = absoluteUrl(oembed.thumbnail_url, url);
    result.site_name = oembed.provider_name?.trim() || null;
    if (typeof oembed.duration === "number" && Number.isFinite(oembed.duration)) {
      result.duration_seconds = Math.round(oembed.duration);
    }
  }

  // X's oEmbed has no title; make one from the post text.
  if (provider.id === "x" && !result.title && oembed?.html) {
    const text = stripTags(oembed.html.replace(/<script[\s\S]*?<\/script>/gi, ""));
    result.title = text ? text.slice(0, 140) : null;
  }

  // Apply Open Graph / Twitter card fields to fill the gaps
  if (page) {
    result.title = result.title ?? cleanTitle(meta(page, "og:title", "twitter:title") ?? page.title);
    result.thumbnail_url = result.thumbnail_url ?? absoluteUrl(meta(page, "og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"), pageUrl);
    result.site_name = result.site_name ?? meta(page, "og:site_name");
    result.description = cleanTitle(meta(page, "og:description", "description", "twitter:description"));
    result.author_name = result.author_name ?? meta(page, "author", "article:author", "twitter:creator");
    const ogDuration = meta(page, "og:video:duration", "video:duration");
    if (result.duration_seconds == null && ogDuration && /^\d+$/.test(ogDuration)) {
      result.duration_seconds = Number(ogDuration);
    }
  }

  // 3. Inline player
  if (provider.embed && parsed) {
    const built = provider.embed(parsed);
    if (built) {
      result.embed_url = built.url;
      result.embed_kind = built.kind;
    }
  }

  if (!result.embed_url && oembed?.html) {
    const iframeSrc = firstIframeSrc(oembed.html);
    if (iframeSrc) {
      result.embed_url = absoluteUrl(iframeSrc, url);
      result.embed_kind = "iframe";
    } else if (hasScriptTag(oembed.html) || oembed.type === "video" || oembed.type === "rich") {
      result.embed_html = oembed.html;
      result.embed_kind = "html";
    }
  }

  if (!result.embed_url && !result.embed_html && page) {
    const ogVideoRaw = absoluteUrl(meta(page, "og:video:secure_url", "og:video:url", "og:video"), pageUrl);
    // DASH manifests are not playable here; ignore them rather than iframing them.
    const ogVideo = ogVideoRaw && !isDashManifest(ogVideoRaw) ? ogVideoRaw : null;
    const ogVideoType = meta(page, "og:video:type")?.toLowerCase() ?? "";
    const twitterPlayer = absoluteUrl(meta(page, "twitter:player"), pageUrl);
    const twitterStream = absoluteUrl(meta(page, "twitter:player:stream"), pageUrl);

    if (ogVideo && (ogVideoType.startsWith("video/") || ogVideoType.includes("mpegurl") || looksLikeMediaFile(ogVideo))) {
      result.embed_url = ogVideo;
      result.embed_kind = "video";
    } else if (ogVideo && (ogVideoType === "text/html" || ogVideoType === "application/x-shockwave-flash" || ogVideoType === "")) {
      // A player page meant to be iframed.
      result.embed_url = ogVideo;
      result.embed_kind = "iframe";
    } else if (twitterPlayer) {
      result.embed_url = twitterPlayer;
      result.embed_kind = "iframe";
    } else if (twitterStream) {
      result.embed_url = twitterStream;
      result.embed_kind = "video";
    }
    if (result.embed_url && result.embed_kind === "iframe" && ogVideoType === "application/x-shockwave-flash") {
      // Flash players are dead; treat as not embeddable.
      result.embed_url = null;
      result.embed_kind = null;
    }
  }

  // 4. Look inside the page for a player the tags did not mention.
  let jsonLd: JsonLdVideo | null = null;
  if (fetched && provider.id !== "instagram" && provider.id !== "facebook") {
    let found: FoundEmbed | null = null;
    for (const html of fetched.htmls) {
      const scan = scanPage(html, pageUrl);
      jsonLd = jsonLd ?? scan.jsonLd;
      if (!found && scan.embeds.length) found = scan.embeds[0];
    }

    if (jsonLd) {
      result.title = result.title ?? cleanTitle(jsonLd.name);
      result.thumbnail_url = result.thumbnail_url ?? jsonLd.thumbnailUrl ?? null;
      result.description = result.description ?? cleanTitle(jsonLd.description);
      if (result.duration_seconds == null && jsonLd.duration) result.duration_seconds = jsonLd.duration;
    }

    if (!result.embed_url && !result.embed_html && found) {
      result.embed_url = found.url;
      result.embed_kind = found.kind;
      sources.push(`page:${found.source}`);
      warnings.push(describeFound(found));

      // Ask the found video's own provider for a title, thumbnail and duration
      // when the page gave us none.
      const foundProvider = found.providerId ? getProvider(found.providerId) : null;
      if (foundProvider?.oembed && found.providerUrl && (!result.thumbnail_url || !result.title)) {
        const endpoint = foundProvider.oembed(new URL(found.providerUrl));
        const extra = endpoint ? await fetchOEmbed(endpoint, []) : null;
        if (extra) {
          result.title = result.title ?? cleanTitle(extra.title);
          result.thumbnail_url = result.thumbnail_url ?? absoluteUrl(extra.thumbnail_url, url);
          result.author_name = result.author_name ?? (extra.author_name?.trim() || null);
          if (result.duration_seconds == null && typeof extra.duration === "number") {
            result.duration_seconds = Math.round(extra.duration);
          }
        }
      }
      if (!result.thumbnail_url && found.providerId === "youtube" && found.providerVideoId) {
        result.thumbnail_url = `https://i.ytimg.com/vi/${found.providerVideoId}/hqdefault.jpg`;
      }
    }
  }

  if (provider.id === "youtube" && parsed && result.duration_seconds == null) {
    result.duration_seconds = await youtubeDuration(parsed.id);
  }

  const canonicalHost = (() => {
    try {
      return new URL(canonical).hostname.replace(/^www\./, "");
    } catch {
      return url.hostname.replace(/^www\./, "");
    }
  })();
  if (!result.title) result.title = page?.title ?? canonicalHost;
  if (!result.site_name) result.site_name = canonicalHost;

  result.embeddable = !!(result.embed_url || result.embed_html);
  result.frameable = !result.embeddable && !!fetched?.ok && isFrameable(fetched.headers);

  const note = PROVIDER_NOTES[provider.id];
  if (note && !result.embeddable) warnings.push(note);
  if (!result.embeddable && !note) {
    warnings.push(
      result.frameable
        ? "No video player was found on this page. You can show the page itself inside the card, or let the card open it on the source site."
        : "No inline player was found for this link, so the card will open it on the source site.",
    );
  }

  return result;
}
