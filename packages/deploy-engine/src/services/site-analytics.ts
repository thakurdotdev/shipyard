/**
 * Web analytics (Umami) for a site, added by nginx rather than by the app: the tracker tag is
 * inserted before `</head>` of every HTML page the site serves, so it works for any framework
 * without code changes and can be switched on and off without a redeploy.
 */
export interface SiteAnalytics {
  /** Full URL of the tracker script, e.g. https://umami.example.com/script.js */
  src: string;
  /** The Umami website ID the page views are recorded under. */
  websiteId: string;
}

/**
 * The script URL and ID end up inside a quoted nginx string and an HTML attribute, so only
 * plain https URLs and UUIDs are accepted: no quotes, `$`, backslashes or whitespace.
 */
const SCRIPT_URL = /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?\/[A-Za-z0-9._~/-]*$/;
const WEBSITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Analytics settings from a request or a config marker; throws on anything unsafe. */
export function parseSiteAnalytics(value: unknown): SiteAnalytics | null {
  if (value === null) return null;
  if (typeof value !== 'object') throw new Error('Invalid analytics settings');
  const { src, websiteId } = value as Record<string, unknown>;
  if (typeof src !== 'string' || !SCRIPT_URL.test(src)) {
    throw new Error('Analytics script must be a plain https:// URL');
  }
  if (typeof websiteId !== 'string' || !WEBSITE_ID.test(websiteId)) {
    throw new Error('Analytics website ID must be a UUID');
  }
  return { src, websiteId: websiteId.toLowerCase() };
}

export function analyticsTag(analytics: SiteAnalytics): string {
  return `<script defer src="${analytics.src}" data-website-id="${analytics.websiteId}"></script>`;
}

/**
 * The page nginx serves for `html`, exactly as the `sub_filter` from
 * {@link analyticsServerDirectives} rewrites it: the first `</head>`, matched without regard
 * to case, becomes the tag followed by a lowercase `</head>`.
 */
export function injectAnalytics(html: string, analytics: SiteAnalytics | null): string {
  if (!analytics) return html;
  return html.replace(/<\/head>/i, () => `${analyticsTag(analytics)}</head>`);
}

/** Variable holding the tag; locations that must not be tracked set it to "". */
const VARIABLE = '$shipyard_analytics';

/** Server-level directives: every HTML response of the site gets the tracker. */
export function analyticsServerDirectives(analytics: SiteAnalytics | null): string {
  if (!analytics) return '';
  return `
    # Umami analytics (managed by ShipYard)
    set ${VARIABLE} '${analyticsTag(analytics)}';
    sub_filter '</head>' '${VARIABLE}</head>';
    sub_filter_once on;
`;
}

/**
 * For the dashboard preview and the password page: these are not visits to the site.
 * Must come before any `rewrite ... break` in the location, which stops `set` from running.
 */
export function analyticsOff(analytics: SiteAnalytics | null): string {
  return analytics ? `set ${VARIABLE} "";` : '';
}

/**
 * Proxied apps often compress their own responses (Next.js does), and nginx cannot rewrite
 * compressed bodies, so the app is asked for plain ones. Nginx compresses them again itself
 * when gzip is on.
 */
export function analyticsProxyHeaders(analytics: SiteAnalytics | null): string {
  return analytics ? 'proxy_set_header Accept-Encoding "";' : '';
}
