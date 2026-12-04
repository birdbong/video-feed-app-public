# Video Feed

Paste a video link, it gets added to a collection, and your collections show up as a YouTube-style feed. Videos stream from the source in an embedded player. Nothing is downloaded.

Setup instructions are in [SETUP.md](./SETUP.md).

## What it does

- Paste any video link. Metadata (title, thumbnail, author, duration where available) is fetched server-side through oEmbed, with Open Graph tags as the fallback.
- Save it into one or more collections and add tags. A video can live in several collections.
- The feed is a responsive grid: 1 column on phones, up to 4 on wide screens, newest first.
- Tap a card and the player loads in place. One video plays at a time.
- Filter by collection, tag, or both. Search titles.
- Links from sites that are not video providers still play inline when the page embeds a player (YouTube, Vimeo, Brightcove, an HLS stream, a plain `<video>` tag, and so on): the resolver looks inside the page for it.
- Links that cannot be embedded are still saved as a card marked "opens on site". If the site allows framing, you can choose to show the page itself inside the card instead.
- Edit the title, thumbnail, notes, collections, and tags after saving. Delete videos, rename or delete collections and tags.
- Sign in with an email link or Google. Each user only ever sees their own library (Postgres row-level security).

## Stack

- Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4
- Supabase: Postgres, Auth, row-level security
- Deployed on Vercel

## Project layout

```
supabase/schema.sql          tables, view, triggers, RLS policies (run once in Supabase)
supabase/test/               local-only checks for the schema against plain Postgres
src/proxy.ts                 refreshes the session cookie, sends signed-out visitors to /login
src/app/login                sign-in page and server actions (magic link, Google, sign out)
src/app/auth/{callback,confirm}   finish a sign-in
src/app/(app)/page.tsx       the feed
src/app/(app)/add            paste-a-link flow
src/app/(app)/collections    manage collections
src/app/(app)/tags           manage tags
src/app/(app)/actions.ts     all database writes (server actions)
src/app/api/resolve          POST { url } -> metadata for the preview
src/lib/metadata/            link resolver: providers, oEmbed, Open Graph, SSRF-safe fetch
src/lib/data.ts              feed queries
src/lib/supabase/            Supabase clients (browser, server, proxy)
src/components/              UI
src/types/database.ts        hand-written types matching schema.sql
scripts/                     offline tests and a CLI for the resolver
```

## How a link becomes a card

- The URL is cleaned (tracking parameters removed) and matched against known providers: YouTube, Vimeo, TikTok, Dailymotion, Loom, Streamable, Wistia, Twitch, X, Reddit, Rumble, Bilibili, plus direct video files.
- Known providers have an oEmbed endpoint, which supplies title, author, and thumbnail. Unknown sites get their page fetched: an oEmbed discovery link is used when present, then Open Graph and Twitter card tags.
- When the browser-style fetch comes back without Open Graph tags (Reddit does this), the page is fetched once more as a link-preview crawler, which is what gets those sites to hand over a title and thumbnail.
- The inline player URL is built per provider (with autoplay), or taken from the oEmbed iframe, or from `og:video` / `twitter:player`.
- If none of that finds a player, the page itself is searched (`src/lib/metadata/page-scan.ts`): JSON-LD `VideoObject` data, iframes pointing at known players (YouTube, Vimeo, Brightcove, JW Player, Wistia, Cloudflare Stream, and so on), YouTube and Vimeo ids sitting in scripts (the YouTube IFrame API pattern that webcam sites use), `<video>` / `<source>` tags, and raw `.m3u8` / `.mp4` URLs. The best candidate becomes the card's player and the preview says where it came from.
- Pages with no player at all but no rule against framing (`X-Frame-Options` / `frame-ancestors`) get a "show the page itself inside the card" option on the add screen. That iframe is sandboxed so the page cannot navigate the app away.
- Every outbound fetch goes through `safeFetch`, which refuses private and loopback addresses, follows redirects one hop at a time, times out, and caps the response size. This matters once the app is public.
- The result is stored on the `videos` row (`embed_url`, `embed_kind`, `embed_html`, `embeddable`), so the feed never has to fetch anything again. "Refresh player" in a card's menu runs the resolver again for that link and stores what it finds now, including a better title or thumbnail when the site offers one. Anything the resolver cannot find keeps its current value, and a hand-edited title can be put back with Edit.

## Known limits

- Instagram and Facebook need a Meta developer app to embed. Those cards open on the source site.
- X (Twitter) embeds are hit or miss; the card uses X's own embed frame and may show a blank box for some posts.
- Direct `.mp4` / `.webm` files play in the native player. `.m3u8` streams play through hls.js (Safari plays them natively), but only when the stream's server allows cross-site playback (CORS); when it does not, the card says so and offers the link. `.mpd` (DASH) streams open on site.
- A player found inside a page is that page's own choice of player, so the card plays whatever the page embeds. If a site swaps its player later, use "Refresh player" on the card.
- Pages built entirely in JavaScript (no player in the HTML at all) still end up as "opens on site" cards, or as a framed page if the site allows framing.
- YouTube's oEmbed has no duration, so the watch page is read for it. If YouTube blocks the request the badge is simply missing.
- TikTok thumbnail URLs expire after a while. The card falls back to a placeholder when that happens. Caching thumbnails in Supabase Storage would fix it.
- Twitch embeds require an https page (or localhost), which Vercel provides.
- Supabase's built-in mailer sends its default template only (no 6-digit code, link is single-use and tied to the requesting browser). Connect custom SMTP to change that; SETUP.md has the details.

## Ideas for later

- Drag to reorder within a collection (the `position` column is already there).
- Cache thumbnails in Supabase Storage so they never expire.
- A headless-browser fallback for JavaScript-only pages (would need a separate service; Vercel functions cannot run a browser cheaply).
- Share target / PWA so "Share to Video Feed" works from a phone.
- Before a public launch: rate-limit `/api/resolve`, add a content security policy, and consider proxying thumbnails.

## Commands

- `npm run dev` local server on http://localhost:3000
- `npm run build` production build
- `npm run typecheck`, `npm run lint`, `npm test`
- `npm run resolve "<url>"` print what the resolver finds for a link
