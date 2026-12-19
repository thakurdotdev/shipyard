import { API_URL } from '@/lib/api-url';
import { ApiError, request, requestOrNull, send } from '@/lib/http';

import {
  AccessSettings,
  AnalyticsRange,
  AnalyticsSettings,
  AnalyticsSiteDetails,
  AnalyticsStats,
  AnalyticsSummary,
  LinkExistingResult,
  SiteTracker,
  WebsiteChoices,
  BranchList,
  DomainCheck,
  DomainSwitch,
  NotificationPreferences,
  NotificationSettings,
  Project,
  Build,
  Deployment,
  EnvVar,
  LogEntry,
  RepoFolder,
  UptimeSettings,
} from '@/lib/types';

export { ApiError };

const id = encodeURIComponent;

/**
 * Typed calls to the Control API. Every call sends the session cookie and throws an
 * ApiError with the server's message (or the text given here) when it fails.
 */
export const api = {
  // Projects
  getProjects: () => request<Project[]>('/projects', 'Failed to fetch projects'),

  createProject: (data: any) =>
    request<Project>('/projects', 'Failed to create project', { method: 'POST', json: data }),

  getProject: (projectId: string) =>
    request<Project>(`/projects/${id(projectId)}`, 'Failed to fetch project'),

  updateProject: (projectId: string, data: any) =>
    request<Project>(`/projects/${id(projectId)}`, 'Failed to update project', {
      method: 'PUT',
      json: data,
    }),

  deleteProject: (projectId: string) =>
    request<Project>(`/projects/${id(projectId)}`, 'Failed to delete project', {
      method: 'DELETE',
    }),

  stopDeployment: (projectId: string) =>
    request<any>(`/projects/${id(projectId)}/stop`, 'Failed to stop deployment', {
      method: 'POST',
    }),

  checkDomainAvailability: (subdomain: string) =>
    request<{ available: boolean }>(
      `/domains/check?subdomain=${id(subdomain)}`,
      'Failed to check domain',
    ),

  checkPortAvailability: (port: number) =>
    request<{ port: number; available: boolean; reason?: string }>(
      '/projects/check-port',
      'Failed to check port',
      { method: 'POST', json: { port } },
    ),

  getNextAvailablePort: () =>
    request<{ port: number; available: boolean }>('/projects/next-port', 'Failed to allocate port'),

  // Builds and deployments
  getBuilds: (projectId: string) =>
    request<Build[]>(`/projects/${id(projectId)}/builds`, 'Failed to fetch builds'),

  triggerBuild: (projectId: string) =>
    request<Build>(`/projects/${id(projectId)}/builds`, 'Failed to trigger build', {
      method: 'POST',
    }),

  getBuild: (buildId: string) => request<Build>(`/builds/${id(buildId)}`, 'Failed to fetch build'),

  getBuildLogs: (buildId: string) =>
    request<LogEntry[]>(`/builds/${id(buildId)}/logs`, 'Failed to fetch build logs'),

  /** Lines saved after position `seq`: exact, for resuming a dropped stream. */
  getBuildLogsAfter: (buildId: string, seq: number) =>
    request<LogEntry[]>(`/builds/${id(buildId)}/logs?after=${seq}`, 'Failed to fetch build logs'),

  clearBuildLogs: (buildId: string) =>
    request<any>(`/builds/${id(buildId)}/logs`, 'Failed to clear build logs', {
      method: 'DELETE',
    }),

  activateBuild: (buildId: string) =>
    request<Deployment>(`/deploy/build/${id(buildId)}/activate`, 'Failed to activate build', {
      method: 'POST',
    }),

  deleteBuild: (buildId: string) =>
    request<{ success: boolean; id: string }>(`/builds/${id(buildId)}`, 'Failed to delete build', {
      method: 'DELETE',
    }),

  /** The live deployment, or null when nothing is deployed. */
  getActiveDeployment: (projectId: string) =>
    requestOrNull<Deployment>(
      `/projects/${id(projectId)}/deployment`,
      'Failed to get active deployment',
    ),

  configureProjectPreview: (projectId: string) =>
    request<{ preview_url: string | null; embeddable: boolean }>(
      `/projects/${id(projectId)}/preview`,
      'Failed to configure the deployment preview',
      { method: 'POST' },
    ),

  // Environment variables
  getEnvVars: (projectId: string) =>
    request<EnvVar[]>(`/projects/${id(projectId)}/env`, 'Failed to fetch env vars'),

  addEnvVar: (projectId: string, data: any) =>
    request<EnvVar>(`/projects/${id(projectId)}/env`, 'Failed to add env var', {
      method: 'POST',
      json: data,
    }),

  deleteEnvVar: (projectId: string, key: string) =>
    request<any>(`/projects/${id(projectId)}/env/${id(key)}`, 'Failed to delete env var', {
      method: 'DELETE',
    }),

  // Password protection
  getAccessSettings: (projectId: string) =>
    request<AccessSettings>(`/projects/${id(projectId)}/access`, 'Failed to fetch access settings'),

  updateAccessSettings: (
    projectId: string,
    data: { enabled?: boolean; password?: string; session_hours?: number },
  ) =>
    request<AccessSettings>(
      `/projects/${id(projectId)}/access`,
      'Failed to update access settings',
      { method: 'PUT', json: data },
    ),

  // Analytics (Umami)
  /** Whether Umami is connected, so new projects can turn analytics on. */
  async getAnalyticsStatus(): Promise<{ configured: boolean }> {
    try {
      return await request<{ configured: boolean }>('/projects/analytics-status', '');
    } catch {
      return { configured: false };
    }
  },

  getAnalyticsSettings: (projectId: string) =>
    request<AnalyticsSettings>(
      `/projects/${id(projectId)}/analytics`,
      'Failed to fetch analytics settings',
    ),

  /** `enabled` adds or removes the tracker; `website_id` links an existing website (null unlinks). */
  updateAnalyticsSettings: (
    projectId: string,
    change: { enabled?: boolean; website_id?: string | null },
  ) =>
    request<AnalyticsSettings>(
      `/projects/${id(projectId)}/analytics`,
      'Failed to update analytics',
      {
        method: 'PUT',
        json: change,
      },
    ),

  getWebsiteChoices: (projectId: string) =>
    request<WebsiteChoices>(
      `/projects/${id(projectId)}/analytics/websites`,
      'Failed to list Umami websites',
    ),

  getSiteTracker: (projectId: string) =>
    request<SiteTracker>(
      `/projects/${id(projectId)}/analytics/site-tracker`,
      'Failed to check the site',
    ),

  /** Link every unlinked project to its existing Umami website (by tracker on the site or domain). */
  linkExistingAnalytics: () =>
    request<LinkExistingResult>('/projects/analytics/link-existing', 'Failed to link websites', {
      method: 'POST',
    }),

  getAnalyticsSummary: (range: AnalyticsRange) =>
    request<AnalyticsSummary>(
      `/projects/analytics/summary?range=${range}`,
      'Failed to load analytics',
    ),

  getAnalyticsSiteDetails: (websiteId: string, range: AnalyticsRange) =>
    request<AnalyticsSiteDetails>(
      `/projects/analytics/websites/${id(websiteId)}/details?range=${range}`,
      'Failed to load site analytics',
    ),

  analyticsFaviconUrl: (domain: string) =>
    `${API_URL}/projects/analytics/favicon?domain=${id(domain)}`,

  getAnalyticsStats: (projectId: string, range: AnalyticsRange) =>
    request<AnalyticsStats>(
      `/projects/${id(projectId)}/analytics/stats?range=${range}`,
      'Failed to load analytics',
    ),

  // Uptime
  getUptimeSettings: (projectId: string) =>
    request<UptimeSettings>(`/projects/${id(projectId)}/uptime`, 'Failed to fetch uptime settings'),

  updateUptimeSettings: (
    projectId: string,
    data: { enabled?: boolean; endpoint_url?: string | null; interval_seconds?: number },
  ) =>
    request<UptimeSettings>(
      `/projects/${id(projectId)}/uptime`,
      'Failed to update uptime settings',
      { method: 'PUT', json: data },
    ),

  // GitHub Integration
  getGithubInstallations: () =>
    request<any>('/github/installations', 'Failed to fetch GitHub installations'),

  /**
   * Identity of the server's GitHub App: slug, name and the URL to install it.
   * The UI reads the install URL from here rather than hard-coding
   * `github.com/apps/<slug>/…`, so dev and production just work.
   */
  getGithubApp: () =>
    request<{ id: string; slug: string; name: string; installUrl: string }>(
      '/github/app',
      'Failed to fetch GitHub App info',
    ),

  // `fullName` is owner/repo: its slash is part of the route.
  getRepoFolders: (installationId: number, fullName: string) =>
    request<{ folders: RepoFolder[] }>(
      `/github/installations/${installationId}/repositories/${fullName}/folders`,
      'Failed to read the repository',
    ),

  getRepoBranches: (installationId: number, fullName: string) =>
    request<BranchList>(
      `/github/installations/${installationId}/repositories/${fullName}/branches`,
      'Could not list branches',
    ),

  getProjectBranches: (projectId: string) =>
    request<BranchList>(`/projects/${id(projectId)}/branches`, 'Could not list branches'),

  getGithubRepositories: (installationId: number) =>
    request<any>(
      `/github/installations/${installationId}/repositories`,
      'Failed to fetch repositories',
    ),

  // Infrastructure Services
  getInfraServices: () => request<any>('/infra/services', 'Failed to fetch services'),

  getInfraService: (serviceId: string) =>
    request<any>(`/infra/services/${id(serviceId)}`, 'Failed to fetch service'),

  createInfraService: (data: {
    name: string;
    service_type: 'redis' | 'postgres';
    version?: string;
    bind_localhost?: boolean;
  }) => request<any>('/infra/services', 'Failed to create service', { method: 'POST', json: data }),

  deleteInfraService: (serviceId: string) =>
    request<any>(`/infra/services/${id(serviceId)}`, 'Failed to delete service', {
      method: 'DELETE',
    }),

  restartInfraService: (serviceId: string) =>
    request<any>(`/infra/services/${id(serviceId)}/restart`, 'Failed to restart service', {
      method: 'POST',
    }),

  getInfraServiceLogs: (serviceId: string, tail: number = 100) =>
    request<any>(`/infra/services/${id(serviceId)}/logs?tail=${tail}`, 'Failed to fetch logs'),

  // Notifications
  getNotificationSettings: () =>
    request<NotificationSettings>('/notifications', 'Could not load notification settings'),

  updateNotificationPreferences: (preferences: Partial<NotificationPreferences>) =>
    request<NotificationPreferences>(
      '/notifications/preferences',
      'Could not save notification settings',
      { method: 'PUT', json: preferences },
    ),

  /** Forget a device. One that is already gone counts as removed. */
  async removeNotificationDevice(deviceId: string): Promise<void> {
    await requestOrNull('/notifications/subscriptions', 'Could not remove the device', {
      method: 'DELETE',
      json: { id: deviceId },
    });
  },

  /** Succeeds when at least one device got the notification. */
  async sendTestNotification(deviceId?: string): Promise<{ sent: number; failed: number }> {
    const { res, data } = await send('/notifications/test', {
      method: 'POST',
      json: deviceId ? { id: deviceId } : {},
    });
    const result = (data ?? { sent: 0, failed: 0 }) as { sent: number; failed: number };
    if (!res.ok && !result.sent) {
      throw new ApiError(
        result.failed ? 'The push service rejected the notification' : 'No device to send to',
        res.status,
      );
    }
    return result;
  },

  // Custom domains
  checkProjectDomain: (projectId: string, domain: string, www: boolean) =>
    request<DomainCheck>(
      `/domains/project/${id(projectId)}/check?${new URLSearchParams({ domain, www: String(www) })}`,
      'Could not check the domain',
    ),

  changeProjectDomain: (projectId: string, domain: string, wwwRedirect: boolean) =>
    request<{ started: boolean; check: DomainCheck }>(
      `/domains/project/${id(projectId)}`,
      'Could not change the domain',
      { method: 'PUT', json: { domain, www_redirect: wwwRedirect } },
    ),

  /** The domain change in progress, or null (also when it can't be read). */
  async getDomainSwitch(projectId: string): Promise<DomainSwitch | null> {
    const { res, data } = await send(`/domains/project/${id(projectId)}/switch`);
    return res.ok ? (data?.switch ?? null) : null;
  },

  // Domain Provisioning
  getDomainStatus: (projectId: string) =>
    request<any>(`/domains/status/${id(projectId)}`, 'Failed to fetch domain status'),

  provisionDomain: (projectId: string) =>
    request<any>(`/domains/provision/${id(projectId)}`, 'Failed to provision domain', {
      method: 'POST',
    }),

  /** Ask Let's Encrypt for a new certificate now (when certbot's own renewal failed). */
  renewCertificate: (projectId: string) =>
    request<{ expiresAt: string | null; names: string[]; reloadError: string | null }>(
      `/domains/project/${id(projectId)}/certificate/renew`,
      'Could not renew the certificate',
      { method: 'POST' },
    ),

  retryDomainProvision: (projectId: string) =>
    request<any>(`/domains/retry/${id(projectId)}`, 'Failed to retry domain provision', {
      method: 'POST',
    }),

  // SSE Realtime Streams
  getBuildLogsStreamUrl: (buildId: string): string =>
    `${API_URL}/builds/${id(buildId)}/logs/stream`,

  getProjectEventsStreamUrl: (projectId: string): string =>
    `${API_URL}/projects/${id(projectId)}/events`,
};
