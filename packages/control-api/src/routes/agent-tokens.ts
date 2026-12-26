import { config } from '@shipyard/config';
import { and, eq } from 'drizzle-orm';
import { Elysia, t } from 'elysia';
import { db } from '../db';
import { agentTokens } from '../db/schema';
import { decide, issue, overview, secureEndpoint, tokenInput } from '../mcp/access';
import { ProjectAccessService } from '../services/project-access-service';

export const agentTokenRoutes = new Elysia({ prefix: '/agent-tokens' })
  .resolve(async ({ request, status, set }) => {
    set.headers['cache-control'] = 'no-store';
    if (request.method !== 'GET' && request.headers.get('origin') !== config.publicUrl)
      return status(403, 'Invalid origin');
    const owner = await ProjectAccessService.userIdFromRequest(request);
    if (!owner) return status(401, 'Unauthorized');
    return { owner };
  })
  .get('/', ({ owner }) => overview(owner))
  .post('/', async ({ body, owner, status }) => {
    if (!secureEndpoint(config.publicUrl))
      return status(403, { error: 'Configure HTTPS before issuing MCP tokens.' });
    const parsed = tokenInput.safeParse(body);
    if (!parsed.success)
      return status(400, { error: 'Check token name, expiration, projects and permissions.' });
    const token = await issue(owner, parsed.data);
    if (!token) return status(400, { error: 'Invalid project selection or server permission.' });
    return { token };
  })
  .delete(
    '/:id',
    async ({ owner, params, status }) => {
      const [row] = await db
        .update(agentTokens)
        .set({ revoked: new Date() })
        .where(and(eq(agentTokens.id, params.id), eq(agentTokens.owner, owner)))
        .returning({ id: agentTokens.id });
      return row ?? status(404, 'Unknown token');
    },
    { params: t.Object({ id: t.String({ format: 'uuid' }) }) },
  )
  .post(
    '/review/:id',
    async ({ owner, params, body, status }) => {
      const [row] = await decide(owner, params.id, body.approve);
      return row ?? status(409, { error: 'Review expired or already handled.' });
    },
    {
      params: t.Object({ id: t.String({ format: 'uuid' }) }),
      body: t.Object({ approve: t.Boolean() }),
    },
  );
