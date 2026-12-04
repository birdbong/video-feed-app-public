// Tiny HTML helpers for reading <meta>, <link> and <title> tags without a parser.

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  copy: "©",
  reg: "®",
  trade: "™",
};

// Some sites double-encode ("&amp;amp;"), so decode until the text stops changing.
export function decodeEntities(text: string): string {
  let current = text;
  for (let i = 0; i < 3; i++) {
    const next = decodeOnce(current);
    if (next === current) break;
    current = next;
  }
  return current;
}

function decodeOnce(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    const e = entity.toLowerCase();
    if (e.startsWith("#x")) {
      const code = Number.parseInt(e.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    if (e.startsWith("#")) {
      const code = Number.parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[e] ?? whole;
  });
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

type Attrs = Record<string, string>;

function parseAttributes(tag: string): Attrs {
  const attrs: Attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  // Skip the tag name.
  const body = tag.replace(/^<\s*[a-zA-Z][^\s/>]*/, "");
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const name = m[1].toLowerCase();
    const value = m[2] ?? m[3] ?? m[4] ?? "";
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function collectTags(html: string, tagName: string): Attrs[] {
  const re = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  const out: Attrs[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(parseAttributes(m[0]));
  return out;
}

export type PageMeta = {
  metas: Attrs[];
  links: Attrs[];
  title: string | null;
};

// Only the head matters and pages can be huge, so look at the first chunk.
export function readPageMeta(html: string): PageMeta {
  const headEnd = html.search(/<\/head\s*>/i);
  const slice = html.slice(0, headEnd > 0 ? headEnd : Math.min(html.length, 400_000));
  const titleMatch = slice.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return {
    metas: collectTags(slice, "meta"),
    links: collectTags(slice, "link"),
    title: titleMatch ? stripTags(titleMatch[1]) || null : null,
  };
}

// First <meta property|name=key content=...>, checking keys in order.
export function meta(page: PageMeta, ...keys: string[]): string | null {
  for (const key of keys) {
    const k = key.toLowerCase();
    const hit = page.metas.find(
      (m) => (m.property?.toLowerCase() === k || m.name?.toLowerCase() === k || m.itemprop?.toLowerCase() === k) && m.content,
    );
    if (hit?.content) return hit.content.trim();
  }
  return null;
}

export function oembedDiscoveryUrl(page: PageMeta): string | null {
  const link = page.links.find(
    (l) =>
      (l.type?.toLowerCase() === "application/json+oembed" ||
        l.type?.toLowerCase() === "text/json+oembed") &&
      l.href,
  );
  return link?.href ?? null;
}

export function firstIframeSrc(html: string | null | undefined): string | null {
  if (!html) return null;
  const m = html.match(/<iframe\b[^>]*\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
  const src = m?.[1] ?? m?.[2];
  return src ? decodeEntities(src) : null;
}

export function hasScriptTag(html: string | null | undefined): boolean {
  return !!html && /<script\b/i.test(html);
}
