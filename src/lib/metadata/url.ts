// URL cleanup shared by the resolver and the providers.

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "igsh",
  "ref_src",
  "ref_url",
  "_ga",
  "_gl",
]);

export class InvalidUrlError extends Error {
  constructor(message = "That does not look like a valid link.") {
    super(message);
    this.name = "InvalidUrlError";
  }
}

// Accepts what people paste (with or without a scheme, with whitespace) and
// returns a URL object, or throws InvalidUrlError.
export function normalizeUrl(input: string): URL {
  let raw = (input ?? "").trim();
  if (!raw) throw new InvalidUrlError("Paste a link first.");
  // Grab the first URL-looking token if a whole sentence was pasted.
  const match = raw.match(/https?:\/\/[^\s<>"']+/i);
  if (match) raw = match[0];
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new InvalidUrlError();
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new InvalidUrlError("Only http and https links are supported.");
  }
  if (!url.hostname.includes(".") && url.hostname !== "localhost") {
    throw new InvalidUrlError();
  }
  url.hash = url.hash && /^#t=/.test(url.hash) ? url.hash : "";
  url.hostname = url.hostname.toLowerCase();
  return url;
}

// Removes analytics parameters (plus any extra keys given). Keeps everything else.
export function stripTracking(url: URL, extraKeys: string[] = []): URL {
  const out = new URL(url.toString());
  const extra = new Set(extraKeys.map((k) => k.toLowerCase()));
  for (const key of Array.from(out.searchParams.keys())) {
    const k = key.toLowerCase();
    if (TRACKING_PARAMS.has(k) || extra.has(k)) out.searchParams.delete(key);
  }
  return out;
}

// "1h2m3s" | "90" | "90s" -> seconds
export function parseTimeOffset(value: string | null | undefined): number | null {
  if (!value) return null;
  const v = value.trim();
  if (/^\d+$/.test(v)) return Number(v);
  const m = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

export function fileExtension(url: URL): string {
  const m = url.pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  return m ? m[1] : "";
}
