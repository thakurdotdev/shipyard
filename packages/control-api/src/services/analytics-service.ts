import { config } from '@shipyard/config';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '../db';
import { projects } from '../db/schema';
import { deployEngineFetch } from './deploy-engine-client';
import { siteNameFor } from './domain-names';
import { UmamiError, UmamiService, type UmamiStats, type UmamiTopPage } from './umami-service';

const IS_PLATFORM_PROD = config.isProduction;

/**
 * Per-project web analytics. The project gets a website in Umami, and nginx adds the Umami
 * tracker to the site's HTML pages (see the Deploy Engine's site-analytics.ts), so it works
 * for every framework without code changes and switches on and off without a redeploy.
 */

export class AnalyticsError extends Error {}

/** What the Deploy Engine needs to add the tracker; mirrors its SiteAnalytics. */
export interface SiteAnalytics {
  src: string;
  websiteId: string;
}

export interface AnalyticsSettings {
  /** Umami is connected in Settings → Analytics. */
  configured: boolean;
  enabled: boolean;
  website_id: string | null;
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
  top_pages: UmamiTopPage[];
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

  settings(project: Pick<ProjectRow, 'analytics_enabled' | 'umami_website_id'>): AnalyticsSettings {
    const websiteId = project.umami_website_id;
    return {
      configured: UmamiService.isConfigured(),
      enabled: project.analytics_enabled,
      website_id: websiteId,
      dashboard_url: websiteId ? UmamiService.websiteUrl(websiteId) : null,
      enforced: IS_PLATFORM_PROD,
    };
  },

  /** The project's Umami website, created now when it has none or it was deleted in Umami. */
  async ensureWebsite(project: AnalyticsProject): Promise<string> {
    if (project.umami_website_id && (await UmamiService.websiteExists(project.umami_website_id))) {
      return project.umami_website_id;
    }
    return UmamiService.createWebsite(project.name, project.domain ?? project.name);
  },

  /**
   * Turn analytics on or off. The live site changes right away; one with nothing deployed
   * picks the setting up on its first activation. If the site can't be updated, the stored
   * setting is put back so the dashboard never claims a state the site isn't in.
   */
  async setEnabled(project: AnalyticsProject, enabled: boolean): Promise<AnalyticsSettings> {
    if (enabled && !UmamiService.isConfigured()) {
      throw new AnalyticsError('Connect Umami in Settings → Analytics first.');
    }
    let websiteId = project.umami_website_id;
    if (enabled) {
      try {
        websiteId = await this.ensureWebsite(project);
      } catch (error) {
        if (error instanceof UmamiError) throw new AnalyticsError(error.message);
        throw error;
      }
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
    return this.settings(next);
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

  async stats(
    project: Pick<ProjectRow, 'umami_website_id'>,
    range: StatsRange,
  ): Promise<AnalyticsStats> {
    if (!project.umami_website_id) throw new AnalyticsError('Analytics has not been set up yet.');
    const endAt = Date.now();
    const startAt = endAt - STATS_RANGES[range];
    try {
      const [stats, topPages] = await Promise.all([
        UmamiService.stats(project.umami_website_id, startAt, endAt),
        UmamiService.topPages(project.umami_website_id, startAt, endAt),
      ]);
      return { ...stats, range, top_pages: topPages };
    } catch (error) {
      if (error instanceof UmamiError) throw new AnalyticsError(error.message);
      throw error;
    }
  },
};
