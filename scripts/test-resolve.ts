// Offline tests for the metadata resolver. Network calls are stubbed with
// responses shaped like the real providers' answers.
//   npx tsx scripts/test-resolve.ts

import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveVideoUrl } from "../src/lib/metadata/resolve";
import { normalizeUrl, parseTimeOffset, stripTracking } from "../src/lib/metadata/url";
import { detectProvider, withTwitchParent } from "../src/lib/metadata/providers";
import { assertPublicHost, CRAWLER_USER_AGENT, dns } from "../src/lib/metadata/safe-fetch";
import { isFrameable, parseIsoDuration, scanPage } from "../src/lib/metadata/page-scan";

type Route = {
  match: (url: string, userAgent: string) => boolean;
  status?: number;
  body: string;
  contentType?: string;
  location?: string;
  headers?: Record<string, string>;
};

const routes: Route[] = [
  {
    match: (u) => u.startsWith("https://www.youtube.com/oembed"),
    body: JSON.stringify({
      title: "Rick Astley - Never Gonna Give You Up (Official Video)",
      author_name: "Rick Astley",
      author_url: "https://www.youtube.com/@RickAstleyYT",
      type: "video",
      height: 113,
      width: 200,
      version: "1.0",
      provider_name: "YouTube",
      provider_url: "https://www.youtube.com/",
      thumbnail_height: 360,
      thumbnail_width: 480,
      thumbnail_url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      html: '<iframe width="200" height="113" src="https://www.youtube.com/embed/dQw4w9WgXcQ?feature=oembed" frameborder="0" allowfullscreen title="Rick Astley"></iframe>',
    }),
    contentType: "application/json",
  },
  {
    match: (u) => u.startsWith("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    body: '<html><head><title>x</title></head><body><script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"dQw4w9WgXcQ","lengthSeconds":"213"}}</script></body></html>',
    contentType: "text/html; charset=utf-8",
  },
  {
    match: (u) => u.startsWith("https://vimeo.com/api/oembed.json"),
    body: JSON.stringify({
      type: "video",
      version: "1.0",
      provider_name: "Vimeo",
      provider_url: "https://vimeo.com/",
      title: "The New Vimeo Player (You Know, For Videos)",
      author_name: "Vimeo Staff",
      author_url: "https://vimeo.com/staff",
      is_plus: "0",
      html: '<iframe src="https://player.vimeo.com/video/76979871?app_id=122963" width="426" height="240" frameborder="0" allow="autoplay; fullscreen; picture-in-picture" title="The New Vimeo Player"></iframe>',
      width: 426,
      height: 240,
      duration: 62,
      description: "It may look (mostly) the same on the surface...",
      thumbnail_url: "https://i.vimeocdn.com/video/452001751-8563f0f5f8b8f2b17b64d7ea3a7c27f3ffa5d11b4b3ebf4a6c4b1a1a0e0f0a0a-d_295x166",
      thumbnail_width: 295,
      thumbnail_height: 166,
      video_id: 76979871,
      uri: "/videos/76979871",
    }),
    contentType: "application/json",
  },
  {
    match: (u) => u.startsWith("https://www.tiktok.com/oembed"),
    body: JSON.stringify({
      version: "1.0",
      type: "video",
      title: "Scramble up ur name & I’ll try to guess it😍❤️ #foryoupage #petsoftiktok #aesthetic",
      author_url: "https://www.tiktok.com/@scout2015",
      author_name: "Scout & Suki",
      width: "100%",
      height: "100%",
      html: '<blockquote class="tiktok-embed" cite="https://www.tiktok.com/@scout2015/video/6718335390845095173" data-video-id="6718335390845095173"><section></section></blockquote><script async src="https://www.tiktok.com/embed.js"></script>',
      thumbnail_width: 720,
      thumbnail_height: 1280,
      thumbnail_url: "https://p16-sign.tiktokcdn-us.com/obj/tos-useast5-p-0068-tx/example~tplv-photomode-image.jpeg",
      provider_url: "https://www.tiktok.com",
      provider_name: "TikTok",
      author_unique_id: "scout2015",
      embed_product_id: "6718335390845095173",
      embed_type: "video",
    }),
    contentType: "application/json",
  },
  {
    match: (u) => u === "https://vm.tiktok.com/ZMabc123/",
    status: 301,
    location: "https://www.tiktok.com/@scout2015/video/6718335390845095173?_r=1&_t=8abc",
    body: "",
  },
  {
    match: (u) => u.startsWith("https://publish.twitter.com/oembed"),
    body: JSON.stringify({
      url: "https://twitter.com/jack/status/20",
      author_name: "jack",
      author_url: "https://twitter.com/jack",
      html: '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">just setting up my twttr</p>&mdash; jack (@jack) <a href="https://twitter.com/jack/status/20?ref_src=twsrc%5Etfw">March 21, 2006</a></blockquote>\n<script async src="https://platform.twitter.com/widgets.js" charset="utf-8"></script>\n',
      width: 550,
      height: null,
      type: "rich",
      cache_age: "3153600000",
      provider_name: "Twitter",
      provider_url: "https://twitter.com",
      version: "1.0",
    }),
    contentType: "application/json",
  },
  {
    match: (u) => u.startsWith("https://x.com/jack/status/20"),
    body: "<html><head><title>X</title></head></html>",
    contentType: "text/html",
  },
  {
    // Unknown site with oEmbed discovery + Open Graph
    match: (u) => u === "https://example-videos.test/watch/abc",
    body: `<!doctype html><html><head>
      <title>Fallback title | Example Videos</title>
      <link rel="alternate" type="application/json+oembed" href="/oembed?url=%2Fwatch%2Fabc" title="oEmbed">
      <meta property="og:title" content="Sunset timelapse &amp; more">
      <meta property="og:image" content="https://cdn.example-videos.test/thumbs/abc.jpg">
      <meta property="og:site_name" content="Example Videos">
      <meta property="og:description" content="A short clip.">
      <meta property="og:video" content="https://example-videos.test/embed/abc">
      <meta property="og:video:type" content="text/html">
      </head><body></body></html>`,
    contentType: "text/html; charset=utf-8",
  },
  {
    match: (u) => u === "https://example-videos.test/oembed?url=%2Fwatch%2Fabc",
    body: JSON.stringify({
      type: "video",
      version: "1.0",
      title: "Sunset timelapse & more",
      author_name: "Sam",
      html: '<iframe src="https://example-videos.test/embed/abc?autoplay=0" width="640" height="360"></iframe>',
      thumbnail_url: "https://cdn.example-videos.test/thumbs/abc-large.jpg",
      duration: 95,
    }),
    contentType: "application/json",
  },
  {
    // Site with Open Graph only, og:video is an mp4
    match: (u) => u === "https://blog.test/post",
    body: `<html><head><meta name="og:title" content="Post with a clip"><meta property="og:video:secure_url" content="https://cdn.blog.test/clip.mp4"><meta property="og:video:type" content="video/mp4"><meta property="og:image" content="/img/cover.png?f=webp&amp;amp;region=us"></head></html>`,
    contentType: "text/html",
  },
  {
    // Site with nothing useful
    match: (u) => u === "https://plain.test/page",
    body: `<html><head><title>Just a page</title></head><body>hi</body></html>`,
    contentType: "text/html",
  },
  {
    match: (u) => u.startsWith("https://www.instagram.com/reel/"),
    status: 429,
    body: "",
    contentType: "text/html",
  },
  {
    // A webcam site: blocks framing, no og:video, but loads a YouTube live
    // stream through the IFrame API. (Modelled on skylinewebcams.com.)
    match: (u) => u === "https://cams.test/waikiki",
    headers: { "x-frame-options": "SAMEORIGIN" },
    body: `<!doctype html><html><head><title>Waikiki Beach live cam</title>
      <meta property="og:title" content="Waikiki Beach - Honolulu live cam">
      <meta property="og:image" content="https://cams.test/img/waikiki.jpg">
      <meta property="og:site_name" content="Cams">
      </head><body>
      <iframe src="https://www.googletagmanager.com/ns.html?id=GTM-1"></iframe>
      <div id="player"></div>
      <script src="https://www.youtube.com/iframe_api"></script>
      <script>function onYouTubeIframeAPIReady(){player=new YT.Player('player',{videoId:'pv2RBs3PwCs',playerVars:{autoplay:1}});}</script>
      </body></html>`,
    contentType: "text/html; charset=utf-8",
  },
  {
    match: (u) => u.startsWith("https://www.youtube.com/oembed") && u.includes("pv2RBs3PwCs"),
    body: JSON.stringify({
      title: "Waikiki Beach, Honolulu, Hawaii - Live cam",
      author_name: "Cams",
      thumbnail_url: "https://i.ytimg.com/vi/pv2RBs3PwCs/hqdefault_live.jpg",
      type: "video",
      provider_name: "YouTube",
    }),
    contentType: "application/json",
  },
  {
    // A news article with a JSON-LD VideoObject and a Brightcove iframe.
    match: (u) => u === "https://news.test/story",
    body: `<html><head><title>Story</title>
      <meta property="og:title" content="Big story">
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"NewsArticle","headline":"Big story","video":{"@type":"VideoObject","name":"Reporter on the scene","thumbnailUrl":"https://news.test/thumbs/1.jpg","duration":"PT2M30S","embedUrl":"https://players.brightcove.net/123/default_default/index.html?videoId=456","uploadDate":"2024-01-01"}}]}</script>
      </head><body><iframe data-src="https://players.brightcove.net/123/default_default/index.html?videoId=456" src="about:blank"></iframe></body></html>`,
    contentType: "text/html",
  },
  {
    // A page with a bare <video><source> HLS stream and nothing else.
    match: (u) => u === "https://live.test/cam/7",
    body: `<html><head><title>Cam 7</title></head><body>
      <video id="v" poster="/poster.jpg" controls><source src="/streams/cam7/index.m3u8" type="application/x-mpegURL"></video>
      </body></html>`,
    contentType: "text/html",
  },
  {
    // Serves Open Graph tags only to crawlers (like Reddit).
    match: (u, ua) => u === "https://picky.test/post/1" && !ua.startsWith("facebookexternalhit"),
    body: `<html><head><title>Loading</title></head><body><div id="app"></div></body></html>`,
    contentType: "text/html",
  },
  {
    match: (u, ua) => u === "https://picky.test/post/1" && ua.startsWith("facebookexternalhit"),
    body: `<html><head><title>Loading</title>
      <meta property="og:title" content="A picky post">
      <meta property="og:image" content="https://picky.test/i/1.jpg">
      <meta property="og:video" content="https://picky.test/v/1.mp4">
      <meta property="og:video:type" content="video/mp4">
      </head></html>`,
    contentType: "text/html",
  },
  {
    // Aparat's JSON API (the watch page itself is JavaScript-only).
    match: (u) => u === "https://www.aparat.com/etc/api/video/videohash/zon5ax3",
    body: JSON.stringify({
      video: {
        id: "72702643",
        title: "کمپ کنار رودخانه",
        username: "Offroadbypeyman",
        sender_name: "آفرود با پیمان",
        big_poster: "https://static.cdn.asset.aparat.cloud/avt/72702643.jpg?width=900",
        duration: 2427,
        frame: "https://www.aparat.com/video/video/embed/videohash/zon5ax3/vt/frame",
      },
    }),
    contentType: "application/json",
  },
  {
    // A site having a bad day: an error page with its own <title>.
    match: (u) => u === "https://flaky.test/v/1",
    status: 504,
    body: `<html><head><title>Error 504 - server not responding</title></head><body>try later</body></html>`,
    contentType: "text/html",
  },
  {
    // A page that allows framing and has no player at all.
    match: (u) => u === "https://frameme.test/",
    headers: { "content-security-policy": "default-src 'self'; frame-ancestors *" },
    body: `<html><head><title>Frame me</title></head><body>hello</body></html>`,
    contentType: "text/html",
  },
];

const calls: string[] = [];

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  calls.push(url);
  const userAgent = new Headers(init?.headers).get("user-agent") ?? "";
  const route = routes.find((r) => r.match(url, userAgent));
  if (!route) {
    return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  const headers: Record<string, string> = { "content-type": route.contentType ?? "text/html", ...(route.headers ?? {}) };
  if (route.location) headers.location = route.location;
  const status = route.status ?? 200;
  const body = init?.method === "HEAD" || status >= 300 && status < 400 ? null : route.body;
  return new Response(body, { status, headers });
}) as typeof fetch;

// DNS is stubbed too so the tests work offline and the .test hosts resolve.
dns.lookup = (async (host: string) =>
  host === "internal.test"
    ? [{ address: "10.0.0.5", family: 4 }]
    : [{ address: "93.184.216.34", family: 4 }]) as unknown as typeof dns.lookup;

test("url normalizing", () => {
  assert.equal(normalizeUrl("youtu.be/abc12345678").toString(), "https://youtu.be/abc12345678");
  assert.equal(normalizeUrl("  check this https://vimeo.com/123456 out ").toString(), "https://vimeo.com/123456");
  assert.throws(() => normalizeUrl("ftp://example.com/video.mp4"));
  assert.throws(() => normalizeUrl("not a url"));
  assert.equal(
    stripTracking(new URL("https://site.test/a?b=1&utm_source=x&fbclid=y")).toString(),
    "https://site.test/a?b=1",
  );
  assert.equal(parseTimeOffset("1m5s"), 65);
  assert.equal(parseTimeOffset("90"), 90);
  assert.equal(parseTimeOffset("2h"), 7200);
  assert.equal(parseTimeOffset("abc"), null);
});

test("provider detection", () => {
  assert.equal(detectProvider(new URL("https://www.youtube.com/shorts/abcdefghijk")).id, "youtube");
  assert.equal(detectProvider(new URL("https://music.youtube.com/watch?v=abcdefghijk")).id, "youtube");
  assert.equal(detectProvider(new URL("https://player.vimeo.com/video/123456")).id, "vimeo");
  assert.equal(detectProvider(new URL("https://cdn.site.test/clip.MP4")).id, "file");
  assert.equal(detectProvider(new URL("https://clips.twitch.tv/SomeClip")).id, "twitch");
  assert.equal(detectProvider(new URL("https://random.site/page")).id, "other");
  assert.equal(
    withTwitchParent("https://player.twitch.tv/?video=1&autoplay=true", "localhost"),
    "https://player.twitch.tv/?video=1&autoplay=true&parent=localhost",
  );
  assert.equal(withTwitchParent("https://www.youtube.com/embed/x", "localhost"), "https://www.youtube.com/embed/x");
});

test("blocks private hosts", async () => {
  await assert.rejects(assertPublicHost("localhost"));
  await assert.rejects(assertPublicHost("127.0.0.1"));
  await assert.rejects(assertPublicHost("10.1.2.3"));
  await assert.rejects(assertPublicHost("169.254.169.254"));
  await assert.rejects(assertPublicHost("[::1]"));
  await assert.rejects(assertPublicHost("internal.test"));
  await assert.doesNotReject(assertPublicHost("8.8.8.8"));
  await assert.doesNotReject(assertPublicHost("example.test"));

  // A page on a private address is never fetched by the server.
  calls.length = 0;
  const r = await resolveVideoUrl("http://192.168.1.10/some/page");
  assert.equal(calls.length, 0);
  assert.equal(r.embeddable, false);
  assert.ok(r.warnings.some((w) => w.includes("private addresses")));

  // A direct media file on the LAN is fine: the server never fetches it, the browser plays it.
  const nas = await resolveVideoUrl("http://192.168.1.10/movies/clip.mp4");
  assert.equal(nas.provider, "file");
  assert.equal(nas.embeddable, true);
});

test("youtube", async () => {
  const r = await resolveVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s&si=trackme");
  assert.equal(r.provider, "youtube");
  assert.equal(r.provider_video_id, "dQw4w9WgXcQ");
  assert.equal(r.canonical_url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(r.title, "Rick Astley - Never Gonna Give You Up (Official Video)");
  assert.equal(r.author_name, "Rick Astley");
  assert.equal(r.thumbnail_url, "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  assert.equal(r.duration_seconds, 213);
  assert.equal(r.embed_kind, "iframe");
  assert.ok(r.embed_url?.startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?"));
  assert.ok(r.embed_url?.includes("start=65"));
  assert.equal(r.embeddable, true);
  assert.deepEqual(r.sources, ["oembed"]);

  const short = await resolveVideoUrl("youtu.be/dQw4w9WgXcQ");
  assert.equal(short.canonical_url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  const shorts = await resolveVideoUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ");
  assert.equal(shorts.provider_video_id, "dQw4w9WgXcQ");
});

test("vimeo", async () => {
  const r = await resolveVideoUrl("https://vimeo.com/76979871?utm_source=share");
  assert.equal(r.provider, "vimeo");
  assert.equal(r.title, "The New Vimeo Player (You Know, For Videos)");
  assert.equal(r.duration_seconds, 62);
  assert.equal(r.embed_url, "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1");
  assert.equal(r.site_name, "Vimeo");

  const unlisted = await resolveVideoUrl("https://vimeo.com/76979871/9ab3c1d2ef");
  assert.equal(unlisted.canonical_url, "https://vimeo.com/76979871/9ab3c1d2ef");
  assert.ok(unlisted.embed_url?.includes("h=9ab3c1d2ef"));
});

test("tiktok, including short links", async () => {
  const r = await resolveVideoUrl("https://vm.tiktok.com/ZMabc123/");
  assert.equal(r.provider, "tiktok");
  assert.equal(r.provider_video_id, "6718335390845095173");
  assert.equal(r.canonical_url, "https://www.tiktok.com/@scout2015/video/6718335390845095173");
  assert.equal(r.author_name, "Scout & Suki");
  assert.ok(r.embed_url?.startsWith("https://www.tiktok.com/player/v1/6718335390845095173?"));
  assert.equal(r.embed_kind, "iframe");
  assert.ok(r.thumbnail_url);
});

test("x builds the platform iframe and a title from the post", async () => {
  const r = await resolveVideoUrl("https://x.com/jack/status/20?s=20&t=abc");
  assert.equal(r.provider, "x");
  assert.equal(r.canonical_url, "https://x.com/jack/status/20");
  assert.equal(r.embed_kind, "iframe");
  assert.ok(r.embed_url?.startsWith("https://platform.twitter.com/embed/Tweet.html?id=20"));
  assert.equal(r.embed_html, null);
  assert.equal(r.embeddable, true);
  assert.equal(r.title, "just setting up my twttr — jack (@jack) March 21, 2006");
  assert.equal(r.author_name, "jack");
});

test("unknown site with oEmbed discovery", async () => {
  const r = await resolveVideoUrl("https://example-videos.test/watch/abc");
  assert.equal(r.provider, "other");
  assert.deepEqual(r.sources, ["oembed", "opengraph"]);
  assert.equal(r.title, "Sunset timelapse & more");
  assert.equal(r.thumbnail_url, "https://cdn.example-videos.test/thumbs/abc-large.jpg");
  assert.equal(r.duration_seconds, 95);
  assert.equal(r.embed_url, "https://example-videos.test/embed/abc?autoplay=0");
  assert.equal(r.embed_kind, "iframe");
  assert.equal(r.site_name, "Example Videos");
  assert.equal(r.description, "A short clip.");
});

test("open graph only, mp4 video", async () => {
  const r = await resolveVideoUrl("https://blog.test/post");
  assert.equal(r.title, "Post with a clip");
  assert.equal(r.embed_url, "https://cdn.blog.test/clip.mp4");
  assert.equal(r.embed_kind, "video");
  assert.equal(r.thumbnail_url, "https://blog.test/img/cover.png?f=webp&region=us");
  assert.equal(r.embeddable, true);
});

test("plain page becomes an opens-on-site card", async () => {
  const r = await resolveVideoUrl("https://plain.test/page");
  assert.equal(r.title, "Just a page");
  assert.equal(r.embeddable, false);
  assert.equal(r.embed_url, null);
  assert.ok(r.warnings.some((w) => w.includes("open it on the source site")));
});

test("direct media file", async () => {
  const r = await resolveVideoUrl("https://cdn.site.test/videos/My%20Clip.mp4?token=1&utm_source=x");
  assert.equal(r.provider, "file");
  assert.equal(r.title, "My Clip.mp4");
  assert.equal(r.embed_url, "https://cdn.site.test/videos/My%20Clip.mp4?token=1");
  assert.equal(r.embed_kind, "video");
  assert.equal(r.embeddable, true);

  const hls = await resolveVideoUrl("https://cdn.site.test/live/stream.m3u8");
  assert.equal(hls.provider, "file");
  assert.equal(hls.embed_kind, "video");
  assert.equal(hls.embeddable, true);

  const dash = await resolveVideoUrl("https://cdn.site.test/live/stream.mpd");
  assert.equal(dash.embeddable, false);
});

test("page scan: YouTube IFrame API id inside a script on a frame-blocking page", async () => {
  const r = await resolveVideoUrl("https://cams.test/waikiki");
  assert.equal(r.provider, "other");
  assert.equal(r.title, "Waikiki Beach - Honolulu live cam");
  assert.equal(r.thumbnail_url, "https://cams.test/img/waikiki.jpg");
  assert.equal(r.embed_kind, "iframe");
  assert.ok(r.embed_url?.startsWith("https://www.youtube-nocookie.com/embed/pv2RBs3PwCs?"), r.embed_url ?? "");
  assert.equal(r.embeddable, true);
  assert.equal(r.frameable, false);
  assert.ok(r.sources.includes("page:script"), r.sources.join(","));
  assert.ok(r.warnings.some((w) => w.includes("YouTube player embedded on this page")));
  // The tag-manager iframe was ignored.
  assert.ok(!r.embed_url?.includes("googletagmanager"));
});

test("page scan: JSON-LD VideoObject with a lazy player iframe", async () => {
  const r = await resolveVideoUrl("https://news.test/story");
  assert.equal(r.title, "Big story");
  assert.equal(r.thumbnail_url, "https://news.test/thumbs/1.jpg");
  assert.equal(r.duration_seconds, 150);
  assert.equal(r.embed_url, "https://players.brightcove.net/123/default_default/index.html?videoId=456");
  assert.equal(r.embed_kind, "iframe");
  assert.ok(r.sources.includes("page:json-ld"));
});

test("page scan: <video><source> HLS stream", async () => {
  const r = await resolveVideoUrl("https://live.test/cam/7");
  assert.equal(r.title, "Cam 7");
  assert.equal(r.embed_url, "https://live.test/streams/cam7/index.m3u8");
  assert.equal(r.embed_kind, "video");
  assert.equal(r.embeddable, true);
  assert.ok(r.warnings.some((w) => w.includes("live stream")));
});

test("retries as a crawler when the browser version has no Open Graph tags", async () => {
  calls.length = 0;
  const r = await resolveVideoUrl("https://picky.test/post/1");
  assert.equal(calls.filter((c) => c === "https://picky.test/post/1").length, 2);
  assert.equal(r.title, "A picky post");
  assert.equal(r.thumbnail_url, "https://picky.test/i/1.jpg");
  assert.equal(r.embed_url, "https://picky.test/v/1.mp4");
  assert.equal(r.embed_kind, "video");
  assert.ok(CRAWLER_USER_AGENT.startsWith("facebookexternalhit"));
});

test("frameable pages are flagged so the card can show the page itself", async () => {
  const r = await resolveVideoUrl("https://frameme.test/");
  assert.equal(r.embeddable, false);
  assert.equal(r.frameable, true);
  assert.ok(r.warnings.some((w) => w.includes("show the page itself")));

  assert.equal(isFrameable({}), true);
  assert.equal(isFrameable({ "x-frame-options": "DENY" }), false);
  assert.equal(isFrameable({ "x-frame-options": "sameorigin" }), false);
  assert.equal(isFrameable({ "content-security-policy": "frame-ancestors 'none'" }), false);
  assert.equal(isFrameable({ "content-security-policy": "frame-ancestors 'self' https://a.test" }), false);
  assert.equal(isFrameable({ "content-security-policy": "default-src 'self'; frame-ancestors https:" }), true);
  assert.equal(isFrameable({ "content-security-policy": "default-src 'self'" }), true);
});

test("scanPage picks the best candidate and ignores junk", () => {
  const html = `
    <iframe src="https://www.facebook.com/plugins/like.php"></iframe>
    <iframe src="https://cdn.ads.test/video-ad/123"></iframe>
    <iframe src="https://player.vimeo.com/video/76979871?h=abc"></iframe>
    <video src="/clip.mp4"></video>
    <script>var src = "https://cdn.test/a/master.m3u8?token=1";</script>`;
  const scan = scanPage(html, new URL("https://site.test/p"));
  assert.equal(scan.embeds[0].source, "provider-iframe");
  assert.equal(scan.embeds[0].providerId, "vimeo");
  assert.equal(scan.embeds[0].providerUrl, "https://vimeo.com/76979871/abc"); // keeps the unlisted hash
  assert.ok(scan.embeds[0].url.startsWith("https://player.vimeo.com/video/76979871?"));
  assert.equal(scan.embeds[1].url, "https://site.test/clip.mp4");
  assert.ok(scan.embeds.some((e) => e.url === "https://cdn.test/a/master.m3u8?token=1"));
  assert.ok(!scan.embeds.some((e) => e.url.includes("facebook.com")));
  // The ad iframe matches the "video" keyword but ranks last.
  assert.equal(scan.embeds[scan.embeds.length - 1].url, "https://cdn.ads.test/video-ad/123");

  assert.equal(parseIsoDuration("PT1H2M3S"), 3723);
  assert.equal(parseIsoDuration("PT45S"), 45);
  assert.equal(parseIsoDuration("P1DT1M"), 86460);
  assert.equal(parseIsoDuration("nope"), null);
  assert.equal(parseIsoDuration(90), 90);
});

test("an error page never becomes the card's title", async () => {
  const r = await resolveVideoUrl("https://flaky.test/v/1");
  assert.equal(r.title, "flaky.test");
  assert.equal(r.embeddable, false);
  assert.equal(r.frameable, false);
  assert.ok(r.warnings.some((w) => w.includes("status 504")));
});

test("aparat uses its JSON API and embed frame", async () => {
  calls.length = 0;
  const r = await resolveVideoUrl("https://www.aparat.com/v/zon5ax3?playlist=1");
  assert.equal(r.provider, "aparat");
  assert.equal(r.canonical_url, "https://www.aparat.com/v/zon5ax3");
  assert.equal(r.title, "کمپ کنار رودخانه");
  assert.equal(r.author_name, "آفرود با پیمان");
  assert.equal(r.author_url, "https://www.aparat.com/Offroadbypeyman");
  assert.equal(r.thumbnail_url, "https://static.cdn.asset.aparat.cloud/avt/72702643.jpg?width=900");
  assert.equal(r.duration_seconds, 2427);
  assert.equal(r.embed_url, "https://www.aparat.com/video/video/embed/videohash/zon5ax3/vt/frame?autoplay=true");
  assert.equal(r.embeddable, true);
  assert.equal(r.site_name, "Aparat");
  assert.deepEqual(r.sources, ["api"]);
  // The JavaScript-only watch page is never fetched.
  assert.equal(calls.length, 1);
});

test("provider parsers accept embed-style URLs", () => {
  const tiktok = detectProvider(new URL("https://www.tiktok.com/embed/v2/7000000000000000000"));
  assert.equal(tiktok.parse?.(new URL("https://www.tiktok.com/embed/v2/7000000000000000000"))?.id, "7000000000000000000");
  const twitch = detectProvider(new URL("https://player.twitch.tv/?video=v123456&parent=x"));
  assert.deepEqual(twitch.parse?.(new URL("https://player.twitch.tv/?video=v123456&parent=x")), {
    id: "123456",
    extra: { kind: "video", t: "" },
  });
  assert.equal(twitch.parse?.(new URL("https://clips.twitch.tv/embed?clip=FunnyClip-abc"))?.id, "FunnyClip-abc");
  assert.equal(twitch.parse?.(new URL("https://player.twitch.tv/?channel=SomeStreamer"))?.id, "somestreamer");
  const rumble = detectProvider(new URL("https://rumble.com/embed/v4abcd/?pub=4"));
  assert.equal(rumble.embed?.({ id: "v4abcd" })?.url, "https://rumble.com/embed/v4abcd/?pub=4&autoplay=2");
  assert.equal(rumble.parse?.(new URL("https://rumble.com/v4abcd-some-title.html")), null);
  const bilibili = detectProvider(new URL("https://player.bilibili.com/player.html?bvid=BV1xx411c7mD&page=1"));
  assert.equal(bilibili.parse?.(new URL("https://player.bilibili.com/player.html?bvid=BV1xx411c7mD&page=1"))?.id, "BV1xx411c7mD");
});

test("instagram is saved but opens on site", async () => {
  const r = await resolveVideoUrl("https://www.instagram.com/reel/Cabc123/?igsh=xyz");
  assert.equal(r.provider, "instagram");
  assert.equal(r.canonical_url, "https://www.instagram.com/reel/Cabc123/");
  assert.equal(r.embeddable, false);
  assert.ok(r.warnings.some((w) => w.includes("Meta developer app")));
  assert.equal(r.title, "instagram.com");
});
