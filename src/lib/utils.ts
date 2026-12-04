// Small helpers shared by server and client code.

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

// 65 -> "1:05", 3725 -> "1:02:05"
export function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// "3 days ago", "2 months ago"
export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Math.max(0, Date.now() - then) / 1000;
  // Coarse under a minute so server and client render the same text.
  if (diff < 60) return "just now";
  const units: Array<[number, Intl.RelativeTimeFormatUnit]> = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.345, "week"],
    [12, "month"],
    [Number.POSITIVE_INFINITY, "year"],
  ];
  let value = diff;
  let unit: Intl.RelativeTimeFormatUnit = "second";
  for (const [size, u] of units) {
    unit = u;
    if (value < size) break;
    value /= size;
  }
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  return rtf.format(-Math.floor(value), unit);
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export const PROVIDER_LABELS: Record<string, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  tiktok: "TikTok",
  dailymotion: "Dailymotion",
  loom: "Loom",
  streamable: "Streamable",
  twitch: "Twitch",
  x: "X",
  instagram: "Instagram",
  facebook: "Facebook",
  reddit: "Reddit",
  rumble: "Rumble",
  wistia: "Wistia",
  bilibili: "Bilibili",
  aparat: "Aparat",
  file: "Video file",
  other: "Web",
};

export function providerLabel(provider: string, url?: string): string {
  if (provider === "other" && url) return hostnameOf(url) || "Web";
  return PROVIDER_LABELS[provider] ?? provider;
}
