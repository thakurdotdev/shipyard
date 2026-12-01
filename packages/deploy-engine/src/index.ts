import { hasInternalToken, platformListenHost } from '@shipyard/config';
import { Elysia, t } from 'elysia';
import { syncPlatformInfo } from './services/platform-sync';
import { DeployService } from './services/deploy-service';
import { LogStreamer } from './services/build/log-streamer';
import { NginxService } from './services/nginx-service';
import { parseSiteAnalytics, type SiteAnalytics } from './services/site-analytics';
import { SSLService } from './services/ssl-service';
import { DockerService } from './services/docker';
import { PM0Service } from './services/pm0';
import { InfraContainers } from './services/infra-containers';
import { BuildWorker } from './queue';
import {
  applyEngineSettings,
  engineSettings,
  MAX_BUILD_CONCURRENCY,
  syncEngineSettings,
} from './config/runtime-settings';

import { isPortAvailable, findAvailablePort } from './utils/port';

/** The `analytics` field of a request: undefined (keep the live setting), null (off) or on. */
function analyticsFromBody(body: unknown): SiteAnalytics | null | undefined {
  const value = (body as { analytics?: unknown } | null)?.analytics;
  return value === undefined ? undefined : parseSiteAnalytics(value);
}

const PORT = process.env.PORT || 4012;

const app = new Elysia()
  // Every route below acts with the platform's privileges (writes Nginx configs, issues
  // certificates, starts and deletes deployments). Deployed apps share this host and can
  // reach the port over loopback, so only the Control API (holding the internal token)
  // may call them. The bare liveness response stays open.
  .onBeforeHandle(({ request, path }) => {
    if (request.method === 'GET' && path === '/') return;
    if (!hasInternalToken(request)) return new Response('Forbidden', { status: 403 });
  })
  .post('/ports/check', async ({ body }) => {
    const { port } = body as { port: number };
    if (!port) return new Response('Port required', { status: 400 });
    const available = await isPortAvailable(port);
    return { available };
  })
  .post('/ports/allocate', async ({ body }) => {
    const { startPort, endPort } = (body || {}) as { startPort?: number; endPort?: number };
    try {
      const port = await findAvailablePort(startPort, endPort);
      if (!port) {
        return new Response(JSON.stringify({ error: 'No available ports in range' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return { port, available: true };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .post('/artifacts/upload', async ({ query, request }) => {
    const buildId = query.buildId;
    if (!buildId) return new Response('Missing buildId', { status: 400 });

    if (!request.body) return new Response('Missing body', { status: 400 });

    return await DeployService.receiveArtifact(buildId, request.body);
  })
  .post(
    '/activate',
    async ({
      body,
    }: {
      body: {
        projectId: string;
        buildId: string;
        port: number | null;
        appType: any;
        subdomain: string;
        rootDirectory?: string;
        envVars?: Record<string, string>;
        projectName?: string;
        gated?: boolean;
        preDeployCommand?: string | null;
        aliases?: string[];
        analytics?: unknown;
      };
    }) => {
      const {
        projectId,
        buildId,
        port,
        appType,
        subdomain,
        rootDirectory,
        envVars,
        projectName,
        gated,
        preDeployCommand,
        aliases,
      } = body;

      let analytics: SiteAnalytics | null | undefined;
      try {
        analytics = body.analytics === undefined ? undefined : parseSiteAnalytics(body.analytics);
      } catch (e: any) {
        return new Response(e.message, { status: 400 });
      }

      try {
        return await DeployService.activateDeployment(
          projectId,
          buildId,
          port,
          appType,
          subdomain,
          envVars || {},
          rootDirectory,
          projectName,
          gated,
          preDeployCommand,
          aliases,
          analytics,
        );
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        return new Response(message, { status: 500 });
      } finally {
        // Everything this release logged is delivered before the Control API, which waits
        // for this answer, writes its own outcome line after it.
        await LogStreamer.ensureFlushed(buildId);
      }
    },
    {
      body: t.Object({
        projectId: t.String(),
        buildId: t.String(),
        port: t.Nullable(t.Number()),
        appType: t.Union([
          t.Literal('nextjs'),
          t.Literal('vite'),
          t.Literal('express'),
          t.Literal('hono'),
          t.Literal('elysia'),
          t.Literal('bun'),
          t.Literal('go'),
        ]),
        subdomain: t.String(),
        rootDirectory: t.Optional(t.String()),
        envVars: t.Optional(t.Record(t.String(), t.String())),
        projectName: t.Optional(t.String()),
        gated: t.Optional(t.Boolean()),
        preDeployCommand: t.Optional(t.Nullable(t.String({ maxLength: 2000 }))),
        aliases: t.Optional(t.Array(t.String({ maxLength: 253 }), { maxItems: 4 })),
        // Validated by parseSiteAnalytics; undefined keeps what the live config has.
        analytics: t.Optional(t.Unknown()),
      }),
    },
  )
  .post(
    '/stop',
    async ({ body }: { body: any }) => {
      const { port, projectId, buildId, subdomain, appType } = body;
      try {
        await DeployService.stopDeployment(port, projectId, buildId, subdomain, appType);
        return { success: true };
      } catch (e: any) {
        return new Response(e.message, { status: 500 });
      }
    },
    {
      body: t.Object({
        port: t.Nullable(t.Number()),
        projectId: t.Optional(t.String()),
        buildId: t.Optional(t.String()),
        subdomain: t.Optional(t.String()),
        appType: t.Optional(t.String()),
      }),
    },
  )
  .post('/projects/:id/delete', async ({ params: { id }, body }) => {
    const { port, subdomain, buildIds } = body as {
      port?: number;
      subdomain?: string;
      buildIds?: string[];
    };
    try {
      await DeployService.deleteProject(id, port, subdomain, buildIds);
      return { success: true };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .delete('/projects/:projectId/builds/:buildId', async ({ params: { projectId, buildId } }) => {
    try {
      await DeployService.deleteBuild(projectId, buildId);
      return { success: true };
    } catch (e: any) {
      const status = e.message === 'Cannot delete the currently active build' ? 400 : 500;
      return new Response(e.message, { status });
    }
  })
  // Infrastructure service endpoints
  .post('/infra/start', async ({ body }) => {
    const config = body as any;
    try {
      const result = await InfraContainers.startService(config);
      if (!result.success) {
        return new Response(result.error || 'Failed to start service', { status: 500 });
      }
      return result;
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .post('/infra/stop', async ({ body }) => {
    const { containerName, removeVolume } = body as {
      containerName: string;
      removeVolume?: boolean;
    };
    try {
      const result = await InfraContainers.stopService(containerName, removeVolume);
      return result;
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .get('/infra/status', async ({ query }) => {
    const { containerName } = query as { containerName: string };
    if (!containerName) return new Response('containerName required', { status: 400 });
    const status = await InfraContainers.getStatus(containerName);
    return { status };
  })
  .get('/infra/logs', async ({ query }) => {
    const { containerName, tail } = query as { containerName: string; tail?: string };
    if (!containerName) return new Response('containerName required', { status: 400 });
    const logs = await InfraContainers.getLogs(containerName, parseInt(tail || '100'));
    return { logs };
  })
  .get('/infra/list', async () => {
    const containers = await InfraContainers.listAll();
    return { containers };
  })
  // SSL certificate management endpoints
  .post('/ssl/issue', async ({ body }) => {
    const { domain, buildId, aliases } = body as {
      domain: string;
      buildId?: string;
      aliases?: string[];
    };
    if (!domain) return new Response('domain required', { status: 400 });
    try {
      const result = await SSLService.issueCertificate(
        domain,
        buildId,
        Array.isArray(aliases) ? aliases : [],
      );
      if (!result.success) {
        return new Response(JSON.stringify({ error: result.error }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return result;
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  /**
   * Renews a certificate now, for when certbot's own renewal failed. Uses the webroot
   * challenge every site serves on port 80 (which also moves an old nginx-plugin renewal
   * setup onto it), then reloads Nginx so the new certificate is served.
   */
  .post('/ssl/renew', async ({ body }) => {
    const { domain, aliases } = (body ?? {}) as { domain?: string; aliases?: string[] };
    if (!domain) return new Response('domain required', { status: 400 });
    const result = await SSLService.issueCertificate(
      domain,
      undefined,
      Array.isArray(aliases) ? aliases : [],
      { force: true },
    );
    if (!result.success) {
      return Response.json({ error: result.error ?? 'certbot failed' }, { status: 502 });
    }
    // The certificate is renewed either way; a failed reload only delays serving it.
    const reloadError = await NginxService.reload().then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    const names = await SSLService.getCertNames(domain);
    return { ...result, names, reloadError };
  })
  .get('/ssl/status', async ({ query }) => {
    const { domain, aliases } = query as { domain: string; aliases?: string };
    if (!domain) return new Response('domain required', { status: 400 });
    const result = await SSLService.checkCertificate(domain);
    // `covered`: the certificate exists and already includes every requested name.
    const names = [domain, ...(aliases ? aliases.split(',') : [])].map((n) => n.toLowerCase());
    const sans = result.success ? await SSLService.getCertNames(domain) : null;
    const covered = sans !== null && names.every((n) => sans.includes(n));
    return { ...result, covered, names: sans ?? [] };
  })
  .post('/ssl/revoke', async ({ body }) => {
    const { domain } = body as { domain: string };
    if (!domain) return new Response('domain required', { status: 400 });
    try {
      const result = await SSLService.revokeCertificate(domain);
      return result;
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  // Nginx configuration management endpoints
  .post('/nginx/http-only', async ({ body }) => {
    const { subdomain, port, gated, aliases } = (body || {}) as {
      subdomain: string;
      port: number | null;
      gated?: boolean;
      aliases?: string[];
    };
    if (!subdomain || port === undefined)
      return new Response('subdomain and port (or null for static hosting) required', {
        status: 400,
      });
    try {
      const analytics = analyticsFromBody(body);
      await NginxService.createHttpOnlyConfig(subdomain, port, gated, aliases, analytics);
      return { success: true };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .post('/nginx/upgrade-https', async ({ body }) => {
    const { subdomain, port, gated, aliases } = body as {
      subdomain: string;
      port: number | null;
      gated?: boolean;
      aliases?: string[];
    };
    if (!subdomain || port === undefined)
      return new Response('subdomain and port (or null for static hosting) required', {
        status: 400,
      });
    try {
      const analytics = analyticsFromBody(body);
      await NginxService.upgradeToHttps(subdomain, port, gated, aliases, analytics);
      return { success: true };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .post('/nginx/preview', async ({ body }) => {
    const { subdomain, port } = body as { subdomain: string; port: number | null };
    if (
      !NginxService.isSubdomainAllowed(subdomain) ||
      (port !== null && (!Number.isInteger(port) || port < 1024 || port > 65535))
    ) {
      return new Response('valid subdomain and port required', { status: 400 });
    }
    try {
      await NginxService.ensurePreviewConfig(subdomain, port);
      return { success: true };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .post('/nginx/gate', async ({ body }) => {
    const { subdomain, port, gated } = body as {
      subdomain: string;
      port: number | null;
      gated: boolean;
    };
    if (
      !NginxService.isSubdomainAllowed(subdomain) ||
      typeof gated !== 'boolean' ||
      (port !== null && (!Number.isInteger(port) || port < 1024 || port > 65535))
    ) {
      return new Response('valid subdomain, port and gated flag required', { status: 400 });
    }
    try {
      return { success: true, applied: await NginxService.setGate(subdomain, port, gated) };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  .post('/nginx/analytics', async ({ body }) => {
    const { subdomain, port } = (body || {}) as { subdomain: string; port: number | null };
    if (
      !NginxService.isSubdomainAllowed(subdomain) ||
      (port !== null && (!Number.isInteger(port) || port < 1024 || port > 65535))
    ) {
      return new Response('valid subdomain and port required', { status: 400 });
    }
    let analytics: SiteAnalytics | null;
    try {
      analytics = parseSiteAnalytics((body as { analytics?: unknown }).analytics ?? null);
    } catch (e: any) {
      return new Response(e.message, { status: 400 });
    }
    try {
      return {
        success: true,
        applied: await NginxService.setAnalytics(subdomain, port, analytics),
      };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  /** Other enabled Nginx sites that a site with these hostnames would take over. */
  .post('/nginx/conflicts', async ({ body }) => {
    const { subdomain, aliases } = (body || {}) as { subdomain: string; aliases?: string[] };
    if (!subdomain || !NginxService.isSubdomainAllowed(subdomain)) {
      return new Response('valid subdomain or hostname required', { status: 400 });
    }
    try {
      const names = [
        NginxService.domainForSubdomain(subdomain),
        ...(NginxService.normalizeAliases(subdomain, aliases ?? []) ?? []),
      ];
      return {
        conflicts: NginxService.findConflicts(subdomain, names).map((c) => ({
          file: c.file,
          names: c.names,
        })),
      };
    } catch (e: any) {
      return new Response(e.message, { status: 400 });
    }
  })
  .post('/nginx/remove', async ({ body }) => {
    const { subdomain } = body as { subdomain: string };
    if (!subdomain) return new Response('subdomain required', { status: 400 });
    try {
      await NginxService.removeConfig(subdomain);
      return { success: true };
    } catch (e: any) {
      return new Response(e.message, { status: 500 });
    }
  })
  // Settings saved in the dashboard (the Control API pushes them on every change).
  .post(
    '/settings',
    ({ body }) => {
      const next = applyEngineSettings(body);
      return {
        use_docker: next.useDocker,
        build_concurrency: next.buildConcurrency,
        certbot_email: next.certbotEmail ?? null,
      };
    },
    {
      body: t.Object({
        use_docker: t.Optional(t.Boolean()),
        build_concurrency: t.Optional(t.Integer({ minimum: 1, maximum: MAX_BUILD_CONCURRENCY })),
        certbot_email: t.Optional(t.Union([t.String({ maxLength: 254 }), t.Null()])),
      }),
    },
  )
  // Checked before Docker mode is turned on, so it can't be enabled on a host without Docker.
  .get('/docker/status', async () => ({
    available: await DockerService.isAvailable().catch(() => false),
    enabled: engineSettings().useDocker,
  }))
  .get('/*', () => {
    return DeployService.serveRequest();
  })
  .listen({ port: Number(PORT), hostname: platformListenHost() });

console.log(`🚀 Deploy Engine is running at ${app.server?.hostname}:${app.server?.port}`);

// Learn the dashboard URL and base domain from the Control API when not set here.
syncPlatformInfo();
// Load the settings saved in the dashboard (Docker mode, build concurrency, ...).
syncEngineSettings();

// Start the in-engine build worker (consumes the shared BullMQ build queue)
BuildWorker.initialize().catch((err) => {
  console.error('[BuildWorker] Failed to initialize:', err);
});

// Recover managed apps on startup. Docker mode can be switched while apps run, so apps of
// both kinds may exist: pm0 processes always, containers whenever Docker is installed.
PM0Service.recoverProcesses().catch((e) => {
  console.error('Failed to recover PM0 processes:', e);
});
DockerService.isAvailable()
  .then((available) => (available ? DockerService.recoverLogStreams() : undefined))
  .catch((e) => {
    console.error('Failed to recover Docker log streams:', e);
  });

// Graceful shutdown
const gracefulShutdown = async (signal: string) => {
  console.log(`\nReceived ${signal}, shutting down gracefully...`);

  try {
    await BuildWorker.shutdown();
    process.exit(0);
  } catch (err) {
    console.error('Error during shutdown:', err);
    process.exit(1);
  }
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
