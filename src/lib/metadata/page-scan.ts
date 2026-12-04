// Looks inside a web page for a video player we can put in a card:
// JSON-LD VideoObject data, iframes pointing at known players, YouTube/Vimeo
// ids hiding in scripts, <video>/<source> tags, and raw media URLs.
//
// No Node-only imports, so it can be unit tested easily.

import { decodeEntities } from "./html";
import { detectProvider, PLAYABLE_FILE_EXTENSIONS, STREAM_FILE_EXTENSIONS, type EmbedKind } from "./providers";
import { fileExtension } from "./url";

export type FoundEmbed = {
  kind: EmbedKind;
  url: string;
  // Where it came from, for the preview UI and debugging.
  source: "json-ld" | "provider-iframe" | "script" | "player-iframe" | "video-tag" | "media-url" | "iframe";
  providerId?: string;
  providerVideoId?: string;
  // The provider's watch page for the found video (used to ask its oEmbed for a title/thumbnail).
  providerUrl?: string;
  vertical?: boolean;
  priority: number; // lower is better
};

export type JsonLdVideo = {
  name?: string;
  description?: string;
  thumbnailUrl?: string;
  duration?: number; // seconds
  embedUrl?: string;
  contentUrl?: string;
  uploadDate?: string;
};

// Hosts that serve iframe-able video players. An iframe pointing here is
// almost certainly the video the page is about.
const PLAYER_HOSTS = [
  "youtube.com",
  "youtube-nocookie.com",
  "player.vimeo.com",
  "vimeo.com",
  "dailymotion.com",
  "streamable.com",
  "loom.com",
  "wistia.net",
  "wistia.com",
  "player.twitch.tv",
  "clips.twitch.tv",
  "tiktok.com",
  "rumble.com",
  "players.brightcove.net",
  "cdn.jwplayer.com",
  "content.jwplatform.com",
  "play.vidyard.com",
  "kaltura.com",
  "iframe.videodelivery.net",
  "cloudflarestream.com",
  "player.mux.com",
  "iframe.mediadelivery.net",
  "sproutvideo.com",
  "embed.ted.com",
  "odysee.com",
  "bitchute.com",
  "player.bilibili.com",
  "embed.reddit.com",
  "platform.twitter.com",
  "muse.ai",
  "vidello.com",
  "flowplayer.com",
  "cincopa.com",
  "vzaar.com",
  "vooplayer.com",
  "brightcove.com",
  "ooyala.com",
  "embed.api.video",
  "video.ibm.com",
  "ustream.tv",
  "vidgrid.com",
];

// Iframes from these hosts are never the video (ads, widgets, consent, maps).
const IGNORED_IFRAME_HOSTS = [
  "facebook.com",
  "facebook.net",
  "google.com",
  "googletagmanager.com",
  "doubleclick.net",
  "googlesyndication.com",
  "adservice.google",
  "recaptcha.net",
  "disqus.com",
  "instagram.com",
  "spotify.com",
  "soundcloud.com",
  "maps.google",
  "amazon-adsystem.com",
  "criteo.com",
  "outbrain.com",
  "taboola.com",
  "consensu.org",
  "cookielaw.org",
  "onetrust.com",
  "hubspot.com",
  "typeform.com",
  "stripe.com",
  "paypal.com",
];

const hostMatches = (hostname: string, list: string[]) =>
  list.some((h) => hostname === h || hostname.endsWith(`.${h}`) || hostname.includes(h));

function absolute(candidate: string | null | undefined, base: URL): string | null {
  if (!candidate) return null;
  const raw = decodeEntities(candidate.trim());
  if (!raw || raw.startsWith("about:") || raw.startsWith("javascript:") || raw.startsWith("data:")) return null;
  try {
    const u = new URL(raw, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function isMediaUrl(url: string): { playable: boolean; stream: boolean } {
  try {
    const ext = fileExtension(new URL(url));
    return { playable: PLAYABLE_FILE_EXTENSIONS.has(ext), stream: STREAM_FILE_EXTENSIONS.has(ext) };
  } catch {
    return { playable: false, stream: false };
  }
}

// PT1H2M3S -> seconds
export function parseIsoDuration(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m || (!m[1] && !m[2] && !m[3] && !m[4])) return null;
  return Math.round(Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0));
}

// Pulls VideoObject entries out of every JSON-LD block on the page.
export function readJsonLdVideos(html: string, pageUrl: URL): JsonLdVideo[] {
  const out: JsonLdVideo[] = [];
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const queue: unknown[] = [data];
    let guard = 0;
    while (queue.length && guard++ < 500) {
      const node = queue.shift();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        queue.push(...node);
        continue;
      }
      const obj = node as Record<string, unknown>;
      const type = obj["@type"];
      const types = Array.isArray(type) ? type : [type];
      if (types.some((t) => typeof t === "string" && /VideoObject|Clip|Movie|BroadcastEvent/i.test(t))) {
        const pick = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : undefined);
        out.push({
          name: pick(obj.name),
          description: pick(obj.description),
          thumbnailUrl: absolute(pick(obj.thumbnailUrl) ?? pick((obj.thumbnail as Record<string, unknown> | undefined)?.url), pageUrl) ?? undefined,
          duration: parseIsoDuration(obj.duration) ?? undefined,
          embedUrl: absolute(pick(obj.embedUrl), pageUrl) ?? undefined,
          contentUrl: absolute(pick(obj.contentUrl), pageUrl) ?? undefined,
          uploadDate: pick(obj.uploadDate),
        });
      }
      for (const key of ["@graph", "video", "mainEntity", "mainEntityOfPage", "itemListElement", "hasPart", "subjectOf", "associatedMedia"]) {
        if (obj[key]) queue.push(obj[key]);
      }
    }
  }
  return out;
}

// Turns a URL that points at a known provider (a watch page or an embed page)
// into that provider's inline player, when possible.
function providerEmbedFor(
  url: string,
): { url: string; providerId: string; providerVideoId: string; providerUrl: string; vertical?: boolean } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const provider = detectProvider(u);
  if (provider.id === "other" || provider.id === "file" || !provider.parse || !provider.embed) return null;
  const parsed = provider.parse(u);
  if (!parsed) return null;
  const built = provider.embed(parsed);
  if (!built) return null;
  return {
    url: built.url,
    providerId: provider.id,
    providerVideoId: parsed.id,
    providerUrl: provider.canonical ? provider.canonical(u, parsed) : u.toString(),
    vertical: provider.vertical,
  };
}

const YT_ID = "[A-Za-z0-9_-]{11}";

// Scripts often carry the video id without any iframe in the HTML
// (YouTube IFrame API, Vimeo Player SDK, lazy-loaded players).
function scanScripts(html: string): FoundEmbed[] {
  const found: FoundEmbed[] = [];
  const patterns: Array<{ re: RegExp; build: (id: string) => string }> = [
    { re: new RegExp(`youtube(?:-nocookie)?\\.com/embed/(${YT_ID})`, "i"), build: (id) => `https://www.youtube.com/watch?v=${id}` },
    { re: new RegExp(`videoId\\s*[:=]\\s*['"](${YT_ID})['"]`), build: (id) => `https://www.youtube.com/watch?v=${id}` },
    { re: new RegExp(`youtu\\.be/(${YT_ID})`, "i"), build: (id) => `https://www.youtube.com/watch?v=${id}` },
    { re: new RegExp(`youtube\\.com/watch\\?v=(${YT_ID})`, "i"), build: (id) => `https://www.youtube.com/watch?v=${id}` },
    { re: /player\.vimeo\.com\/video\/(\d{6,})/i, build: (id) => `https://vimeo.com/${id}` },
    { re: /vimeo\.com\/(\d{6,})(?:[/?"']|$)/i, build: (id) => `https://vimeo.com/${id}` },
    { re: /dailymotion\.com\/(?:embed\/)?video\/([a-z0-9]{5,})/i, build: (id) => `https://www.dailymotion.com/video/${id}` },
    { re: /streamable\.com\/(?:e\/)?([a-z0-9]{4,})/i, build: (id) => `https://streamable.com/${id}` },
  ];
  for (const { re, build } of patterns) {
    const m = html.match(re);
    if (!m) continue;
    const embed = providerEmbedFor(build(m[1]));
    if (embed) {
      found.push({ kind: "iframe", ...embed, source: "script", priority: 2 });
      break;
    }
  }
  return found;
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3] ?? null) : null;
}

function scanIframes(html: string, pageUrl: URL): FoundEmbed[] {
  const found: FoundEmbed[] = [];
  const re = /<iframe\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tag = m[0];
    // Lazy-loaded players keep the real address in a data attribute and put about:blank in src.
    const src = absolute(attr(tag, "data-src") ?? attr(tag, "data-lazy-src") ?? attr(tag, "src"), pageUrl);
    if (!src) continue;
    let host: string;
    try {
      host = new URL(src).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (hostMatches(host, IGNORED_IFRAME_HOSTS)) continue;

    const provider = providerEmbedFor(src);
    if (provider) {
      found.push({ kind: "iframe", ...provider, source: "provider-iframe", priority: 1 });
      continue;
    }
    if (hostMatches(host, PLAYER_HOSTS)) {
      found.push({ kind: "iframe", url: src, source: "player-iframe", priority: 3 });
      continue;
    }
    // Unknown iframe that at least sounds like a player. Last resort.
    if (/embed|player|video|stream|\.m3u8|\bcam\b|webcam|livecam/i.test(src)) {
      found.push({ kind: "iframe", url: src, source: "iframe", priority: 8 });
    }
  }
  return found;
}

function scanVideoTags(html: string, pageUrl: URL): FoundEmbed[] {
  const found: FoundEmbed[] = [];
  const re = /<(?:video|source)\b[^>]*?\s(?:src|data-src)\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const src = absolute(m[1] ?? m[2], pageUrl);
    if (!src || src.startsWith("blob:")) continue;
    const tag = m[0];
    const type = tag.match(/\stype\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase() ?? "";
    const media = isMediaUrl(src);
    if (media.playable || media.stream || type.startsWith("video/") || /mpegurl|dash\+xml/.test(type)) {
      found.push({ kind: "video", url: src, source: "video-tag", priority: media.stream || /mpegurl/.test(type) ? 5 : 4 });
    }
  }
  return found;
}

function scanMediaUrls(html: string, pageUrl: URL): FoundEmbed[] {
  const found: FoundEmbed[] = [];
  const re = /(?:https?:)?\/\/[^\s"'<>()\\]+?\.(?:m3u8|mp4|webm)(?:\?[^\s"'<>()\\]*)?/gi;
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && found.length < 3) {
    const src = absolute(m[0], pageUrl);
    if (!src || seen.has(src)) continue;
    seen.add(src);
    if (/preview|thumb|poster|sprite|ad[s_-]|analytics|pixel/i.test(src)) continue;
    const media = isMediaUrl(src);
    found.push({ kind: "video", url: src, source: "media-url", priority: media.stream ? 7 : 6 });
  }
  return found;
}

export type PageScan = {
  embeds: FoundEmbed[];
  jsonLd: JsonLdVideo | null;
};

export function scanPage(html: string, pageUrl: URL): PageScan {
  const embeds: FoundEmbed[] = [];
  const jsonLd = readJsonLdVideos(html, pageUrl)[0] ?? null;

  if (jsonLd?.embedUrl) {
    const provider = providerEmbedFor(jsonLd.embedUrl);
    embeds.push(
      provider
        ? { kind: "iframe", ...provider, source: "json-ld", priority: 0 }
        : { kind: "iframe", url: jsonLd.embedUrl, source: "json-ld", priority: 0 },
    );
  }
  if (jsonLd?.contentUrl) {
    const media = isMediaUrl(jsonLd.contentUrl);
    if (media.playable || media.stream) {
      embeds.push({ kind: "video", url: jsonLd.contentUrl, source: "json-ld", priority: media.stream ? 5 : 1 });
    }
  }

  embeds.push(...scanIframes(html, pageUrl));
  embeds.push(...scanScripts(html));
  embeds.push(...scanVideoTags(html, pageUrl));
  embeds.push(...scanMediaUrls(html, pageUrl));

  // Stable sort by priority, drop duplicates (the same provider video found
  // twice, say in an iframe and again in a script, counts once).
  const seen = new Set<string>();
  const keyOf = (e: FoundEmbed) => (e.providerId && e.providerVideoId ? `${e.providerId}:${e.providerVideoId}` : e.url);
  const sorted = embeds
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.priority - b.e.priority || a.i - b.i)
    .map(({ e }) => e)
    .filter((e) => (seen.has(keyOf(e)) ? false : (seen.add(keyOf(e)), true)));

  return { embeds: sorted, jsonLd };
}

// Can this page itself be shown inside an iframe on another site?
export function isFrameable(headers: Record<string, string>): boolean {
  const xfo = (headers["x-frame-options"] ?? "").trim().toLowerCase();
  if (xfo && (xfo.includes("deny") || xfo.includes("sameorigin") || xfo.includes("allow-from"))) return false;
  const csp = headers["content-security-policy"] ?? "";
  const directive = csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d.toLowerCase().startsWith("frame-ancestors"));
  if (directive) {
    const sources = directive.slice("frame-ancestors".length).trim().toLowerCase();
    if (!sources || sources.includes("'none'")) return false;
    if (sources === "*" || sources.split(/\s+/).some((s) => s === "*" || s === "https:" || s === "http:")) return true;
    return false;
  }
  return true;
}
