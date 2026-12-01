/**
 * Build logs against a real Postgres: ordering, retried batches and resuming.
 *
 *   TEST_DATABASE_URL=postgres://... (migrated) DATABASE_URL=$TEST_DATABASE_URL \
 *     bun test src/services/log-service.integration.test.ts
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';

const enabled =
  Boolean(process.env.TEST_DATABASE_URL) &&
  process.env.DATABASE_URL === process.env.TEST_DATABASE_URL;

(enabled ? describe : describe.skip)('build logs', async () => {
  if (!enabled) return;
  const { db } = await import('../db');
  const schema = await import('../db/schema');
  const { eq } = await import('drizzle-orm');
  const { LogService } = await import('./log-service');
  const { EventStreamService } = await import('./event-stream-service');

  let projectId: string;
  let buildId: string;
  const streamed: { message: string; meta: { id?: string; seq?: number } }[] = [];
  const broadcast = spyOn(EventStreamService, 'broadcast').mockImplementation(
    (_build: string, message: string, _level?: string, meta = {}) => {
      streamed.push({ message, meta });
    },
  );

  const line = (message: string, at?: string) => ({
    id: crypto.randomUUID(),
    level: 'info' as const,
    message,
    at,
  });

  beforeAll(async () => {
    const [project] = await db
      .insert(schema.projects)
      .values({ name: 'log-test', github_url: 'x', build_command: 'b', app_type: 'vite' })
      .returning();
    projectId = project.id;
    const [build] = await db
      .insert(schema.builds)
      .values({ project_id: projectId, status: 'building' })
      .returning();
    buildId = build.id;
  });

  afterAll(async () => {
    broadcast.mockRestore();
    await db.delete(schema.builds).where(eq(schema.builds.id, buildId));
    await db.delete(schema.projects).where(eq(schema.projects.id, projectId));
  });

  test('keeps the order lines were written in, even with the same time', async () => {
    const at = new Date().toISOString();
    const first = await LogService.writeBatch(buildId, [line('one', at), line('two', at)]);
    await LogService.write(buildId, 'three');
    const logs = await LogService.getLogs(buildId);
    expect(logs.map((l) => l.message)).toEqual(['one\n', 'two\n', 'three\n']);
    expect(logs[0].seq).toBeLessThan(logs[1].seq);
    // The engine's time is kept for its lines.
    expect(first[0].timestamp.toISOString()).toBe(at);
  });

  test('a retried batch is saved and streamed once', async () => {
    const batch = [line('retry a'), line('retry b')];
    streamed.length = 0;
    const firstTry = await LogService.writeBatch(buildId, batch);
    const secondTry = await LogService.writeBatch(buildId, batch);
    expect(firstTry).toHaveLength(2);
    expect(secondTry).toHaveLength(0);
    expect(streamed.map((s) => s.message)).toEqual(['retry a\n', 'retry b\n']);
    const logs = await LogService.getLogs(buildId);
    expect(logs.filter((l) => l.message.startsWith('retry'))).toHaveLength(2);
  });

  test('streams each line with the id and position it was saved under', async () => {
    streamed.length = 0;
    const saved = await LogService.write(buildId, 'live');
    expect(streamed[0].meta).toMatchObject({ id: saved.id, seq: saved.seq });
  });

  test('resumes after a position', async () => {
    const logs = await LogService.getLogs(buildId);
    const after = await LogService.getLogsAfter(buildId, logs[1].seq);
    expect(after.map((l) => l.id)).toEqual(logs.slice(2).map((l) => l.id));
  });

  test('ignores an engine clock that is far off, and ends every line', async () => {
    const [saved] = await LogService.writeBatch(buildId, [
      line('no newline', '2001-01-01T00:00:00.000Z'),
    ]);
    expect(saved.message).toBe('no newline\n');
    expect(Math.abs(saved.timestamp.getTime() - Date.now())).toBeLessThan(60_000);
  });
});
