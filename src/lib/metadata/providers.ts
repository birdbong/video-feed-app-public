// Provider knowledge: how to recognise a link, pull out the video id, build a
// canonical URL (used to spot duplicates), build an inline player URL, and
// where the provider's oEmbed endpoint lives.
//
// This file has no Node-only imports so it can be used from client code too.

import { fileExtension, parseTimeOffset, stripTracking } from "./url";

export type EmbedKind = "iframe" | "video" | "html";

export type ParsedLink = {
  id: string;
  // Extra bits some providers need (Vimeo unlisted hash, Twitch kind, start time).
  extra?: Record<string, string>;
};

// The subset of an oEmbed answer the resolver uses. Providers with their own
// JSON API (Aparat) map their answer into this shape.
export type OEmbedLike = {
  type?: string;
  title?: string;
  author_name?: string;
  author_url?: string;
  provider_name?: string;
  thumbnail_url?: string;
  html?: string;
  duration?: number;
  width?: number;
  height?: number;
};

export type Provider = {
  id: string;
  matches: (url: URL) => boolean;
  parse?: (url: URL) => ParsedLink | null;
  canonical?: (url: URL, parsed: ParsedLink | null) => string;
  embed?: (parsed: ParsedLink) => { url: string; kind: EmbedKind } | null;
  // JSON endpoint with the video's metadata. Real oEmbed unless oembedMap is set.
  oembed?: (url: URL) => string | null;
  // Turns a non-oEmbed JSON answer into oEmbed fields.
  oembedMap?: (json: unknown) => OEmbedLike | null;
  // Short links that must be followed before parsing (TikTok's vm.tiktok.com).
  followRedirects?: (url: URL) => boolean;
  vertical?: boolean;
  // Skip fetching the page for Open Graph data (oEmbed is enough).
  oembedOnly?: boolean;
};

const host = (url: URL, ...names: string[]) =>
  names.some((n) => url.hostname === n || url.hostname.endsWith(`.${n}`));

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export const PLAYABLE_FILE_EXTENSIONS = new Set(["mp4", "webm", "m4v", "mov", "ogv", "ogg"]);
export const STREAM_FILE_EXTENSIONS = new Set(["m3u8", "mpd"]);

export const providers: Provider[] = [
  {
    id: "youtube",
    matches: (u) => host(u, "youtube.com", "youtu.be", "youtube-nocookie.com"),
    parse: (u) => {
      let id: string | null = null;
      if (host(u, "youtu.be")) {
        id = u.pathname.split("/").filter(Boolean)[0] ?? null;
      } else {
        const parts = u.pathname.split("/").filter(Boolean);
        const v = u.searchParams.get("v");
        if (v) id = v;
        else if (["shorts", "embed", "live", "v", "e"].includes(parts[0]) && parts[1]) id = parts[1];
      }
      if (!id || !YT_ID.test(id)) return null;
      const start =
        parseTimeOffset(u.searchParams.get("t")) ??
        parseTimeOffset(u.searchParams.get("start")) ??
        parseTimeOffset(u.hash.replace(/^#t=/, "") || null);
      return { id, extra: start ? { start: String(start) } : undefined };
    },
    canonical: (u, p) =>
      p ? `https://www.youtube.com/watch?v=${p.id}` : stripTracking(u, ["si", "feature", "pp"]).toString(),
    embed: (p) => {
      const params = new URLSearchParams({ autoplay: "1", rel: "0", playsinline: "1", modestbranding: "1" });
      if (p.extra?.start) params.set("start", p.extra.start);
      return { url: `https://www.youtube-nocookie.com/embed/${p.id}?${params}`, kind: "iframe" };
    },
    oembed: (u) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u.toString())}`,
    oembedOnly: true,
  },
  {
    id: "vimeo",
    matches: (u) => host(u, "vimeo.com"),
    parse: (u) => {
      const parts = u.pathname.split("/").filter(Boolean);
      // vimeo.com/123, vimeo.com/123/hash, vimeo.com/channels/x/123,
      // vimeo.com/groups/x/videos/123, player.vimeo.com/video/123, vimeo.com/showcase/x/video/123
      const idx = parts.findIndex((p) => /^\d{6,}$/.test(p));
      if (idx === -1) return null;
      const id = parts[idx];
      const hashCandidate = parts[idx + 1];
      const hash = u.searchParams.get("h") ?? (hashCandidate && /^[0-9a-f]{8,12}$/i.test(hashCandidate) ? hashCandidate : null);
      return { id, extra: hash ? { hash } : undefined };
    },
    canonical: (u, p) => (p ? `https://vimeo.com/${p.id}${p.extra?.hash ? `/${p.extra.hash}` : ""}` : stripTracking(u).toString()),
    embed: (p) => {
      const params = new URLSearchParams({ autoplay: "1", dnt: "1" });
      if (p.extra?.hash) params.set("h", p.extra.hash);
      return { url: `https://player.vimeo.com/video/${p.id}?${params}`, kind: "iframe" };
    },
    oembed: (u) => `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(u.toString())}`,
    oembedOnly: true,
  },
  {
    id: "tiktok",
    matches: (u) => host(u, "tiktok.com"),
    followRedirects: (u) => host(u, "vm.tiktok.com", "vt.tiktok.com") || /^\/t\//.test(u.pathname),
    parse: (u) => {
      // tiktok.com/@user/video/ID, /v/ID, /embed/ID, /embed/v2/ID, /player/v1/ID
      const m =
        u.pathname.match(/\/video\/(\d{6,})/) ??
        u.pathname.match(/\/(?:v|embed|embed\/v2|player\/v1)\/(\d{6,})/);
      return m ? { id: m[1] } : null;
    },
    canonical: (u, p) => {
      if (!p) return stripTracking(u).toString();
      const user = u.pathname.match(/\/(@[^/]+)\/video\//)?.[1];
      return user ? `https://www.tiktok.com/${user}/video/${p.id}` : `https://www.tiktok.com/video/${p.id}`;
    },
    embed: (p) => ({
      url: `https://www.tiktok.com/player/v1/${p.id}?autoplay=1&music_info=1&description=1&rel=0`,
      kind: "iframe",
    }),
    oembed: (u) => `https://www.tiktok.com/oembed?url=${encodeURIComponent(u.toString())}`,
    vertical: true,
    oembedOnly: true,
  },
  {
    id: "dailymotion",
    matches: (u) => host(u, "dailymotion.com", "dai.ly"),
    parse: (u) => {
      const m = host(u, "dai.ly") ? u.pathname.match(/^\/([a-z0-9]+)/i) : u.pathname.match(/\/video\/([a-z0-9]+)/i);
      return m ? { id: m[1] } : null;
    },
    canonical: (u, p) => (p ? `https://www.dailymotion.com/video/${p.id}` : stripTracking(u).toString()),
    embed: (p) => ({ url: `https://www.dailymotion.com/embed/video/${p.id}?autoplay=1`, kind: "iframe" }),
    oembed: (u) => `https://www.dailymotion.com/services/oembed?format=json&url=${encodeURIComponent(u.toString())}`,
    oembedOnly: true,
  },
  {
    id: "loom",
    matches: (u) => host(u, "loom.com"),
    parse: (u) => {
      const m = u.pathname.match(/\/(?:share|embed)\/([0-9a-f]{32})/i);
      return m ? { id: m[1] } : null;
    },
    canonical: (u, p) => (p ? `https://www.loom.com/share/${p.id}` : stripTracking(u).toString()),
    embed: (p) => ({ url: `https://www.loom.com/embed/${p.id}?autoplay=1&hide_share=true`, kind: "iframe" }),
    oembed: (u) => `https://www.loom.com/v1/oembed?format=json&url=${encodeURIComponent(u.toString())}`,
    oembedOnly: true,
  },
  {
    id: "streamable",
    matches: (u) => host(u, "streamable.com"),
    parse: (u) => {
      const m = u.pathname.match(/^\/(?:e\/|o\/|s\/)?([a-z0-9]{4,})/i);
      return m ? { id: m[1] } : null;
    },
    canonical: (u, p) => (p ? `https://streamable.com/${p.id}` : stripTracking(u).toString()),
    embed: (p) => ({ url: `https://streamable.com/e/${p.id}?autoplay=1`, kind: "iframe" }),
    oembed: (u) => `https://api.streamable.com/oembed.json?url=${encodeURIComponent(u.toString())}`,
    oembedOnly: true,
  },
  {
    id: "wistia",
    matches: (u) => host(u, "wistia.com", "wistia.net", "wi.st"),
    parse: (u) => {
      const m = u.pathname.match(/\/(?:medias|embed\/iframe|embed\/medias)\/([a-z0-9]{10})/i);
      return m ? { id: m[1] } : null;
    },
    embed: (p) => ({ url: `https://fast.wistia.net/embed/iframe/${p.id}?autoPlay=true`, kind: "iframe" }),
    oembed: (u) => `https://fast.wistia.com/oembed?format=json&url=${encodeURIComponent(u.toString())}`,
    oembedOnly: true,
  },
  {
    id: "twitch",
    matches: (u) => host(u, "twitch.tv"),
    parse: (u): ParsedLink | null => {
      const parts = u.pathname.split("/").filter(Boolean);
      // Player URLs as found inside other sites' pages.
      if (host(u, "player.twitch.tv")) {
        const video = u.searchParams.get("video");
        const channel = u.searchParams.get("channel");
        if (video) return { id: video.replace(/^v/, ""), extra: { kind: "video", t: u.searchParams.get("time") ?? "" } };
        if (channel) return { id: channel.toLowerCase(), extra: { kind: "channel" } };
        return null;
      }
      if (host(u, "clips.twitch.tv")) {
        const clip = u.searchParams.get("clip");
        if (clip) return { id: clip, extra: { kind: "clip" } };
        if (parts[0] && parts[0] !== "embed") return { id: parts[0], extra: { kind: "clip" } };
        return null;
      }
      if (parts[0] === "videos" && /^\d+$/.test(parts[1] ?? "")) {
        return { id: parts[1], extra: { kind: "video", t: u.searchParams.get("t") ?? "" } };
      }
      if (parts[1] === "clip" && parts[2]) return { id: parts[2], extra: { kind: "clip" } };
      if (parts.length === 1 && /^[a-z0-9_]{3,25}$/i.test(parts[0])) {
        return { id: parts[0].toLowerCase(), extra: { kind: "channel" } };
      }
      return null;
    },
    canonical: (u, p) => {
      if (!p) return stripTracking(u).toString();
      if (p.extra?.kind === "video") return `https://www.twitch.tv/videos/${p.id}`;
      if (p.extra?.kind === "clip") return `https://clips.twitch.tv/${p.id}`;
      return `https://www.twitch.tv/${p.id}`;
    },
    // The player needs a "parent" query param equal to the page's hostname; the
    // Player component adds it at render time (see withTwitchParent).
    embed: (p) => {
      if (p.extra?.kind === "clip") return { url: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(p.id)}&autoplay=true`, kind: "iframe" };
      if (p.extra?.kind === "video") {
        const t = p.extra.t ? `&time=${encodeURIComponent(p.extra.t)}` : "";
        return { url: `https://player.twitch.tv/?video=${encodeURIComponent(p.id)}&autoplay=true${t}`, kind: "iframe" };
      }
      return { url: `https://player.twitch.tv/?channel=${encodeURIComponent(p.id)}&autoplay=true`, kind: "iframe" };
    },
  },
  {
    id: "x",
    matches: (u) => host(u, "twitter.com", "x.com"),
    parse: (u) => {
      const m = u.pathname.match(/\/status(?:es)?\/(\d+)/);
      return m ? { id: m[1] } : null;
    },
    canonical: (u, p) => {
      if (!p) return stripTracking(u, ["s", "t"]).toString();
      const user = u.pathname.match(/^\/([A-Za-z0-9_]+)\/status/)?.[1] ?? "i";
      return `https://x.com/${user}/status/${p.id}`;
    },
    // The same iframe X's own widgets.js creates, minus the script injection.
    embed: (p) => ({
      url: `https://platform.twitter.com/embed/Tweet.html?id=${p.id}&dnt=true&theme=dark&hideThread=true`,
      kind: "iframe",
    }),
    oembed: (u) => {
      const twitterUrl = u.toString().replace(/^https?:\/\/(www\.)?x\.com/, "https://twitter.com");
      return `https://publish.twitter.com/oembed?omit_script=false&dnt=true&url=${encodeURIComponent(twitterUrl)}`;
    },
  },
  {
    id: "reddit",
    matches: (u) => host(u, "reddit.com", "redd.it"),
    followRedirects: (u) => host(u, "redd.it") || /^\/r\/[^/]+\/s\//.test(u.pathname),
    parse: (u) => {
      const m = u.pathname.match(/\/comments\/([a-z0-9]+)/i);
      return m ? { id: m[1], extra: { path: u.pathname.replace(/\/+$/, "") } } : null;
    },
    canonical: (u, p) => (p ? `https://www.reddit.com${p.extra?.path ?? u.pathname}/` : stripTracking(u).toString()),
    // Reddit's own embed page (what embed.reddit.com/widgets.js builds).
    embed: (p) =>
      p.extra?.path
        ? { url: `https://embed.reddit.com${p.extra.path}/?embed=true&ref_source=embed&ref=share&theme=dark`, kind: "iframe" }
        : null,
    oembed: (u) => `https://www.reddit.com/oembed?url=${encodeURIComponent(u.toString())}`,
  },
  {
    id: "rumble",
    matches: (u) => host(u, "rumble.com"),
    // Watch pages use slugs (rumble.com/v4abcd-title.html) that oEmbed handles;
    // only the embed form (rumble.com/embed/v4abcd/) carries a usable id.
    parse: (u) => {
      const m = u.pathname.match(/^\/embed\/([a-z0-9]+)/i);
      return m ? { id: m[1] } : null;
    },
    canonical: (u, p) => (p ? `https://rumble.com/embed/${p.id}/` : stripTracking(u).toString()),
    embed: (p) => ({ url: `https://rumble.com/embed/${p.id}/?pub=4&autoplay=2`, kind: "iframe" }),
    oembed: (u) => `https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(u.toString())}`,
    oembedOnly: true,
  },
  {
    id: "bilibili",
    matches: (u) => host(u, "bilibili.com", "b23.tv"),
    followRedirects: (u) => host(u, "b23.tv"),
    parse: (u) => {
      const m = u.pathname.match(/\/video\/(BV[0-9A-Za-z]{10})/);
      if (m) return { id: m[1] };
      const bvid = u.searchParams.get("bvid"); // player.bilibili.com/player.html?bvid=
      return bvid && /^BV[0-9A-Za-z]{10}$/.test(bvid) ? { id: bvid } : null;
    },
    canonical: (u, p) => (p ? `https://www.bilibili.com/video/${p.id}` : stripTracking(u).toString()),
    embed: (p) => ({
      url: `https://player.bilibili.com/player.html?bvid=${p.id}&autoplay=1&high_quality=1&danmaku=0`,
      kind: "iframe",
    }),
  },
  {
    // Aparat renders its pages in JavaScript (no Open Graph in the HTML), but
    // it has a plain JSON API and an embed page that allows framing.
    id: "aparat",
    matches: (u) => host(u, "aparat.com"),
    parse: (u) => {
      const m = u.pathname.match(/^\/v\/([A-Za-z0-9]{4,})/) ?? u.pathname.match(/\/videohash\/([A-Za-z0-9]{4,})/);
      return m ? { id: m[1] } : null;
    },
    canonical: (u, p) => (p ? `https://www.aparat.com/v/${p.id}` : stripTracking(u).toString()),
    embed: (p) => ({ url: `https://www.aparat.com/video/video/embed/videohash/${p.id}/vt/frame?autoplay=true`, kind: "iframe" }),
    oembed: (u) => {
      const m = u.pathname.match(/^\/v\/([A-Za-z0-9]{4,})/) ?? u.pathname.match(/\/videohash\/([A-Za-z0-9]{4,})/);
      return m ? `https://www.aparat.com/etc/api/video/videohash/${m[1]}` : null;
    },
    oembedMap: (json) => {
      const video = (json as { video?: Record<string, unknown> } | null)?.video;
      if (!video || typeof video !== "object") return null;
      const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
      const username = str(video.username);
      return {
        type: "video",
        title: str(video.title),
        author_name: str(video.sender_name) ?? username,
        author_url: username ? `https://www.aparat.com/${username}` : undefined,
        provider_name: "Aparat",
        thumbnail_url: str(video.big_poster) ?? str(video.small_poster),
        duration: typeof video.duration === "number" ? video.duration : Number(video.duration) || undefined,
      };
    },
    oembedOnly: true,
  },
  {
    id: "instagram",
    matches: (u) => host(u, "instagram.com"),
    canonical: (u) => {
      const m = u.pathname.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
      return m ? `https://www.instagram.com/${u.pathname.includes("/reel") ? "reel" : "p"}/${m[1]}/` : stripTracking(u).toString();
    },
  },
  {
    id: "facebook",
    matches: (u) => host(u, "facebook.com", "fb.watch", "fb.com"),
  },
];

const fileProvider: Provider = {
  id: "file",
  matches: (u) => PLAYABLE_FILE_EXTENSIONS.has(fileExtension(u)) || STREAM_FILE_EXTENSIONS.has(fileExtension(u)),
  parse: (u) => ({ id: u.pathname.split("/").filter(Boolean).pop() ?? u.hostname }),
  canonical: (u) => stripTracking(u).toString(),
  embed: () => null, // handled by the resolver (needs the URL itself)
};

const otherProvider: Provider = {
  id: "other",
  matches: () => true,
  canonical: (u) => stripTracking(u).toString(),
};

export function detectProvider(url: URL): Provider {
  if (fileProvider.matches(url)) return fileProvider;
  return providers.find((p) => p.matches(url)) ?? otherProvider;
}

export function getProvider(id: string): Provider | null {
  if (id === "file") return fileProvider;
  if (id === "other") return otherProvider;
  return providers.find((p) => p.id === id) ?? null;
}

// Twitch requires every embedding hostname in the URL. Called by the player.
export function withTwitchParent(embedUrl: string, hostname: string): string {
  try {
    const u = new URL(embedUrl);
    if (!/(^|\.)twitch\.tv$/.test(u.hostname)) return embedUrl;
    u.searchParams.delete("parent");
    u.searchParams.append("parent", hostname);
    return u.toString();
  } catch {
    return embedUrl;
  }
}

export function isVerticalProvider(providerId: string): boolean {
  return getProvider(providerId)?.vertical ?? false;
}
