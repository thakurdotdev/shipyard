import { hasInternalToken } from '@shipyard/config';
import { Elysia } from 'elysia';
import { LogLevel } from '../db/schema';
import { BuildQueue } from '../queue';
import { BuildService } from '../services/build-service';
import { LOG_LEVELS, LogService } from '../services/log-service';
import { ProjectAccessService } from '../services/project-access-service';
import { EventStreamService } from '../services/event-stream-service';

export const buildsRoutes = new Elysia()
  .group('/projects/:id/builds', (app) =>
    app
      .post('/', async ({ params: { id }, request, set }) => {
        const project = await ProjectAccessService.getOwnedProject(request, id);
        if (!project) {
          set.status = 404;
          return { error: 'Project not found' };
        }

        const build = await BuildService.create({
          project_id: id,
          status: 'pending',
        });

        return build;
      })
      .get('/', async ({ params: { id }, request, set }) => {
        if (!(await ProjectAccessService.getOwnedProject(request, id))) {
          set.status = 404;
          return { error: 'Project not found' };
        }
        return await BuildService.getByProjectId(id);
      }),
  )
  .group('/builds', (app) =>
    app
      .get('/queue/stats', async () => {
        // Get queue statistics
        return await BuildQueue.getQueueInfo();
      })
      .get('/:id', async ({ params: { id }, request, set }) => {
        const build = await BuildService.getById(id);
        if (!build || !(await ProjectAccessService.getOwnedProject(request, build.project_id))) {
          set.status = 404;
          return { error: 'Build not found' };
        }
        return build;
      })
      .get('/:id/queue-position', async ({ params: { id }, request, set }) => {
        const build = await BuildService.getById(id);
        if (!build || !(await ProjectAccessService.getOwnedProject(request, build.project_id))) {
          set.status = 404;
          return { error: 'Build not found' };
        }
        // Get job position in queue
        const position = await BuildQueue.getJobPosition(id);
        const stats = await BuildQueue.getStats();
        return {
          position,
          totalWaiting: stats.waiting,
          totalActive: stats.active,
          isActive: position === 0,
          isWaiting: position > 0,
          notFound: position === -1,
        };
      })
      .get('/:id/logs', async ({ params: { id }, query, request, set }) => {
        const build = await BuildService.getById(id);
        if (!build || !(await ProjectAccessService.getOwnedProject(request, build.project_id))) {
          set.status = 404;
          return { error: 'Build not found' };
        }
        // `?after=<seq>` returns only lines saved after that one, so a client can resume
        // after a dropped stream. `?since=<ISO time>` is the older, inexact form.
        const { after, since } = (query ?? {}) as { after?: string; since?: string };
        if (after !== undefined && /^\d+$/.test(after)) {
          return await LogService.getLogsAfter(id, Number(after));
        }
        if (since) {
          const ts = new Date(since);
          if (!Number.isNaN(ts.getTime())) {
            return await LogService.getLogsSince(id, ts);
          }
        }
        return await LogService.getLogs(id);
      })
      .get('/:id/logs/stream', async ({ params: { id }, request, set }) => {
        const build = await BuildService.getById(id);
        if (!build || !(await ProjectAccessService.getOwnedProject(request, build.project_id))) {
          set.status = 404;
          return { error: 'Build not found' };
        }
        return EventStreamService.subscribeBuild(id);
      })
      .delete('/:id/logs', async ({ params: { id }, request, set }) => {
        const build = await BuildService.getById(id);
        if (!build || !(await ProjectAccessService.getOwnedProject(request, build.project_id))) {
          set.status = 404;
          return { error: 'Build not found' };
        }
        await LogService.clearLogs(id);
        return { success: true, message: 'Logs cleared' };
      })
      .delete('/:id', async ({ params: { id }, request, set }) => {
        // Ownership is verified by project; the service itself blocks the
        // currently-active build and anything queued/in progress.
        const build = await BuildService.getById(id);
        if (!build || !(await ProjectAccessService.getOwnedProject(request, build.project_id))) {
          set.status = 404;
          return { error: 'Build not found' };
        }
        try {
          const deleted = await BuildService.delete(id);
          if (!deleted) {
            set.status = 404;
            return { error: 'Build not found' };
          }
          EventStreamService.broadcastBuildUpdate(deleted.project_id, {
            id,
            deleted: true,
          });
          return { success: true, id: deleted.id, project_id: deleted.project_id };
        } catch (e: any) {
          set.status = 400;
          return { error: e.message };
        }
      }),
  );

/**
 * Build status and log callbacks from the Deploy Engine. These sit outside the session
 * guard, and a `success` status auto-activates the build, so they require the internal
 * token: without it anyone could reach them through the public `/api` prefix (or any
 * deployed app over loopback) and activate or spoof builds.
 */
export const internalBuildRoutes = new Elysia().group('/builds', (app) =>
  app
    .onBeforeHandle(({ request, set }) => {
      if (!hasInternalToken(request)) {
        set.status = 403;
        return { error: 'Forbidden' };
      }
    })
    .post('/:id/logs', async ({ params: { id }, body, set }) => {
      // Batches from the engine name each line, so a retried request saves it once.
      if (body && typeof body === 'object' && 'lines' in body) {
        const lines = LogService.parseBatch(body);
        if (typeof lines === 'string') {
          set.status = 400;
          return { error: lines };
        }
        try {
          const saved = await LogService.writeBatch(id, lines);
          return { success: true, saved: saved.length };
        } catch (error) {
          // The build was deleted: the engine must stop sending, not retry.
          if (isMissingBuild(error)) {
            set.status = 404;
            return { error: 'Build not found' };
          }
          throw error;
        }
      }
      // One unnamed line, as engines before the batch format sent it.
      const { logs, level } = body as { logs: string; level?: LogLevel };
      if (typeof logs !== 'string') {
        set.status = 400;
        return { error: 'Expected { lines: [...] } or { logs }' };
      }
      try {
        await LogService.write(id, logs, LOG_LEVELS.includes(level as LogLevel) ? level : 'info');
      } catch (error) {
        if (isMissingBuild(error)) {
          set.status = 404;
          return { error: 'Build not found' };
        }
        throw error;
      }
      return { success: true };
    })
    .put('/:id', async ({ params: { id }, body }) => {
      const { status } = body as { status: string };
      const updated = await BuildService.updateStatus(id, status as any);

      if (updated) {
        EventStreamService.broadcastBuildUpdate(updated.project_id, updated);
      }
      return updated;
    }),
);

/** A log line for a build that no longer exists breaks the foreign key. */
function isMissingBuild(error: unknown): boolean {
  const code =
    (error as { code?: unknown; cause?: { code?: unknown } } | null)?.code ??
    (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return code === '23503';
}
