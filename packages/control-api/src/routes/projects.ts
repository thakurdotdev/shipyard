import { config } from '@shipyard/config';
import { Elysia, t } from 'elysia';
import { ProjectService } from '../services/project-service';
import { ProjectAccessService } from '../services/project-access-service';
import { UptimeService } from '../services/uptime-service';
import { SecurityService } from '../services/security-service';
import { GateError, GateService } from '../services/gate-service';
import {
  AnalyticsError,
  AnalyticsService,
  STATS_RANGES,
  type StatsRange,
} from '../services/analytics-service';
import { FaviconService } from '../services/favicon-service';
import { UmamiService } from '../services/umami-service';
import { MAX_SESSION_HOURS, MIN_SESSION_HOURS } from '../services/gate-session';
import { db } from '../db';
import { deployments, uptimeMonitors } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { DeploymentService } from '../services/deployment-service';
import { AppType, APP_TYPES, servesStaticFiles } from '../config/framework-config';
import { MAX_KEEP_BUILDS, MIN_KEEP_BUILDS } from '../services/build-retention';
import { EventStreamService } from '../services/event-stream-service';
import { siteNameFor } from '../services/domain-names';
import { deployEngineFetch } from '../services/deploy-engine-client';
import { BranchError, ProjectBranch } from '../services/project-branch';

const appTypeSchema = t.Union(
  APP_TYPES.map((type) => t.Literal(type)) as [
    ReturnType<typeof t.Literal>,
    ...ReturnType<typeof t.Literal>[],
  ],
  { error: 'Invalid app type' },
);

export const projectsRoutes = new Elysia({ prefix: '/projects' })
  .get('/', async ({ request }) => {
    const ownerId = await ProjectAccessService.userIdFromRequest(request);
    return ownerId ? ProjectService.getAll(ownerId) : [];
  })
  .post(
    '/check-port',
    async ({ body, set }) => {
      try {
        return await ProjectService.checkPortAvailability(body.port);
      } catch (e: any) {
        set.status = 400;
        return { error: e.message };
      }
    },
    {
      body: t.Object({
        port: t.Number({ error: 'Port must be a number' }),
      }),
    },
  )
  /** Whether new projects can turn analytics on (Umami is connected). */
  .get('/analytics-status', () => ({ configured: UmamiService.isConfigured() }))
  .get('/analytics/summary', async ({ request, query, set }) => {
    if (!(await ProjectAccessService.userIdFromRequest(request))) {
      set.status = 401;
      return { error: 'Unauthorized' };
    }
    const range = query.range ?? '7d';
    if (!Object.hasOwn(STATS_RANGES, range)) {
      set.status = 400;
      return { error: 'range must be 24h, 7d or 30d' };
    }
    try {
      return await AnalyticsService.summary(range as StatsRange);
    } catch {
      set.status = 502;
      return { error: 'Could not list Umami websites' };
    }
  })
  .get('/analytics/websites/:websiteId/details', async ({ request, params, query, set }) => {
    if (!(await ProjectAccessService.userIdFromRequest(request))) {
      set.status = 401;
      return { error: 'Unauthorized' };
    }
    const range = query.range ?? '24h';
    if (!Object.hasOwn(STATS_RANGES, range)) {
      set.status = 400;
      return { error: 'range must be 24h, 7d or 30d' };
    }
    try {
      return await AnalyticsService.siteDetails(params.websiteId, range as StatsRange);
    } catch (error) {
      set.status = error instanceof AnalyticsError ? 502 : 500;
      return {
        error: error instanceof AnalyticsError ? error.message : 'Could not load site analytics',
      };
    }
  })
  .get('/analytics/favicon', async ({ request, query, set }) => {
    if (!(await ProjectAccessService.userIdFromRequest(request))) {
      set.status = 401;
      return { error: 'Unauthorized' };
    }
    const domain = query.domain?.trim();
    if (!domain) {
      set.status = 400;
      return { error: 'domain is required' };
    }
    if (!FaviconService.isAllowed(domain)) {
      set.status = 404;
      return new Response(null, { status: 404 });
    }
    const icon = await FaviconService.get(domain);
    if (!icon) {
      return new Response(null, {
        status: 404,
        headers: { 'Cache-Control': 'private, max-age=3600' },
      });
    }
    const headers: Record<string, string> = {
      'Content-Type': icon.contentType,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    };
    if (icon.contentType.includes('svg')) {
      headers['Content-Security-Policy'] = 'sandbox';
    }
    return new Response(new Uint8Array(icon.body), { status: 200, headers });
  })
  /** Link every unlinked project that already has a website in Umami. */
  .post('/analytics/link-existing', async ({ request, set }) => {
    const ownerId = await ProjectAccessService.userIdFromRequest(request);
    if (!ownerId) {
      set.status = 401;
      return { error: 'Unauthorized' };
    }
    if (!UmamiService.isConfigured()) {
      set.status = 400;
      return { error: 'Connect Umami in Settings → Analytics (Umami) first.' };
    }
    try {
      return await AnalyticsService.linkExisting(ownerId);
    } catch (error) {
      set.status = error instanceof AnalyticsError ? 502 : 500;
      return {
        error: error instanceof AnalyticsError ? error.message : 'Could not link websites',
      };
    }
  })
  .get('/next-port', async ({ set }) => {
    try {
      const port = await ProjectService.allocateNextPort();
      return { port, available: true };
    } catch (e: any) {
      set.status = 503;
      return { error: e.message };
    }
  })
  .post(
    '/',
    async ({ body, request, set }) => {
      try {
        SecurityService.validateBuildCommand(body.build_command);
        SecurityService.validatePreDeployCommand(body.pre_deploy_command);
        const ownerId = await ProjectAccessService.userIdFromRequest(request);
        if (!ownerId) {
          set.status = 401;
          return { error: 'Unauthorized' };
        }
        if (body.github_branch !== undefined) {
          await ProjectBranch.assertDeployable(body.github_branch, {
            installationId: body.github_installation_id ?? null,
            repoFullName: body.github_repo_full_name ?? null,
          });
        }
        const { analytics, ...fields } = body;
        const project = await ProjectService.create({
          ...fields,
          owner_id: ownerId,
          app_type: body.app_type as AppType,
        });
        if (!analytics) return project;
        // The project exists either way; a failure here only leaves analytics off.
        try {
          const settings = await AnalyticsService.setEnabled(project, true);
          return {
            ...project,
            analytics_enabled: settings.enabled,
            umami_website_id: settings.website_id,
          };
        } catch (error) {
          console.error(`[Analytics] Could not enable analytics for ${project.id}`, error);
          return {
            ...project,
            analytics_error:
              error instanceof AnalyticsError ? error.message : 'Could not enable analytics',
          };
        }
      } catch (e: any) {
        console.error('RAW ERROR:', e);
        set.status = 400;
        return { error: e.message };
      }
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1, error: 'Project name is required' }),
        github_url: t.String({ minLength: 1, error: 'GitHub URL is required' }),
        build_command: t.String({ minLength: 1, error: 'Build command is required' }),
        pre_deploy_command: t.Optional(t.Union([t.String({ maxLength: 2000 }), t.Null()])),
        app_type: appTypeSchema,
        root_directory: t.Optional(t.String()),
        domain: t.Optional(t.String()),
        port: t.Optional(
          t.Integer({
            minimum: 1024,
            maximum: 65535,
            error: 'Port must be between 1024 and 65535',
          }),
        ),
        env_vars: t.Optional(t.Record(t.String(), t.String())),
        github_repo_id: t.Optional(t.String()),
        github_repo_full_name: t.Optional(t.String()),
        github_branch: t.Optional(t.String({ maxLength: 255 })),
        github_installation_id: t.Optional(t.String()),
        auto_deploy: t.Optional(t.Boolean()),
        auto_deploy_paths: t.Optional(t.Union([t.String({ maxLength: 16384 }), t.Null()])),
        analytics: t.Optional(t.Boolean()),
        access: t.Optional(
          t.Object({
            password: t.String({ maxLength: 1024 }),
            session_hours: t.Optional(
              t.Integer({ minimum: MIN_SESSION_HOURS, maximum: MAX_SESSION_HOURS }),
            ),
          }),
        ),
      }),
    },
  )
  .get('/:id', async ({ params: { id }, request, set }) => {
    const project = await ProjectAccessService.getOwnedProject(request, id);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    const monitor = await db.query.uptimeMonitors.findFirst({
      where: eq(uptimeMonitors.project_id, id),
    });
    return {
      ...project,
      uptime_status: monitor?.enabled ? monitor.current_status : null,
      access_protected: await GateService.isEnabled(id),
    };
  })
  .get('/:id/branches', async ({ params: { id }, request, set }) => {
    const project = await ProjectAccessService.getOwnedProject(request, id);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    if (!project.github_installation_id || !project.github_repo_full_name) {
      set.status = 400;
      return { error: 'This project is not connected to a GitHub repository' };
    }
    try {
      return await ProjectBranch.list(
        project.github_installation_id,
        project.github_repo_full_name,
      );
    } catch (e: any) {
      set.status = e instanceof BranchError ? e.status : 502;
      return { error: e.message || 'Could not list branches' };
    }
  })
  .get('/:id/events', async ({ params: { id }, request, set }) => {
    const project = await ProjectAccessService.getOwnedProject(request, id);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    return EventStreamService.subscribeProject(id);
  })
  .put(
    '/:id',
    async ({ params: { id }, body, request, set }) => {
      try {
        const ownerId = await ProjectAccessService.userIdFromRequest(request);
        if (!ownerId) {
          set.status = 401;
          return { error: 'Unauthorized' };
        }
        const project = await ProjectAccessService.getOwnedProject(request, id);
        if (!project) {
          set.status = 404;
          return { error: 'Project not found' };
        }
        if (body.github_branch !== undefined && body.github_branch !== project.github_branch) {
          if (!project.github_repo_id) {
            set.status = 400;
            return { error: 'Only projects connected to a GitHub repository have a branch' };
          }
          await ProjectBranch.assertDeployable(body.github_branch, {
            installationId: project.github_installation_id,
            repoFullName: project.github_repo_full_name,
          });
        }
        if (body.build_command) {
          SecurityService.validateBuildCommand(body.build_command);
        }
        SecurityService.validatePreDeployCommand(body.pre_deploy_command);
        const updateData = {
          ...body,
          app_type: body.app_type ? (body.app_type as AppType) : undefined,
        };
        return await ProjectService.update(id, ownerId, updateData);
      } catch (e: any) {
        set.status = 400;
        return { error: e.message };
      }
    },
    {
      body: t.Object({
        name: t.Optional(t.String()),
        github_url: t.Optional(t.String()),
        build_command: t.Optional(t.String()),
        pre_deploy_command: t.Optional(t.Union([t.String({ maxLength: 2000 }), t.Null()])),
        app_type: t.Optional(appTypeSchema),
        root_directory: t.Optional(t.String()),
        // The domain changes through PUT /domains/project/:id, which sets it up safely.
        port: t.Optional(t.Integer({ minimum: 1024, maximum: 65535 })),
        github_branch: t.Optional(t.String({ minLength: 1, maxLength: 255 })),
        auto_deploy: t.Optional(t.Boolean()),
        auto_deploy_paths: t.Optional(t.Union([t.String({ maxLength: 16384 }), t.Null()])),
        keep_builds: t.Optional(
          t.Union([t.Integer({ minimum: MIN_KEEP_BUILDS, maximum: MAX_KEEP_BUILDS }), t.Null()]),
        ),
      }),
    },
  )
  .delete('/:id', async ({ params: { id }, request, set }) => {
    const ownerId = await ProjectAccessService.userIdFromRequest(request);
    if (!ownerId) {
      set.status = 401;
      return { error: 'Unauthorized' };
    }
    const project = await ProjectService.delete(id, ownerId);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    return project;
  })
  .get('/:id/deployment', async ({ params: { id }, request, set }) => {
    if (!(await ProjectAccessService.getOwnedProject(request, id))) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    const deployment = await db.query.deployments.findFirst({
      where: and(eq(deployments.project_id, id), eq(deployments.status, 'active')),
    });
    if (!deployment) {
      set.status = 404;
      return null;
    }
    return deployment;
  })
  .get('/:id/deployments', async ({ params: { id }, request, set }) => {
    if (!(await ProjectAccessService.getOwnedProject(request, id))) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    // Get all deployments for this project (for status tracking in UI)
    const allDeployments = await db.query.deployments.findMany({
      where: eq(deployments.project_id, id),
      orderBy: (deployments, { desc }) => [desc(deployments.activated_at)],
    });
    return allDeployments;
  })
  .post('/:id/stop', async ({ params: { id }, request, set }) => {
    try {
      if (!(await ProjectAccessService.getOwnedProject(request, id))) {
        set.status = 404;
        return { error: 'Project not found' };
      }
      await DeploymentService.stop(id);
      return { success: true };
    } catch (e: any) {
      set.status = 400;
      return { error: e.message };
    }
  })
  .post('/:id/preview', async ({ params: { id }, request, set }) => {
    const project = await ProjectAccessService.getOwnedProject(request, id);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }

    const activeDeployment = await db.query.deployments.findFirst({
      where: and(eq(deployments.project_id, id), eq(deployments.status, 'active')),
      columns: { id: true },
    });
    if (!activeDeployment || (!project.port && !servesStaticFiles(project)) || !project.domain) {
      return { preview_url: null, embeddable: false };
    }

    // The embedded preview bypasses nothing, so a password-protected site would only show its
    // login page inside the frame. Send the owner to the real site instead.
    if (await GateService.isEnabled(id)) {
      return { preview_url: `https://${project.domain}`, embeddable: false };
    }

    const subdomain = siteNameFor(project.domain);

    try {
      const response = await deployEngineFetch(`/nginx/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subdomain, port: project.port }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) {
        throw new Error(`Preview proxy setup failed: ${(await response.text()).slice(0, 300)}`);
      }
      return {
        preview_url: `https://${project.domain}/__shipyard_preview/`,
        embeddable: true,
      };
    } catch (error) {
      console.error(`[ProjectPreview] Failed to configure preview for ${id}`, error);
      set.status = 503;
      return { error: 'Could not configure the embedded preview' };
    }
  })
  .get('/:id/access', async ({ params: { id }, request, set }) => {
    if (!(await ProjectAccessService.getOwnedProject(request, id))) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    return GateService.getSettings(id);
  })
  .put(
    '/:id/access',
    async ({ params: { id }, request, body, set }) => {
      const project = await ProjectAccessService.getOwnedProject(request, id);
      if (!project) {
        set.status = 404;
        return { error: 'Project not found' };
      }
      const previous = await GateService.snapshot(id);
      try {
        const settings = await GateService.updateSettings(id, body);
        // Apply to the live site now; a project with nothing deployed picks it up on activation.
        try {
          await GateService.applyToProxy(project, settings.enabled);
        } catch (error) {
          await GateService.restore(id, previous);
          throw error;
        }
        return settings;
      } catch (error) {
        if (error instanceof GateError) {
          set.status = 400;
          return { error: error.message };
        }
        console.error(`[Access] Failed to update protection for ${id}`, error);
        set.status = 500;
        return { error: 'Could not update access protection' };
      }
    },
    {
      body: t.Object({
        enabled: t.Optional(t.Boolean()),
        password: t.Optional(t.String({ maxLength: 1024 })),
        session_hours: t.Optional(
          t.Integer({ minimum: MIN_SESSION_HOURS, maximum: MAX_SESSION_HOURS }),
        ),
      }),
    },
  )
  .get('/:id/analytics', async ({ params: { id }, request, set }) => {
    const project = await ProjectAccessService.getOwnedProject(request, id);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    return AnalyticsService.describe(project);
  })
  /** Umami websites this project can be linked to, the likeliest first. */
  .get('/:id/analytics/websites', async ({ params: { id }, request, set }) => {
    const project = await ProjectAccessService.getOwnedProject(request, id);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    try {
      return await AnalyticsService.websiteChoices(project);
    } catch (error) {
      set.status = error instanceof AnalyticsError ? 502 : 500;
      return {
        error: error instanceof AnalyticsError ? error.message : 'Could not list Umami websites',
      };
    }
  })
  /** Whether the live site loads Umami from its own code (it would be counted twice). */
  .get('/:id/analytics/site-tracker', async ({ params: { id }, request, set }) => {
    const project = await ProjectAccessService.getOwnedProject(request, id);
    if (!project) {
      set.status = 404;
      return { error: 'Project not found' };
    }
    return AnalyticsService.siteTracker(project);
  })
  .put(
    '/:id/analytics',
    async ({ params: { id }, request, body, set }) => {
      const project = await ProjectAccessService.getOwnedProject(request, id);
      if (!project) {
        set.status = 404;
        return { error: 'Project not found' };
      }
      try {
        return await AnalyticsService.update(project, {
          enabled: body.enabled,
          websiteId: body.website_id,
        });
      } catch (error) {
        if (error instanceof AnalyticsError) {
          set.status = 400;
          return { error: error.message };
        }
        console.error(`[Analytics] Failed to update analytics for ${id}`, error);
        set.status = 500;
        return { error: 'Could not update analytics' };
      }
    },
    {
      body: t.Object({
        enabled: t.Optional(t.Boolean()),
        /** Link an existing Umami website; null unlinks. */
        website_id: t.Optional(t.Union([t.String({ maxLength: 64 }), t.Null()])),
      }),
    },
  )
  .get(
    '/:id/analytics/stats',
    async ({ params: { id }, query, request, set }) => {
      const project = await ProjectAccessService.getOwnedProject(request, id);
      if (!project) {
        set.status = 404;
        return { error: 'Project not found' };
      }
      const range = (query?.range ?? '7d') as StatsRange;
      if (!(range in STATS_RANGES)) {
        set.status = 400;
        return { error: 'range must be 24h, 7d or 30d' };
      }
      try {
        return await AnalyticsService.stats(project, range);
      } catch (error) {
        // Umami is another server: when it's down the dashboard says so instead of failing.
        set.status = error instanceof AnalyticsError ? 502 : 500;
        return {
          error: error instanceof AnalyticsError ? error.message : 'Could not load analytics',
        };
      }
    },
    { query: t.Optional(t.Object({ range: t.Optional(t.String()) })) },
  )
  .get(
    '/:id/uptime',
    async ({ params: { id }, query, request, set }) => {
      if (!(await ProjectAccessService.getOwnedProject(request, id))) {
        set.status = 404;
        return { error: 'Project not found' };
      }
      const limit = query?.limit ? Math.min(Math.max(Number(query.limit) || 20, 1), 100) : 20;
      const settings = await UptimeService.getSettings(id, limit);
      if (!settings) {
        set.status = 404;
        return { error: 'Uptime monitor not found' };
      }
      return settings;
    },
    {
      query: t.Optional(
        t.Object({
          limit: t.Optional(t.String()),
        }),
      ),
    },
  )
  .put(
    '/:id/uptime',
    async ({ params: { id }, request, body, set }) => {
      if (!(await ProjectAccessService.getOwnedProject(request, id))) {
        set.status = 404;
        return { error: 'Project not found' };
      }
      try {
        const settings = await UptimeService.updateSettings(id, body);
        if (!settings) {
          set.status = 404;
          return { error: 'Uptime monitor not found' };
        }
        return settings;
      } catch (error) {
        set.status = 400;
        return { error: error instanceof Error ? error.message : 'Invalid uptime settings' };
      }
    },
    {
      body: t.Object({
        enabled: t.Optional(t.Boolean()),
        endpoint_url: t.Optional(t.Union([t.String(), t.Null()])),
        interval_seconds: t.Optional(
          t.Union([t.Literal(60), t.Literal(300), t.Literal(600), t.Literal(900), t.Literal(1800)]),
        ),
      }),
    },
  );
