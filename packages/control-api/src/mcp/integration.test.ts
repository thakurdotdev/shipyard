// Run separately against a migrated disposable database and an isolated Redis instance.
import { afterAll, beforeAll, describe, expect, it, spyOn } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createHmac } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { Elysia } from 'elysia';
import { config } from '@shipyard/config';

if (process.env.SHIPYARD_MCP_INTEGRATION === '1') {
  const { db } = await import('../db');
  const { user, session, projects, agentTokens, builds, environmentVariables } =
    await import('../db/schema');
  const { handleMcp } = await import('./server');
  const { agentTokenRoutes } = await import('../routes/agent-tokens');
  const { BuildQueue } = await import('../queue');
  const { overview, issue, decide, digest } = await import('./access');
  const owner = crypto.randomUUID();
  const other = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  const outside = crypto.randomUUID();
  const foreign = crypto.randomUUID();
  const sessionToken = crypto.randomUUID();
  const cookie =
    'shipyard.session_token=' +
    encodeURIComponent(
      sessionToken +
        '.' +
        createHmac('sha256', config.authSecret).update(sessionToken).digest('base64'),
    );
  const app = new Elysia()
    .group('/api', (app) => app.use(agentTokenRoutes))
    .all('/api/mcp', ({ request }) => handleMcp(request), { parse: 'none' });
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: app.fetch });
  const endpoint = new URL('/api/mcp', server.url);
  const client = new Client({ name: 'integration', version: '1' });
  const dashboard = (path = '', method = 'GET', body?: unknown, origin = config.publicUrl) =>
    fetch(new URL('/api/agent-tokens' + path, server.url), {
      method,
      headers: { cookie, origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: args });
  const input = {
    name: 'CI',
    days: 1,
    scopes: ['env', 'read', 'deploy', 'logs'] as const,
    projectIds: [projectId],
    review: true,
  };
  let token: string;
  describe('MCP over the wire', () => {
    beforeAll(async () => {
      await BuildQueue.initialize();
      await db.insert(user).values(
        [owner, other].map((id) => ({
          id,
          name: id,
          email: id + '@example.invalid',
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
      );
      await db.insert(session).values({
        id: crypto.randomUUID(),
        token: sessionToken,
        userId: owner,
        createdAt: new Date(),
        updatedAt: new Date(),
        expiresAt: new Date(Date.now() + 3600000),
      });
      await db.insert(projects).values(
        [projectId, outside, foreign].map((id) => ({
          id,
          name: id,
          github_url: 'https://github.com/example/app',
          build_command: 'npm run build',
          app_type: 'vite',
          owner_id: id === foreign ? other : owner,
        })),
      );
      const response = await dashboard('', 'POST', input);
      expect(response.status).toBe(200);
      token = ((await response.json()) as { token: string }).token;
      await client.connect(
        new StreamableHTTPClientTransport(endpoint, {
          requestInit: { headers: { Authorization: 'Bearer ' + token } },
        }),
      );
    });
    afterAll(async () => {
      await client.close();
      server.stop(true);
      await BuildQueue.shutdown();
      await db.delete(session).where(eq(session.userId, owner));
      await db.delete(environmentVariables).where(eq(environmentVariables.project_id, projectId));
      await db.delete(builds).where(inArray(builds.project_id, [projectId, foreign]));
      await db.delete(projects).where(inArray(projects.id, [projectId, outside, foreign]));
      await db.delete(user).where(inArray(user.id, [owner, other]));
    });
    it('enforces origin, project ownership, allowlist and build ownership', async () => {
      expect((await dashboard('', 'POST', input, 'https://elsewhere.invalid')).status).toBe(403);
      expect((await dashboard('', 'POST', { ...input, projectIds: [foreign] })).status).toBe(400);
      const list = JSON.stringify(await call('list_projects'));
      expect(list).toContain(projectId);
      expect(list).not.toContain(outside);
      expect(list).not.toContain(foreign);
      const [build] = await db
        .insert(builds)
        .values({ project_id: foreign, status: 'success' })
        .returning();
      expect((await call('get_build_logs', { projectId, buildId: build.id })).isError).toBe(true);
      expect((await call('rollback', { projectId: foreign, buildId: build.id })).isError).toBe(
        true,
      );
      expect((await call('get_server_stats')).isError).toBe(true);
    });
    it('keeps management session-only and forbids revoking another account’s token', async () => {
      const response = await fetch(new URL('/api/agent-tokens', server.url), {
        headers: { Authorization: 'Bearer ' + token },
      });
      expect(response.status).toBe(401);
      const foreignSecret = await issue(other, {
        name: 'other',
        days: 1,
        review: true,
        projectIds: null,
        scopes: ['read'],
      });
      const [foreignGrant] = await db
        .select({ id: agentTokens.id })
        .from(agentTokens)
        .where(eq(agentTokens.digest, digest(foreignSecret!)));
      expect((await dashboard('/' + foreignGrant.id, 'DELETE')).status).toBe(404);
      expect(JSON.stringify(await overview(owner))).not.toContain(foreignGrant.id);
    });
    it('rejects oversized MCP requests and serializes the last rate-limit slot', async () => {
      const { agentEvents } = await import('../db/schema');
      const { authenticate, begin } = await import('./access');
      const secret = await issue(owner, { ...input, scopes: ['read'] });
      const auth = 'Bearer ' + secret;
      const grant = await authenticate(auth);
      if (!grant) throw new Error('Missing grant');
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: auth,
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: 'a'.repeat(131072) }),
      });
      expect(response.status).toBe(413);
      await db.insert(agentEvents).values(
        Array.from({ length: 119 }, () => ({
          token: grant.id,
          tool: 'list_projects',
          status: 'ok',
        })),
      );
      const results = await Promise.allSettled([
        begin(grant, 'list_projects', null),
        begin(grant, 'list_projects', null),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((r) => r.status === 'rejected');
      expect(rejected?.reason.message).toContain('rate limit');
    });
    it('round trips through the local stdio bridge', async () => {
      const local = new Client({ name: 'stdio-test', version: '1' });
      try {
        await local.connect(
          new StdioClientTransport({
            command: 'node',
            args: [import.meta.dir + '/../../../mcp/stdio.mjs'],
            env: { SHIPYARD_MCP_URL: endpoint.href, SHIPYARD_MCP_TOKEN: token },
          }),
        );
        expect((await local.listTools()).tools.map((t) => t.name)).toContain('deploy');
        expect(JSON.stringify(await local.callTool({ name: 'list_projects' }))).toContain(
          projectId,
        );
      } finally {
        await local.close();
      }
    });
    it('stores no raw credential or environment value in audit history and consumes an approval once', async () => {
      const args = { projectId, key: 'PRIVATE' };
      const value = crypto.randomUUID();
      expect((await call('set_env', { ...args, value })).isError).toBe(true);
      const pending = await overview(owner);
      expect(JSON.stringify(pending)).not.toContain(value);
      const write = pending.activity.find((a) => a.tool === 'set_env' && a.status === 'pending')!;
      expect(await decide(owner, write.id, true)).toHaveLength(1);
      expect((await call('set_env', { ...args, value: 'different' })).isError).toBe(true);
      expect(JSON.stringify(await call('list_env_keys', { projectId }))).not.toContain(args.key);
      const saved = await call('set_env', { ...args, value });
      expect(saved.isError).not.toBe(true);
      expect(JSON.stringify(saved)).not.toContain(value);
      expect(JSON.stringify(await call('list_env_keys', { projectId }))).toContain(args.key);
      expect((await call('delete_env', args)).isError).toBe(true);
      const state = await overview(owner);
      expect(JSON.stringify(state)).not.toContain(value);
      expect(JSON.stringify(state)).not.toContain(token);
      const event = state.activity.find((a) => a.tool === 'delete_env' && a.status === 'pending')!;
      expect(await decide(other, event.id, true)).toHaveLength(0);
      expect((await dashboard('/review/' + event.id, 'POST', { approve: true })).status).toBe(200);
      expect((await call('delete_env', { ...args, key: 'OTHER' })).isError).toBe(true);
      const results = await Promise.all([call('delete_env', args), call('delete_env', args)]);
      expect(results.filter((r) => !r.isError)).toHaveLength(1);
    });
    it('permits unattended writes with review disabled and masks secrets in build logs', async () => {
      const { buildLogs } = await import('../db/schema');
      const secret = await issue(owner, { ...input, scopes: ['env', 'logs'], review: false });
      const direct = new Client({ name: 'automation', version: '1' });
      const value = crypto.randomUUID();
      const [build] = await db
        .insert(builds)
        .values({ project_id: projectId, status: 'failed' })
        .returning();
      try {
        await direct.connect(
          new StreamableHTTPClientTransport(endpoint, {
            requestInit: { headers: { Authorization: 'Bearer ' + secret } },
          }),
        );
        const saved = await direct.callTool({
          name: 'set_env',
          arguments: { projectId, key: 'AUTOMATION', value },
        });
        expect(saved.isError).not.toBe(true);
        await db.insert(buildLogs).values({
          build_id: build.id,
          message: 'test marker ' + value + ' ' + secret,
          level: 'info',
        });
        const logs = JSON.stringify(
          await direct.callTool({
            name: 'get_build_logs',
            arguments: { projectId, buildId: build.id },
          }),
        );
        expect(logs).toContain('test marker');
        expect(logs).not.toContain(value);
        expect(logs).not.toContain(secret!);
      } finally {
        await direct.close();
        await db.delete(builds).where(eq(builds.id, build.id));
      }
    });
    it('queues a real build and cancels it after review', async () => {
      const result = await call('deploy', { projectId });
      const [build] = await db.select().from(builds).where(eq(builds.project_id, projectId));
      expect(JSON.stringify(result)).toContain(build.id);
      const args = { projectId, buildId: build.id };
      expect((await call('cancel_build', args)).isError).toBe(true);
      const event = (await overview(owner)).activity.find((a) => a.tool === 'cancel_build')!;
      await decide(owner, event.id, true);
      expect(JSON.stringify(await call('cancel_build', args))).toContain('cancelled');
      expect(await BuildQueue.getJob(build.id)).toBeUndefined();
    });
    it('requires GitHub push access, detects Vite and queues the selected branch', async () => {
      const { auth } = await import('../lib/auth');
      const { GitHubService } = await import('../services/github-service');
      const { GitHubDeploymentStatus } = await import('../services/github-deployment-status');
      const { ProjectService } = await import('../services/project-service');
      const { githubInstallations } = await import('../db/schema');
      const publisher = new Client({ name: 'publisher', version: '1' });
      const secret = await issue(owner, {
        ...input,
        projectIds: null,
        scopes: ['projects', 'deploy', 'read'],
        review: false,
      });
      const installationId = Date.now();
      const original = globalThis.fetch;
      let push = false;
      const provider = spyOn(auth.api, 'getAccessToken').mockResolvedValue({
        accessToken: 'user',
      } as Awaited<ReturnType<typeof auth.api.getAccessToken>>);
      const jwt = spyOn(GitHubService, 'generateAppJWT').mockReturnValue('app');
      const installation = spyOn(GitHubService, 'getInstallationToken').mockResolvedValue(
        'installation',
      );
      const report = spyOn(GitHubDeploymentStatus, 'report').mockResolvedValue(undefined);
      const head = spyOn(GitHubDeploymentStatus, 'resolveBranchHead').mockResolvedValue({
        sha: 'a'.repeat(40),
        message: null,
      });
      const port = spyOn(ProjectService, 'allocateNextPort').mockResolvedValue(41010);
      const github = spyOn(globalThis, 'fetch').mockImplementation((async (
        input: Parameters<typeof fetch>[0],
        init?: RequestInit,
      ) => {
        if (!String(input).startsWith('https://api.github.com/')) return original(input, init);
        const path = String(input).split('example/site')[1];
        if (path === '')
          return Response.json({
            id: 42,
            full_name: 'example/site',
            permissions: { push },
            default_branch: 'main',
          });
        if (path === '/installation')
          return Response.json({
            id: installationId,
            account: { id: 1, login: 'example', type: 'User' },
          });
        if (path === '/contents/client/?ref=prod')
          return Response.json([{ name: 'vite.config.ts' }]);
        throw new Error('Unexpected GitHub request');
      }) as typeof fetch);
      try {
        await publisher.connect(
          new StreamableHTTPClientTransport(endpoint, {
            requestInit: { headers: { Authorization: 'Bearer ' + secret } },
          }),
        );
        const publish = () =>
          publisher.callTool({
            name: 'publish_project',
            arguments: { repository: 'example/site', branch: 'prod', root: 'client' },
          });
        expect(JSON.stringify(await publish())).toContain('write access');
        expect(installation).not.toHaveBeenCalled();
        push = true;
        const result = await publish();
        expect(JSON.stringify(result)).toContain('vite');
        const [site] = await db
          .select()
          .from(projects)
          .where(eq(projects.github_installation_id, String(installationId)));
        expect(site.owner_id).toBe(owner);
        expect(site.auto_deploy).toBe(true);
        const [build] = await db.select().from(builds).where(eq(builds.project_id, site.id));
        const job = await BuildQueue.getJob(build.id);
        expect(job?.data).toMatchObject({
          branch: 'prod',
          root_directory: 'client',
          app_type: 'vite',
          commit_sha: 'a'.repeat(40),
        });
      } finally {
        for (const stub of [github, provider, jwt, installation, report, head, port])
          stub.mockRestore();
        await publisher.close();
        const sites = await db
          .select()
          .from(projects)
          .where(eq(projects.github_installation_id, String(installationId)));
        for (const site of sites) {
          const rows = await db.delete(builds).where(eq(builds.project_id, site.id)).returning();
          for (const row of rows) await (await BuildQueue.getJob(row.id))?.remove();
          await db.delete(projects).where(eq(projects.id, site.id));
        }
        await db
          .delete(githubInstallations)
          .where(eq(githubInstallations.github_installation_id, String(installationId)));
      }
    });
    it('rejects expired and revoked credentials on subsequent requests', async () => {
      const expired = await issue(owner, { ...input, name: 'expired', scopes: ['read'] });
      await db
        .update(agentTokens)
        .set({ expires: new Date(0) })
        .where(eq(agentTokens.digest, digest(expired!)));
      const post = (secret: string) =>
        fetch(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + secret } });
      expect((await post(expired!)).status).toBe(401);
      const grant = await db.query.agentTokens.findFirst({
        where: eq(agentTokens.digest, digest(token)),
      });
      if (!grant) throw new Error('Missing test grant');
      expect((await dashboard('/' + grant.id, 'DELETE')).status).toBe(200);
      expect((await post(token)).status).toBe(401);
    });
  });
}
