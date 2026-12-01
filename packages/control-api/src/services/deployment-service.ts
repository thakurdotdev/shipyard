import { config } from '@shipyard/config';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { deployments, projects } from '../db/schema';
import type { DeploymentStatus, LogLevel } from '../db/schema';
import { EnvService } from './env-service';
import { DomainService, provisionMatches } from './domain-service';
import { domainAliases, siteNameFor } from './domain-names';
import { LogService } from './log-service';
import { EventStreamService } from './event-stream-service';
import { isStaticFramework, servesStaticFiles } from '../config/framework-config';
import { GateService } from './gate-service';
import { AnalyticsService } from './analytics-service';
import { GitHubDeploymentStatus } from './github-deployment-status';
import { DeployNotifications } from './deploy-notifications';
import { deployEngineFetch } from './deploy-engine-client';

const IS_PLATFORM_PROD = config.isProduction;

/** Saves a line to the build's log and streams it to anyone watching. */
async function logToBuild(buildId: string, message: string, level: LogLevel) {
  try {
    await LogService.persist(buildId, message, level);
    EventStreamService.broadcast(buildId, message, level);
  } catch (error) {
    console.error(`[DeploymentService] Could not write to the log of build ${buildId}:`, error);
  }
}

export const DeploymentService = {
  /** Puts a build live (auto-deploy, redeploy or rollback) and reports it on GitHub. */
  /**
   * Puts a build live (auto-deploy, redeploy or rollback), reports it on GitHub and
   * notifies the owner. `notify: false` for callers that send their own notification.
   */
  async activateBuild(projectId: string, buildId: string, options: { notify?: boolean } = {}) {
    const notify = options.notify ?? true;
    const startedAt = Date.now();
    void GitHubDeploymentStatus.report(buildId, 'deploying');
    // Every activation (auto-deploy, promote, rollback, redeploy) opens and closes its own
    // section of the build's log, so a log read later says how each attempt ended.
    await logToBuild(buildId, '🚀 Starting deployment\n', 'deploy');
    try {
      const result = await this.runActivation(projectId, buildId);
      await logToBuild(
        buildId,
        `✅ Live in ${((Date.now() - startedAt) / 1000).toFixed(1)}s\n`,
        'success',
      );
      void GitHubDeploymentStatus.report(buildId, 'success');
      if (notify) DeployNotifications.live(buildId);
      return result;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      await logToBuild(
        buildId,
        `❌ Deployment failed: ${reason}\nProduction keeps serving the previous deployment.\n`,
        'error',
      );
      void GitHubDeploymentStatus.report(buildId, 'failure', 'Deployment failed');
      if (notify) {
        DeployNotifications.deployFailed(buildId, error instanceof Error ? error.message : '');
      }
      throw error;
    }
  },

  async runActivation(projectId: string, buildId: string) {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });

    if (!project) throw new Error('Project not found');
    // Ensure we don't proceed if port is missing
    const directStatic = isStaticFramework(project.app_type) && IS_PLATFORM_PROD;
    if (!directStatic && !project.port) throw new Error('Project has no assigned port');

    // Fetch and decrypt environment variables for this project
    const envVarsObject = await EnvService.getAsRecord(projectId);

    let deploymentId: string;
    try {
      // Look for existing deployment for this build
      const existingDeployment = await db.query.deployments.findFirst({
        where: eq(deployments.build_id, buildId),
      });

      if (existingDeployment) {
        // Update existing deployment
        await db
          .update(deployments)
          .set({
            status: 'pending',
            status_message: 'Preparing deployment...',
            failed_at_step: null,
            activated_at: new Date(),
          })
          .where(eq(deployments.id, existingDeployment.id));

        deploymentId = existingDeployment.id;
      } else {
        // Create new deployment record
        const [deployment] = await db
          .insert(deployments)
          .values({
            project_id: projectId,
            build_id: buildId,
            status: 'pending',
            status_message: 'Preparing deployment...',
          })
          .returning();

        deploymentId = deployment.id;
      }

      // Broadcast initial pending state
      await this.broadcastStatus(
        projectId,
        deploymentId,
        buildId,
        'pending',
        'Preparing deployment...',
      );
    } catch (dbError: any) {
      console.error(`[DeploymentService] Failed to prepare deployment record:`, dbError);
      throw new Error(`Failed to prepare deployment record: ${dbError.message}`);
    }

    // ──────────────────────────────────────────────
    // Step 1: Domain provisioning (DNS + SSL) — production only
    // ──────────────────────────────────────────────
    if (IS_PLATFORM_PROD && project.domain) {
      const subdomain = siteNameFor(project.domain);
      const aliases = domainAliases(project);

      // Check if domain is already provisioned
      const domainProvision = await DomainService.getByProjectId(projectId);
      // Provisioned for exactly this domain and www setting (it may have just changed).
      const isFullyProvisioned =
        domainProvision &&
        provisionMatches(domainProvision, project.domain.toLowerCase(), aliases) &&
        (domainProvision.dns_status === 'created' || domainProvision.dns_status === 'proxied') &&
        domainProvision.ssl_status === 'issued';

      if (!isFullyProvisioned) {
        try {
          const result = await DomainService.provision(
            projectId,
            subdomain,
            servesStaticFiles(project) ? null : project.port,
            async (step, message) => {
              // Map domain provisioning steps to deployment statuses
              await this.updateDeploymentStatus(deploymentId, step as DeploymentStatus, message);
              await this.broadcastStatus(
                projectId,
                deploymentId,
                buildId,
                step as DeploymentStatus,
                message,
              );
              // Pipe to build log stream for real-time UI visibility
              const logMsg = `🌐 ${message}\n`;
              await LogService.persist(buildId, logMsg, 'deploy');
              EventStreamService.broadcast(buildId, logMsg, 'deploy');
            },
            buildId,
            // The activation below writes the site in one switch (and takes over any
            // existing site for this domain then), so provisioning leaves Nginx alone.
            { aliases, deferNginx: true },
          );

          if (!result.success) {
            await this.updateDeploymentStatus(
              deploymentId,
              'failed',
              result.error || 'Domain provisioning failed',
            );
            await this.broadcastStatus(
              projectId,
              deploymentId,
              buildId,
              'failed',
              result.error || 'Domain provisioning failed',
            );
            const failMsg = `❌ Domain provisioning failed: ${result.error || 'Unknown error'}\n`;
            await LogService.persist(buildId, failMsg, 'error');
            EventStreamService.broadcast(buildId, failMsg, 'error');

            // Store which step failed for retry
            await db
              .update(deployments)
              .set({ failed_at_step: result.failedAtStep || 'domain_provisioning' })
              .where(eq(deployments.id, deploymentId));

            throw new Error(result.error || 'Domain provisioning failed');
          }

          const successMsg = `✅ Domain and SSL provisioned: https://${result.fullDomain}\n`;
          await LogService.persist(buildId, successMsg, 'success');
          EventStreamService.broadcast(buildId, successMsg, 'success');
        } catch (error: any) {
          if (
            error.message.includes('Domain provisioning failed') ||
            error.message.includes('DNS') ||
            error.message.includes('SSL')
          ) {
            // Already handled above
            throw error;
          }
          // Unexpected error
          await this.updateDeploymentStatus(
            deploymentId,
            'failed',
            `Domain provisioning error: ${error.message}`,
          );
          await this.broadcastStatus(
            projectId,
            deploymentId,
            buildId,
            'failed',
            `Domain provisioning error: ${error.message}`,
          );
          const errMsg = `❌ Domain provisioning error: ${error.message}\n`;
          await LogService.persist(buildId, errMsg, 'error');
          EventStreamService.broadcast(buildId, errMsg, 'error');
          throw error;
        }
      } else {
        // Domain already provisioned — skip to app deployment
        await this.updateDeploymentStatus(
          deploymentId,
          'nginx_configured',
          'Domain already provisioned',
        );
        await this.broadcastStatus(
          projectId,
          deploymentId,
          buildId,
          'nginx_configured',
          'Domain already provisioned',
        );
        const logMsg = `🌐 Domain already provisioned (${project.domain})\n`;
        await LogService.persist(buildId, logMsg, 'info');
        EventStreamService.broadcast(buildId, logMsg, 'info');
      }
    }

    // ──────────────────────────────────────────────
    // Step 2: Start application via Deploy Engine
    // ──────────────────────────────────────────────
    await this.updateDeploymentStatus(deploymentId, 'app_starting', 'Starting application...');
    await this.broadcastStatus(
      projectId,
      deploymentId,
      buildId,
      'app_starting',
      'Starting application...',
    );

    try {
      const subdomain = project.domain
        ? siteNameFor(project.domain)
        : project.name
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, '-')
            .replace(/^-+|-+$/g, '');

      // Read now, not when the activation started: domain setup can take minutes.
      const analytics = await AnalyticsService.forProject(projectId);
      const res = await deployEngineFetch(`/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          buildId: buildId,
          port: directStatic ? null : project.port,
          appType: project.app_type,
          subdomain,
          rootDirectory: project.root_directory,
          envVars: envVarsObject,
          projectName: project.name,
          gated: await GateService.isEnabled(projectId),
          preDeployCommand: project.pre_deploy_command,
          aliases: domainAliases(project),
          // Always explicit: the stored setting wins over whatever the live config has.
          analytics,
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(`Deploy Engine activation failed: ${err}`);
      }
      const activation = (await res.json().catch(() => ({}))) as { hosting?: string };
      // Older engines don't say; only Vite was ever static there.
      const servingMode =
        activation.hosting === 'static' || activation.hosting === 'process'
          ? activation.hosting
          : directStatic
            ? 'static'
            : 'process';

      // ──────────────────────────────────────────────
      // Step 3: Mark as active
      // ──────────────────────────────────────────────
      try {
        await db.transaction(async (tx) => {
          // Vite never needs its port again. A Next.js export keeps it, so switching
          // back to a server build later still has one.
          await tx
            .update(projects)
            .set(
              directStatic
                ? { port: null, serving_mode: servingMode }
                : { serving_mode: servingMode },
            )
            .where(eq(projects.id, projectId));
          // Mark all current active deployments for this project as inactive
          await tx
            .update(deployments)
            .set({ status: 'inactive', status_message: null })
            .where(and(eq(deployments.project_id, projectId), eq(deployments.status, 'active')));

          // Update this deployment to active
          await tx
            .update(deployments)
            .set({
              status: 'active',
              status_message: 'Application is live',
              failed_at_step: null,
            })
            .where(eq(deployments.id, deploymentId));
        });

        // Broadcast successful activation
        await this.broadcastStatus(
          projectId,
          deploymentId,
          buildId,
          'active',
          'Application is live! 🎉',
        );

        // The tracker switch may have changed while the engine was activating; this
        // activation then wrote the old setting over it.
        void AnalyticsService.reconcile(projectId, analytics);

        // Retention runs after the switch, so a failed deploy never deletes anything.
        void import('./build-retention')
          .then(({ pruneProjectBuilds }) => pruneProjectBuilds(projectId, buildId))
          .catch((error) => console.error('[DeploymentService] Build retention failed:', error));
      } catch (dbError: any) {
        console.error(
          `[DeploymentService] Database transaction FAILED for build ${buildId}:`,
          dbError,
        );
        await this.updateDeploymentStatus(
          deploymentId,
          'failed',
          `Database error: ${dbError.message}`,
        );
        await this.broadcastStatus(
          projectId,
          deploymentId,
          buildId,
          'failed',
          `Database error: ${dbError.message}`,
        );
        throw new Error(`Failed to update deployment database: ${dbError.message}`);
      }
    } catch (deployError: any) {
      console.error(
        `[DeploymentService] Deployment activation failed for build ${buildId}:`,
        deployError,
      );

      try {
        await this.updateDeploymentStatus(deploymentId, 'failed', deployError.message);
        await this.broadcastStatus(projectId, deploymentId, buildId, 'failed', deployError.message);
      } catch (updateError) {
        console.error(`[DeploymentService] Failed to mark deployment as failed:`, updateError);
      }

      throw deployError;
    }

    return true;
  },

  async stop(projectId: string) {
    const activeDeployment = await db.query.deployments.findFirst({
      where: and(eq(deployments.project_id, projectId), eq(deployments.status, 'active')),
    });

    if (!activeDeployment) {
      throw new Error('No active deployment found');
    }

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (!project || (!project.port && !servesStaticFiles(project))) {
      throw new Error('Project or runtime port not found');
    }

    // Call Deploy Engine

    const res = await deployEngineFetch(`/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        port: project.port,
        projectId,
        buildId: activeDeployment.build_id,
        appType: project.app_type,
        subdomain: project.domain ? siteNameFor(project.domain) : undefined,
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Deploy Engine stop failed: ${err}`);
    }

    // Update DB status
    await db
      .update(deployments)
      .set({ status: 'inactive', status_message: 'Deployment stopped' })
      .where(eq(deployments.id, activeDeployment.id));
    void GitHubDeploymentStatus.report(activeDeployment.build_id, 'inactive');

    return true;
  },

  // ─── Helpers ────────────────────────────────────

  async updateDeploymentStatus(
    deploymentId: string,
    status: DeploymentStatus | string,
    message?: string,
  ) {
    await db
      .update(deployments)
      .set({
        status,
        status_message: message || null,
      })
      .where(eq(deployments.id, deploymentId));
  },

  async broadcastStatus(
    projectId: string,
    deploymentId: string,
    buildId: string,
    status: DeploymentStatus | string,
    message?: string,
  ) {
    EventStreamService.broadcastDeploymentUpdate(projectId, {
      id: deploymentId,
      project_id: projectId,
      build_id: buildId,
      status,
      status_message: message,
    });
  },
};
