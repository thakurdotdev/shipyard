import { config, deriveKey } from '@shipyard/config';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { and, count, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { agentEvents as events, agentTokens as tokens, projects } from '../db/schema';

export const permissions = {
  read: 'Projects, deployments and health',
  logs: 'Build and runtime logs (may contain secrets)',
  deploy: 'Deploy, cancel queued builds and roll back',
  projects: 'Create projects and change source code settings',
  domains: 'Manage DNS and domains (requires deploy)',
  env: 'List keys and write or delete environment variables',
  processes: 'Stop apps, and start or restart with deploy permission',
  system: 'Server CPU and memory statistics',
};
export type Scope = keyof typeof permissions;
export type Grant = typeof tokens.$inferSelect;
export class ToolError extends Error {}

export const tokenInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  days: z.int().min(1).max(365),
  scopes: z
    .array(z.enum(Object.keys(permissions) as Scope[]))
    .min(1)
    .max(8),
  projectIds: z.array(z.uuid()).min(1).max(200).nullable(),
  review: z.boolean(),
});

export function secureEndpoint(origin: string) {
  const url = new URL(origin);
  return (
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  );
}

// Bind approval to the exact secret without persisting it or a guessable plaintext hash.
export function reviewInput(grant: Grant, tool: string, args: object) {
  if (tool !== 'set_env') return JSON.stringify(args);
  const { projectId, key, value } = z
    .object({ projectId: z.uuid(), key: z.string(), value: z.string() })
    .parse(args);
  const fingerprint = createHmac('sha256', deriveKey(config.authSecret, 'mcp-env-review'))
    .update(JSON.stringify([grant.id, projectId, key, value]))
    .digest('hex');
  return JSON.stringify({ projectId, key, fingerprint });
}

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export async function issue(owner: string, input: z.infer<typeof tokenInput>) {
  const { days, projectIds, ...fields } = input;
  if (
    (fields.scopes.includes('projects') || fields.scopes.includes('domains')) &&
    !fields.scopes.includes('deploy')
  )
    return null;
  if (projectIds) {
    const owned = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.owner_id, owner), inArray(projects.id, projectIds)));
    if (owned.length !== projectIds.length || fields.scopes.includes('system')) return null;
  }
  const secret = 'sy_' + randomBytes(32).toString('base64url');
  await db.insert(tokens).values({
    ...fields,
    owner,
    projectIds,
    digest: digest(secret),
    expires: new Date(Date.now() + days * 86400000),
  });
  return secret;
}

export async function authenticate(header: string | null) {
  const secret = /^Bearer (sy_[\w-]{43})$/i.exec(header ?? '')?.[1];
  if (!secret) return;
  return db.query.agentTokens.findFirst({
    where: and(
      eq(tokens.digest, digest(secret)),
      isNull(tokens.revoked),
      gt(tokens.expires, new Date()),
    ),
  });
}

export async function overview(owner: string) {
  const grants = await db.query.agentTokens.findMany({
    where: eq(tokens.owner, owner),
    columns: { digest: false, owner: false },
    orderBy: desc(tokens.created),
  });
  const history = () =>
    db
      .select({
        id: events.id,
        name: tokens.name,
        tokenId: tokens.id,
        tool: events.tool,
        project: events.project,
        status: events.status,
        created: events.created,
        input: events.reviewInput,
      })
      .from(events)
      .innerJoin(tokens, eq(events.token, tokens.id));
  const [pending, recent] = await Promise.all([
    history()
      .where(
        and(
          eq(tokens.owner, owner),
          eq(events.status, 'pending'),
          gt(events.created, cutoff()),
          isNull(tokens.revoked),
          gt(tokens.expires, new Date()),
        ),
      )
      .orderBy(desc(events.created))
      .limit(100),
    history().where(eq(tokens.owner, owner)).orderBy(desc(events.created)).limit(100),
  ]);
  const activity = [...new Map([...pending, ...recent].map((e) => [e.id, e])).values()];
  return { permissions, grants, activity };
}

const cutoff = () => new Date(Date.now() - 10 * 60_000);
export async function decide(owner: string, id: string, approve: boolean) {
  const owned = db
    .select({ id: tokens.id })
    .from(tokens)
    .where(and(eq(tokens.owner, owner), isNull(tokens.revoked), gt(tokens.expires, new Date())));
  return db
    .update(events)
    .set({ status: approve ? 'approved' : 'denied' })
    .where(
      and(
        eq(events.id, id),
        inArray(events.token, owned),
        eq(events.status, 'pending'),
        gt(events.created, cutoff()),
      ),
    )
    .returning({ id: events.id });
}

// Consume a decision once, even when clients retry concurrently. Never store env values.
export async function begin(grant: Grant, tool: string, project: string | null, input?: string) {
  // Serialize only admission per grant. Never hold a DB transaction during tool execution.
  const result = await db.transaction(async (tx) => {
    const [active] = await tx
      .select({ id: tokens.id })
      .from(tokens)
      .where(and(eq(tokens.id, grant.id), isNull(tokens.revoked), gt(tokens.expires, new Date())))
      .for('update');
    if (!active) throw new ToolError('Invalid token.');
    const [recent] = await tx
      .select({ total: count() })
      .from(events)
      .where(and(eq(events.token, grant.id), gt(events.created, new Date(Date.now() - 60000))));
    if (recent.total >= 120) throw new ToolError('Token rate limit reached. Retry in one minute.');

    const token = grant.id;
    if (input && grant.review) {
      const match = and(
        eq(events.token, token),
        eq(events.tool, tool),
        eq(events.reviewInput, input),
        gt(events.created, cutoff()),
      );
      const [approval] = await tx
        .select({ id: events.id, status: events.status })
        .from(events)
        .where(and(match, inArray(events.status, ['approved', 'pending'])))
        .orderBy(desc(events.created))
        .limit(1);
      if (approval?.status === 'approved') {
        const [used] = await tx
          .update(events)
          .set({ status: 'running' })
          .where(and(eq(events.id, approval.id), eq(events.status, 'approved')))
          .returning();
        if (used) return used.id;
      }
      if (!approval)
        await tx
          .insert(events)
          .values({ token, tool, project, status: 'pending', reviewInput: input });
      return null;
    }
    const [event] = await tx
      .insert(events)
      .values({ token, tool, project, status: 'running' })
      .returning({ id: events.id });
    return event.id;
  });
  if (!result)
    throw new ToolError(
      'Review required in Settings → MCP. Retry the same call after approval within 10 minutes.',
    );
  return result;
}

export async function finish(id: string, status: 'ok' | 'failed') {
  try {
    await db.update(events).set({ status }).where(eq(events.id, id));
  } catch {
    // A lost audit update must not instruct the agent to repeat a completed mutation.
    console.error('[MCP] Could not finalize activity', id, status);
  }
}
