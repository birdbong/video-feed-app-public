"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { withTwitchParent } from "@/lib/metadata/providers";
import type { FeedVideo } from "@/types/database";

// Wraps raw oEmbed html in a minimal document for a sandboxed srcdoc iframe.
function wrapHtml(html: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>html,body{margin:0;padding:0;background:#000;color:#fff;color-scheme:dark}iframe,video{max-width:100%}</style></head><body>${html}</body></html>`;
}

const isHlsUrl = (url: string) => /\.m3u8(\?|#|$)/i.test(url);

function sameUrl(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    return ua.host === ub.host && ua.pathname.replace(/\/+$/, "") === ub.pathname.replace(/\/+$/, "");
  } catch {
    return a === b;
  }
}

// <video> for files, with hls.js attached for .m3u8 streams when the browser
// cannot play them natively (Safari can, Chrome and Firefox cannot).
function NativeVideo({ src, poster, sourceUrl }: { src: string; poster: string | null; sourceUrl: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const hls = isHlsUrl(src);

  useEffect(() => {
    const el = ref.current;
    if (!el || !hls) return;
    if (el.canPlayType("application/vnd.apple.mpegurl")) {
      el.src = src;
      el.play().catch(() => {});
      return;
    }
    let cancelled = false;
    let instance: { destroy: () => void } | null = null;
    import("hls.js").then(({ default: Hls }) => {
      if (cancelled || !ref.current) return;
      if (!Hls.isSupported()) {
        setFailed("This browser cannot play live streams.");
        return;
      }
      const h = new Hls({ enableWorker: true });
      instance = h;
      h.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          setFailed("This stream only allows playback on its own site.");
          h.destroy();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          h.recoverMediaError();
        } else {
          setFailed("This stream could not be played.");
          h.destroy();
        }
      });
      h.loadSource(src);
      h.attachMedia(ref.current);
      h.on(Hls.Events.MANIFEST_PARSED, () => {
        ref.current?.play().catch(() => {});
      });
    });
    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, [src, hls]);

  if (failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-black px-4 text-center text-sm text-white/80">
        <p>{failed}</p>
        <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          Open on the site
        </a>
      </div>
    );
  }

  return (
    <video
      ref={ref}
      src={hls ? undefined : src}
      poster={poster ?? undefined}
      controls
      autoPlay
      playsInline
      onError={() => {
        if (!hls) setFailed("This video could not be played here.");
      }}
      className="h-full w-full bg-black"
    />
  );
}

export function Player({ video }: { video: FeedVideo }) {
  const kind = video.embed_kind ?? (video.provider === "file" ? "video" : video.embed_html ? "html" : "iframe");
  const title = video.title ?? "Video";
  // "Show the page inside the card" embeds: the page itself, not a player.
  // Keep it from navigating our tab away.
  const wholePage = kind === "iframe" && sameUrl(video.embed_url, video.url);

  const iframeSrc = useMemo(() => {
    if (kind !== "iframe" || !video.embed_url) return null;
    const hostname = typeof window !== "undefined" ? window.location.hostname : "localhost";
    return withTwitchParent(video.embed_url, hostname);
  }, [kind, video.embed_url]);

  if (kind === "video" && video.embed_url) {
    return <NativeVideo src={video.embed_url} poster={video.thumbnail_url} sourceUrl={video.url} />;
  }

  if (kind === "html" && video.embed_html) {
    return (
      <iframe
        title={title}
        srcDoc={wrapHtml(video.embed_html)}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        className="h-full w-full bg-black"
      />
    );
  }

  if (iframeSrc) {
    return (
      <iframe
        title={title}
        src={iframeSrc}
        sandbox={
          wholePage
            ? "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"
            : undefined
        }
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write; web-share"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="h-full w-full bg-black"
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-black text-sm text-white/70">
      This video cannot be played inline.
    </div>
  );
}
