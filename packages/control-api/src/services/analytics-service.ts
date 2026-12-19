import { config } from '@shipyard/config';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '../db';
import { projects } from '../db/schema';
import { deployEngineFetch } from './deploy-engine-client';
import { siteNameFor } from './domain-names';
import {
  UmamiError,
  UmamiService,
  type UmamiMetricItem,
  type UmamiSeries,
  type UmamiStats,
  type UmamiTopPage,
  type UmamiWebsite,
} from './umami-service';
import { FaviconService } from './favicon-service';

const IS_PLATFORM_PROD = config.isProduction;

/**
 * Per-project web analytics, in two independent parts:
 *  - the project is *linked* to a website in Umami (`umami_website_id`): a new one, or one
 *    that already existed, so the dashboard can show its numbers;
 *  - optionally nginx *adds the tracker* to the site's HTML pages (`analytics_enabled`, see
 *    the Deploy Engine's site-analytics.ts). Sites that load Umami from their own code are
 *    linked without it, or they would count every visit twice.
 */

export class AnalyticsError extends Error {}

/** What the Deploy Engine needs to add the tracker; mirrors its SiteAnalytics. */
export interface SiteAnalytics {
  src: string;
  websiteId: string;
}

export interface AnalyticsSettings {
  /** Umami is connected in Settings → Analytics (Umami). */
  configured: boolean;
  /** nginx adds the tracker to the site's pages. */
  enabled: boolean;
  website_id: string | null;
  /** The linked website's name and domain; null when unlinked or Umami can't be reached. */
  website: UmamiWebsite | null;
  /** The project's page in Umami. */
  dashboard_url: string | null;
  /** False on development servers, where nginx does not sit in front of apps. */
  enforced: boolean;
}

export const STATS_RANGES = {
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
} as const;
export type StatsRange = keyof typeof STATS_RANGES;

export interface AnalyticsStats extends UmamiStats {
  range: StatsRange;
  /** The same numbers for the period just before, to show the trend. */
  previous: UmamiStats;
  top_pages: UmamiTopPage[];
}

export interface AnalyticsSiteDetails {
  website_id: string;
  range: StatsRange;
  active: number;
  stats: UmamiStats & { previous: UmamiStats };
  unit: 'hour' | 'day';
  series: UmamiSeries;
  top_pages: UmamiTopPage[];
  referrers: UmamiMetricItem[];
  countries: UmamiMetricItem[];
  devices: UmamiMetricItem[];
  browsers: UmamiMetricItem[];
  os: UmamiMetricItem[];
}

const detailsCache = new Map<string, { at: number; data: AnalyticsSiteDetails }>();

function cachedDetails(key: string): AnalyticsSiteDetails | null {
  const hit = detailsCache.get(key);
  return hit && Date.now() - hit.at < STATS_TTL_MS ? hit.data : null;
}

function cacheDetails(key: string, data: AnalyticsSiteDetails) {
  const now = Date.now();
  for (const [k, v] of detailsCache) if (now - v.at >= STATS_TTL_MS) detailsCache.delete(k);
  detailsCache.set(key, { at: now, data });
}

/**
 * Numbers are cached briefly: the Overview and Analytics tabs both ask, and each answer
 * costs Umami three queries. A minute old is fresh enough for visitor counts.
 */
const STATS_TTL_MS = 60_000;
const statsCache = new Map<string, { at: number; stats: AnalyticsStats }>();

function cachedStats(key: string): AnalyticsStats | null {
  const hit = statsCache.get(key);
  return hit && Date.now() - hit.at < STATS_TTL_MS ? hit.stats : null;
}

function cacheStats(key: string, stats: AnalyticsStats) {
  const now = Date.now();
  for (const [k, v] of statsCache) if (now - v.at >= STATS_TTL_MS) statsCache.delete(k);
  statsCache.set(key, { at: now, stats });
}

export interface WebsiteChoices {
  websites: UmamiWebsite[];
  /** The website the live site already loads, else the only one with the project's domain. */
  suggested_id: string | null;
  suggested_reason: 'site' | 'domain' | null;
}

export interface SiteTracker {
  /** False when the live site could not be fetched. */
  reachable: boolean;
  /** Umami website IDs the site's own code loads (the tracker nginx adds is not counted). */
  app_website_ids: string[];
}

export interface LinkExistingResult {
  linked: {
    project_id: string;
    project_name: string;
    website_name: string;
    via: 'site' | 'domain';
  }[];
  unmatched: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `data-website-id="…"` as an HTML attribute, or as a prop in a serialized (RSC) payload. */
const TRACKER_ID =
  /data-website-id\\?["']?\s*[:=]\s*\\?["']?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
/**
 * In a script bundle the tracker is usually built at run time, e.g.
 * `setAttribute("data-website-id","…")` or `dataset.websiteId = "…"`.
 */
const SCRIPT_TRACKER_ID =
  /(?:data-website-id|websiteId)[^0-9a-f]{0,20}([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;
const SITE_CHECK_TIMEOUT_MS = 5000;
/** Scripts read when the page itself has no tracker: enough for an SPA's entry bundle. */
const MAX_SCRIPTS = 8;
const MAX_SCRIPT_BYTES = 5_000_000;

/** `https://www.Example.com:443/x` and `example.com` name the same site. */
export function normalizeHost(value: string | null | undefined): string | null {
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

/** Umami website IDs in a page's HTML, once per occurrence. */
export function trackerIdsIn(html: string): string[] {
  return [...html.matchAll(TRACKER_ID)].map((match) => match[1].toLowerCase());
}

/** Umami website IDs a script bundle sets on a tracker it creates. */
export function trackerIdsInScript(js: string): string[] {
  return [...js.matchAll(SCRIPT_TRACKER_ID)].map((match) => match[1].toLowerCase());
}

/** The page's own scripts (same origin), in page order. */
export function scriptUrlsIn(html: string, pageUrl: string): string[] {
  const origin = new URL(pageUrl).origin;
  const urls = new Set<string>();
  for (const match of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)) {
    try {
      const url = new URL(match[1], pageUrl);
      if (url.origin === origin) urls.add(url.href);
    } catch {
      // Not a URL.
    }
  }
  return [...urls];
}

/** The only website whose domain is the project's, or null (none, or ambiguous). */
export function matchByDomain(
  websites: UmamiWebsite[],
  domain: string | null | undefined,
): UmamiWebsite | null {
  const host = normalizeHost(domain);
  if (!host) return null;
  const matches = websites.filter((w) => normalizeHost(w.domain) === host);
  return matches.length === 1 ? matches[0] : null;
}

function asAnalyticsError(error: unknown): unknown {
  return error instanceof UmamiError ? new AnalyticsError(error.message) : error;
}

type ProjectRow = typeof projects.$inferSelect;
type AnalyticsProject = Pick<
  ProjectRow,
  'id' | 'name' | 'domain' | 'port' | 'analytics_enabled' | 'umami_website_id'
>;

export const AnalyticsService = {
  /** The tracker for a project's site, or null when it should have none. */
  siteAnalytics(
    project: Pick<ProjectRow, 'analytics_enabled' | 'umami_website_id'>,
  ): SiteAnalytics | null {
    const src = UmamiService.scriptSrc();
    if (!project.analytics_enabled || !project.umami_website_id || !src) return null;
    return { src, websiteId: project.umami_website_id };
  },

  async forProject(projectId: string): Promise<SiteAnalytics | null> {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
      columns: { analytics_enabled: true, umami_website_id: true },
    });
    return project ? this.siteAnalytics(project) : null;
  },

  /** The stored setting, with the linked website's name looked up in Umami (best effort). */
  async describe(
    project: Pick<ProjectRow, 'analytics_enabled' | 'umami_website_id'>,
  ): Promise<AnalyticsSettings> {
    const websiteId = project.umami_website_id;
    const configured = UmamiService.isConfigured();
    let website: UmamiWebsite | null = null;
    if (websiteId && configured) {
      website = await UmamiService.getWebsite(websiteId).catch((error) => {
        console.warn(`[Analytics] Could not look up Umami website ${websiteId}`, error);
        return null;
      });
    }
    return {
      configured,
      enabled: project.analytics_enabled,
      website_id: websiteId,
      website,
      dashboard_url: websiteId ? UmamiService.websiteUrl(websiteId) : null,
      enforced: IS_PLATFORM_PROD,
    };
  },

  /**
   * The website for a project that has none (or whose website was deleted in Umami): the
   * existing one with the project's domain when there is exactly one, else a new one.
   */
  async ensureWebsite(project: AnalyticsProject): Promise<string> {
    if (project.umami_website_id && (await UmamiService.websiteExists(project.umami_website_id))) {
      return project.umami_website_id;
    }
    const existing = matchByDomain(await UmamiService.listWebsites(), project.domain);
    if (existing) return existing.id;
    return UmamiService.createWebsite(project.name, project.domain ?? project.name);
  },

  /** Umami website IDs the live site loads from its own code. */
  async siteTracker(
    project: Pick<ProjectRow, 'domain' | 'analytics_enabled' | 'umami_website_id'>,
  ): Promise<SiteTracker> {
    if (!project.domain) return { reachable: false, app_website_ids: [] };
    const pageUrl = `https://${project.domain}/`;
    const get = (url: string, accept: string) =>
      fetch(url, {
        redirect: 'follow',
        headers: { Accept: accept, 'User-Agent': 'ShipYard analytics check' },
        signal: AbortSignal.timeout(SITE_CHECK_TIMEOUT_MS),
      });
    let html: string;
    try {
      html = (await (await get(pageUrl, 'text/html')).text()).slice(0, 2_000_000);
    } catch {
      return { reachable: false, app_website_ids: [] };
    }
    const ids = trackerIdsIn(html);
    // One occurrence of the linked ID is nginx's own tag while it adds the tracker.
    if (this.siteAnalytics(project)) {
      const own = ids.indexOf(project.umami_website_id!.toLowerCase());
      if (own !== -1) ids.splice(own, 1);
    }
    if (ids.length === 0) {
      // Single-page apps often add the tracker from their bundle once the page has loaded.
      const scripts = scriptUrlsIn(html, pageUrl).slice(0, MAX_SCRIPTS);
      const found = await Promise.all(
        scripts.map(async (url) => {
          try {
            const js = (await (await get(url, '*/*')).text()).slice(0, MAX_SCRIPT_BYTES);
            return trackerIdsInScript(js);
          } catch {
            return [];
          }
        }),
      );
      ids.push(...found.flat());
    }
    return { reachable: true, app_website_ids: [...new Set(ids)] };
  },

  /** Websites a project can be linked to, with the most likely one first. */
  async websiteChoices(
    project: Pick<ProjectRow, 'domain' | 'analytics_enabled' | 'umami_website_id'>,
  ): Promise<WebsiteChoices> {
    let websites: UmamiWebsite[];
    try {
      websites = await UmamiService.listWebsites();
    } catch (error) {
      throw asAnalyticsError(error);
    }
    const known = new Set(websites.map((w) => w.id.toLowerCase()));
    const onSite = (await this.siteTracker(project)).app_website_ids.find((id) => known.has(id));
    const byDomain = onSite ? null : matchByDomain(websites, project.domain);
    const suggested = onSite ?? byDomain?.id ?? null;
    return {
      websites: suggested
        ? [
            ...websites.filter((w) => w.id === suggested),
            ...websites.filter((w) => w.id !== suggested),
          ]
        : websites,
      suggested_id: suggested,
      suggested_reason: onSite ? 'site' : byDomain ? 'domain' : null,
    };
  },

  /** Turn the tracker on or off (on links or creates a website first when there is none). */
  async setEnabled(project: AnalyticsProject, enabled: boolean): Promise<AnalyticsSettings> {
    return this.update(project, { enabled });
  },

  /**
   * Change what is linked and whether nginx adds the tracker:
   *  - `websiteId`: link that existing website; `null` unlinks (and stops the tracker);
   *  - `enabled`: add or remove the tracker. Turning it on with nothing linked links the
   *    website with the project's domain, or creates one.
   * The live site changes right away; one with nothing deployed picks the setting up on its
   * first activation. If the site can't be updated, the stored setting is put back so the
   * dashboard never claims a state the site isn't in.
   */
  async update(
    project: AnalyticsProject,
    input: { enabled?: boolean; websiteId?: string | null },
  ): Promise<AnalyticsSettings> {
    let enabled = input.enabled ?? project.analytics_enabled;
    let websiteId = project.umami_website_id;
    if ((enabled || input.websiteId) && !UmamiService.isConfigured()) {
      throw new AnalyticsError('Connect Umami in Settings → Analytics (Umami) first.');
    }
    try {
      if (input.websiteId === null) {
        websiteId = null;
        enabled = false;
      } else if (input.websiteId !== undefined) {
        if (!UUID.test(input.websiteId)) throw new AnalyticsError('Invalid Umami website ID');
        const website = await UmamiService.getWebsite(input.websiteId);
        if (!website) {
          throw new AnalyticsError(
            'That website isn’t in your Umami, or the connected account can’t see it.',
          );
        }
        websiteId = website.id;
      } else if (enabled) {
        websiteId = await this.ensureWebsite(project);
      }
    } catch (error) {
      throw asAnalyticsError(error);
    }

    const previous = {
      analytics_enabled: project.analytics_enabled,
      umami_website_id: project.umami_website_id,
    };
    const next = { analytics_enabled: enabled, umami_website_id: websiteId };
    await db
      .update(projects)
      .set({ ...next, updated_at: new Date() })
      .where(eq(projects.id, project.id));
    try {
      await this.applyToProxy(project, this.siteAnalytics(next));
    } catch (error) {
      await db.update(projects).set(previous).where(eq(projects.id, project.id));
      throw error;
    }
    return this.describe(next);
  },

  /**
   * For projects that already have a website in Umami: link each unlinked project to the
   * website its live site loads, else to the only website with its domain. Only links, so the
   * numbers show in the dashboard; the tracker stays as it is (usually in the app's code).
   */
  async linkExisting(ownerId: string): Promise<LinkExistingResult> {
    let websites: UmamiWebsite[];
    try {
      websites = await UmamiService.listWebsites();
    } catch (error) {
      throw asAnalyticsError(error);
    }
    const byId = new Map(websites.map((w) => [w.id.toLowerCase(), w]));
    const candidates = await db.query.projects.findMany({
      where: and(eq(projects.owner_id, ownerId), isNull(projects.umami_website_id)),
    });
    const result: LinkExistingResult = { linked: [], unmatched: [] };
    // A few sites at a time: each check waits on a page load.
    for (let i = 0; i < candidates.length; i += 5) {
      await Promise.all(
        candidates.slice(i, i + 5).map(async (project) => {
          const onSite = (await this.siteTracker(project)).app_website_ids
            .map((id) => byId.get(id))
            .find(Boolean);
          const website = onSite ?? matchByDomain(websites, project.domain);
          if (!website) {
            result.unmatched.push(project.name);
            return;
          }
          await db
            .update(projects)
            .set({ umami_website_id: website.id, updated_at: new Date() })
            .where(and(eq(projects.id, project.id), isNull(projects.umami_website_id)));
          result.linked.push({
            project_id: project.id,
            project_name: project.name,
            website_name: website.name,
            via: onSite ? 'site' : 'domain',
          });
        }),
      );
    }
    result.linked.sort((a, b) => a.project_name.localeCompare(b.project_name));
    result.unmatched.sort((a, b) => a.localeCompare(b));
    return result;
  },

  /** Make the live site's nginx config match `analytics`. */
  async applyToProxy(
    project: Pick<ProjectRow, 'domain' | 'port'>,
    analytics: SiteAnalytics | null,
  ): Promise<void> {
    if (!IS_PLATFORM_PROD || !project.domain) return;
    const response = await deployEngineFetch(`/nginx/analytics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subdomain: siteNameFor(project.domain),
        port: project.port,
        analytics,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new AnalyticsError(
        `Could not update the web server: ${(await response.text()).slice(0, 300)}`,
      );
    }
  },

  /**
   * After a deploy that sent `applied` to the web server: if the stored setting has changed
   * since (the switch was flipped mid-deploy), apply the stored one again. Best effort.
   */
  async reconcile(projectId: string, applied: SiteAnalytics | null): Promise<void> {
    try {
      const project = await db.query.projects.findFirst({ where: eq(projects.id, projectId) });
      if (!project) return;
      const current = this.siteAnalytics(project);
      if (JSON.stringify(current) === JSON.stringify(applied)) return;
      console.log(`[Analytics] Tracker of ${project.name} changed during a deploy; applying it`);
      await this.applyToProxy(project, current);
    } catch (error) {
      console.error(`[Analytics] Could not re-apply the tracker of ${projectId}`, error);
    }
  },

  /**
   * After the Umami address or script name changes, point every tracked site at the new
   * tracker (or remove it when Umami was disconnected). Failures are logged per site; the
   * next deploy of that site fixes it.
   */
  async reapplyAll(): Promise<void> {
    const tracked = await db.query.projects.findMany({
      where: and(eq(projects.analytics_enabled, true), isNotNull(projects.umami_website_id)),
    });
    for (const project of tracked) {
      try {
        await this.applyToProxy(project, this.siteAnalytics(project));
      } catch (error) {
        console.error(`[Analytics] Could not update the tracker of ${project.name}`, error);
      }
    }
  },

  /** Use one time window across sites and limit concurrent requests to Umami. */
  async summary(range: StatsRange) {
    if (!UmamiService.isConfigured()) return { configured: false, sites: [] };
    const websites = await UmamiService.listWebsites();
    FaviconService.allowHosts(websites.map((w) => w.domain));
    const end = Date.now();
    const span = STATS_RANGES[range];
    const sites = websites.map((website) => ({
      ...website,
      dashboard_url: UmamiService.websiteUrl(website.id),
      active: null as number | null,
      stats: null as (UmamiStats & { previous: UmamiStats }) | null,
    }));
    const queue = sites.values();
    async function worker() {
      for (const site of queue) {
        const [current, previous, active] = await Promise.allSettled([
          UmamiService.stats(site.id, end - span, end),
          UmamiService.stats(site.id, end - 2 * span, end - span),
          UmamiService.active(site.id),
        ]);
        if (current.status === 'fulfilled' && previous.status === 'fulfilled') {
          site.stats = { ...current.value, previous: previous.value };
        }
        if (active.status === 'fulfilled') {
          site.active = active.value;
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, sites.length) }, worker));
    return { configured: true, sites };
  },

  /** Deep breakdown for a single Umami website so the dashboard replaces jumping to Umami. */
  async siteDetails(websiteId: string, range: StatsRange): Promise<AnalyticsSiteDetails> {
    if (!UUID.test(websiteId)) throw new AnalyticsError('Invalid Umami website ID');
    if (!UmamiService.isConfigured()) {
      throw new AnalyticsError('Connect Umami in Settings → Analytics (Umami) first.');
    }
    const key = `${websiteId}:${range}`;
    const hit = cachedDetails(key);
    if (hit) return hit;

    const endAt = Date.now();
    const span = STATS_RANGES[range];
    const startAt = endAt - span;
    const unit: 'hour' | 'day' = range === '24h' ? 'hour' : 'day';

    try {
      const [
        stats,
        previous,
        active,
        series,
        topPages,
        referrers,
        countries,
        devices,
        browsers,
        os,
      ] = await Promise.all([
        UmamiService.stats(websiteId, startAt, endAt),
        UmamiService.stats(websiteId, startAt - span, startAt),
        UmamiService.active(websiteId).catch(() => 0),
        UmamiService.series(websiteId, startAt, endAt, unit).catch(() => ({
          pageviews: [],
          sessions: [],
        })),
        UmamiService.topPages(websiteId, startAt, endAt, 8).catch(() => []),
        UmamiService.metrics(websiteId, 'referrer', startAt, endAt, 8).catch(() => []),
        UmamiService.metrics(websiteId, 'country', startAt, endAt, 8).catch(() => []),
        UmamiService.metrics(websiteId, 'device', startAt, endAt, 6).catch(() => []),
        UmamiService.metrics(websiteId, 'browser', startAt, endAt, 6).catch(() => []),
        UmamiService.metrics(websiteId, 'os', startAt, endAt, 6).catch(() => []),
      ]);

      const data: AnalyticsSiteDetails = {
        website_id: websiteId,
        range,
        active,
        stats: { ...stats, previous },
        unit,
        series,
        top_pages: topPages,
        referrers,
        countries,
        devices,
        browsers,
        os,
      };
      cacheDetails(key, data);
      return data;
    } catch (error) {
      if (error instanceof UmamiError) throw new AnalyticsError(error.message);
      throw error;
    }
  },

  async stats(
    project: Pick<ProjectRow, 'umami_website_id'>,
    range: StatsRange,
  ): Promise<AnalyticsStats> {
    const websiteId = project.umami_website_id;
    if (!websiteId) throw new AnalyticsError('Analytics has not been set up yet.');
    const key = `${websiteId}:${range}`;
    const cached = cachedStats(key);
    if (cached) return cached;
    const endAt = Date.now();
    const span = STATS_RANGES[range];
    const startAt = endAt - span;
    try {
      const [stats, previous, topPages] = await Promise.all([
        UmamiService.stats(websiteId, startAt, endAt),
        UmamiService.stats(websiteId, startAt - span, startAt),
        UmamiService.topPages(websiteId, startAt, endAt, 10),
      ]);
      const result: AnalyticsStats = { ...stats, range, previous, top_pages: topPages };
      cacheStats(key, result);
      return result;
    } catch (error) {
      if (error instanceof UmamiError) throw new AnalyticsError(error.message);
      throw error;
    }
  },
};
