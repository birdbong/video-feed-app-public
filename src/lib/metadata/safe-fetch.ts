import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// A fetch for user-supplied URLs. It refuses private and loopback addresses
// (so the server cannot be pointed at itself or the internal network), follows
// redirects one hop at a time re-checking each target, times out, and caps how
// much of the body it reads.

export class FetchBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FetchBlockedError";
  }
}

const MAX_REDIRECTS = 5;

// Indirection so tests can swap the resolver out.
export const dns = { lookup };

export const BROWSER_HEADERS: Record<string, string> = {
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
  "accept-language": "en-US,en;q=0.9",
};

// Some sites (Reddit, for one) only put Open Graph tags in the HTML they serve
// to link-preview crawlers. This is the user agent Facebook's crawler sends.
export const CRAWLER_USER_AGENT = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

// Response headers worth handing back to callers (frameability checks, sniffing).
const KEPT_HEADERS = ["x-frame-options", "content-security-policy", "content-type", "content-length", "server"];

function isPrivateIPv4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPrivateIPv6(ip: string): boolean {
  const v = ip.toLowerCase();
  if (v === "::" || v === "::1") return true;
  if (v.startsWith("::ffff:")) {
    const v4 = v.slice(7);
    return isIP(v4) === 4 ? isPrivateIPv4(v4) : true;
  }
  if (/^f[cd]/.test(v)) return true; // fc00::/7 unique local
  if (/^fe[89ab]/.test(v)) return true; // fe80::/10 link local
  if (/^ff/.test(v)) return true; // multicast
  if (v.startsWith("64:ff9b:") || v.startsWith("2002:")) return true; // NAT64, 6to4
  return false;
}

export async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    throw new FetchBlockedError("Links to local addresses are not allowed.");
  }
  const kind = isIP(host);
  if (kind === 4) {
    if (isPrivateIPv4(host)) throw new FetchBlockedError("Links to private addresses are not allowed.");
    return;
  }
  if (kind === 6) {
    if (isPrivateIPv6(host)) throw new FetchBlockedError("Links to private addresses are not allowed.");
    return;
  }
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new FetchBlockedError(`Could not look up ${host}.`);
  }
  if (addresses.length === 0) throw new FetchBlockedError(`Could not look up ${host}.`);
  for (const a of addresses) {
    const bad = a.family === 4 ? isPrivateIPv4(a.address) : isPrivateIPv6(a.address);
    if (bad) throw new FetchBlockedError("Links to private addresses are not allowed.");
  }
}

export type SafeFetchOptions = {
  method?: "GET" | "HEAD";
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
  // When true, the body is not read (useful for resolving short links).
  skipBody?: boolean;
};

export type SafeFetchResult = {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  // Lower-cased names, only the ones in KEPT_HEADERS.
  headers: Record<string, string>;
  body: string;
};

function keptHeaders(response: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of KEPT_HEADERS) {
    const value = response.headers.get(name);
    if (value) out[name] = value;
  }
  return out;
}

async function readBodyCapped(response: Response, maxBytes: number): Promise<string> {
  const contentType = response.headers.get("content-type") ?? "";
  const charsetMatch = contentType.match(/charset=([^;]+)/i);
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charsetMatch ? charsetMatch[1].trim().replace(/^["']|["']$/g, "") : "utf-8");
  } catch {
    decoder = new TextDecoder("utf-8");
  }

  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const slice = chunk.subarray(0, Math.max(0, merged.length - offset));
    merged.set(slice, offset);
    offset += slice.length;
    if (offset >= merged.length) break;
  }
  return decoder.decode(merged);
}

export async function safeFetch(input: string | URL, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const maxBytes = options.maxBytes ?? 1_500_000;
  let current = new URL(typeof input === "string" ? input : input.toString());

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (current.protocol !== "http:" && current.protocol !== "https:") {
      throw new FetchBlockedError("Only http and https links are supported.");
    }
    await assertPublicHost(current.hostname);

    const response = await fetch(current.toString(), {
      method: options.method ?? "GET",
      headers: { ...BROWSER_HEADERS, ...(options.headers ?? {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      response.body?.cancel().catch(() => {});
      if (!location) break;
      current = new URL(location, current);
      continue;
    }

    const contentType = response.headers.get("content-type") ?? "";
    const headers = keptHeaders(response);
    const body = options.skipBody || options.method === "HEAD" ? "" : await readBodyCapped(response, maxBytes);
    if (options.skipBody) response.body?.cancel().catch(() => {});
    return { ok: response.ok, status: response.status, finalUrl: current.toString(), contentType, headers, body };
  }

  throw new FetchBlockedError("Too many redirects.");
}

export async function safeFetchJson<T = unknown>(
  input: string | URL,
  options: SafeFetchOptions = {},
): Promise<T | null> {
  const res = await safeFetch(input, {
    ...options,
    headers: { accept: "application/json", ...(options.headers ?? {}) },
  });
  if (!res.ok || !res.body) return null;
  try {
    return JSON.parse(res.body) as T;
  } catch {
    return null;
  }
}
