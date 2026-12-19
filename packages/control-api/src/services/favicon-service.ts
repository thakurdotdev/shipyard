/**
 * Resolves and caches favicons for websites listed by the connected Umami account.
 * Only hosts explicitly registered via `allowHosts` may be fetched, preventing arbitrary
 * outbound requests (SSRF).
 */

function normalizeHost(value: string | null | undefined): string | null {
  if (!value) return null;
  const host = value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  return host || null;
}

const POSITIVE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4_000;
const MAX_ICON_BYTES = 256 * 1024;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_CACHE_ENTRIES = 200;

export interface CachedFavicon {
  body: Uint8Array;
  contentType: string;
}

type CacheEntry = { at: number; value: CachedFavicon | null };

const cache = new Map<string, CacheEntry>();
const allowedHosts = new Set<string>();
const inflight = new Map<string, Promise<CachedFavicon | null>>();

/** Prefer vector/PNG icons, fall back to `.ico` or apple-touch-icon. */
export function pickIconHrefs(html: string): string[] {
  const ranked: { score: number; href: string }[] = [];
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = tag.match(/\brel\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const relVal = (rel?.[1] ?? rel?.[2] ?? '').toLowerCase();
    if (!relVal.includes('icon')) continue;
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim();
    if (!href) continue;
    const typeMatch = tag.match(/\btype\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const type = (typeMatch?.[1] ?? typeMatch?.[2] ?? '').toLowerCase();
    let score = 10;
    if (type.includes('svg') || /\.svg(\?|$)/i.test(href)) score = 100;
    else if (type.includes('png') || /\.png(\?|$)/i.test(href)) score = 80;
    else if (relVal.includes('apple-touch-icon')) score = 60;
    else if (href.startsWith('data:image/')) score = 50;
    else if (relVal === 'icon' || relVal.includes('shortcut icon')) score = 40;
    ranked.push({ score, href });
  }
  return ranked.sort((a, b) => b.score - a.score).map((item) => item.href);
}

export function decodeDataImage(dataUrl: string): CachedFavicon | null {
  const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+)(;charset=[^;,]+)?(;base64)?,(.*)$/i);
  if (!match) return null;
  const contentType = match[1].toLowerCase();
  const isBase64 = Boolean(match[3]);
  const payload = match[4];
  try {
    const body = isBase64
      ? new Uint8Array(Buffer.from(payload, 'base64'))
      : new Uint8Array(Buffer.from(decodeURIComponent(payload), 'utf8'));
    if (body.byteLength === 0 || body.byteLength > MAX_ICON_BYTES) return null;
    return { body, contentType };
  } catch {
    return null;
  }
}

function normalizeContentType(header: string | null, url: string): string | null {
  const raw = (header ?? '').split(';')[0].trim().toLowerCase();
  if (raw.startsWith('image/')) return raw;
  if (raw === '' || raw === 'application/octet-stream') {
    if (/\.svg(\?|$)/i.test(url)) return 'image/svg+xml';
    if (/\.png(\?|$)/i.test(url)) return 'image/png';
    if (/\.ico(\?|$)/i.test(url)) return 'image/x-icon';
    if (/\.webp(\?|$)/i.test(url)) return 'image/webp';
  }
  return null;
}

async function fetchImage(url: string, allowedOrigin: string): Promise<CachedFavicon | null> {
  if (url.startsWith('data:')) return decodeDataImage(url);
  let target: URL;
  try {
    target = new URL(url, allowedOrigin);
  } catch {
    return null;
  }
  // Only follow HTTPS URLs on the site's own host (prevents redirect/markup SSRF).
  if (target.protocol !== 'https:' || target.origin !== allowedOrigin) return null;
  try {
    const response = await fetch(target.href, {
      redirect: 'manual',
      headers: { Accept: 'image/*,*/*;q=0.5', 'User-Agent': 'ShipYard favicon fetcher' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const contentType = normalizeContentType(response.headers.get('content-type'), target.href);
    if (!contentType) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ICON_BYTES) return null;
    return { body: bytes, contentType };
  } catch {
    return null;
  }
}

async function resolve(host: string): Promise<CachedFavicon | null> {
  const origin = `https://${host}`;
  let html = '';
  try {
    const response = await fetch(`${origin}/`, {
      redirect: 'follow',
      headers: { Accept: 'text/html', 'User-Agent': 'ShipYard favicon fetcher' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.ok) {
      html = (await response.text()).slice(0, MAX_HTML_BYTES);
    }
  } catch {
    // Fall through to /favicon.ico.
  }

  const candidates = [...pickIconHrefs(html).slice(0, 5), `${origin}/favicon.ico`];
  for (const href of candidates) {
    const icon = await fetchImage(href, origin);
    if (icon) return icon;
  }
  return null;
}

function setCached(host: string, value: CachedFavicon | null) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(host, { at: Date.now(), value });
}

export const FaviconService = {
  allowHosts(domains: (string | null | undefined)[]) {
    for (const domain of domains) {
      const host = normalizeHost(domain);
      if (host) allowedHosts.add(host);
    }
  },

  isAllowed(domain: string | null | undefined): string | null {
    const host = normalizeHost(domain);
    return host && allowedHosts.has(host) ? host : null;
  },

  async get(domain: string): Promise<CachedFavicon | null> {
    const host = this.isAllowed(domain);
    if (!host) return null;
    const hit = cache.get(host);
    if (hit) {
      const ttl = hit.value ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS;
      if (Date.now() - hit.at < ttl) return hit.value;
    }
    const existing = inflight.get(host);
    if (existing) return existing;
    const promise = resolve(host)
      .then((value) => {
        setCached(host, value);
        return value;
      })
      .finally(() => inflight.delete(host));
    inflight.set(host, promise);
    return promise;
  },

  _resetForTests() {
    cache.clear();
    allowedHosts.clear();
    inflight.clear();
  },
};
