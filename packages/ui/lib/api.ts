import { API_URL } from '@/lib/api-url';

import {
  AccessSettings,
  AnalyticsRange,
  AnalyticsSettings,
  AnalyticsStats,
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

export const api = {
  getProjects: async (): Promise<Project[]> => {
    const res = await fetch(`${API_URL}/projects`, { credentials: 'include', cache: 'no-store' });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch projects' }));
      throw new Error(error.error || error.message || 'Failed to fetch projects');
    }
    return res.json();
  },
  createProject: async (data: any): Promise<Project> => {
    const res = await fetch(`${API_URL}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to create project' }));
      throw new Error(error.error || error.message || 'Failed to create project');
    }
    return res.json();
  },
  getProject: async (id: string): Promise<Project> => {
    const res = await fetch(`${API_URL}/projects/${id}`, { credentials: 'include' });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch project' }));
      throw new Error(error.error || error.message || 'Failed to fetch project');
    }
    return res.json();
  },
  getBuilds: async (projectId: string): Promise<Build[]> => {
    const res = await fetch(`${API_URL}/projects/${projectId}/builds`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch builds' }));
      throw new Error(error.error || error.message || 'Failed to fetch builds');
    }
    return res.json();
  },
  triggerBuild: async (projectId: string): Promise<Build> => {
    const res = await fetch(`${API_URL}/projects/${projectId}/builds`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to trigger build' }));
      throw new Error(error.error || error.message || 'Failed to trigger build');
    }
    return res.json();
  },
  getBuild: async (buildId: string): Promise<Build> => {
    const res = await fetch(`${API_URL}/builds/${buildId}`, { credentials: 'include' });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch build' }));
      throw new Error(error.error || error.message || 'Failed to fetch build');
    }
    return res.json();
  },
  getBuildLogs: async (buildId: string): Promise<LogEntry[]> => {
    const res = await fetch(`${API_URL}/builds/${buildId}/logs`, {
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to fetch build logs');
    return res.json();
  },
  /**
   * Fetch only the lines persisted after `since` (ISO timestamp). Used to
   * backfill lines missed over a flaky transport (e.g. polling reconnects).
   */
  getBuildLogsSince: async (buildId: string, since: string): Promise<LogEntry[]> => {
    const res = await fetch(
      `${API_URL}/builds/${buildId}/logs?since=${encodeURIComponent(since)}`,
      {
        credentials: 'include',
      },
    );
    if (!res.ok) throw new Error('Failed to fetch build logs');
    return res.json();
  },
  clearBuildLogs: async (buildId: string) => {
    const res = await fetch(`${API_URL}/builds/${buildId}/logs`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to clear build logs');
    return res.json();
  },
  getEnvVars: async (projectId: string): Promise<EnvVar[]> => {
    const res = await fetch(`${API_URL}/projects/${projectId}/env`, { credentials: 'include' });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch env vars' }));
      throw new Error(error.error || error.message || 'Failed to fetch env vars');
    }
    return res.json();
  },
  addEnvVar: async (projectId: string, data: any): Promise<EnvVar> => {
    const res = await fetch(`${API_URL}/projects/${projectId}/env`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to add env var' }));
      throw new Error(error.error || error.message || 'Failed to add env var');
    }
    return res.json();
  },
  deleteEnvVar: async (projectId: string, key: string) => {
    const res = await fetch(`${API_URL}/projects/${projectId}/env/${encodeURIComponent(key)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to delete env var' }));
      throw new Error(error.error || error.message || 'Failed to delete env var');
    }
    return res.json();
  },
  async activateBuild(buildId: string): Promise<Deployment> {
    const res = await fetch(`${API_URL}/deploy/build/${buildId}/activate`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to activate build' }));
      throw new Error(error.error || error.message || 'Failed to activate build');
    }
    return res.json();
  },
  async deleteBuild(buildId: string): Promise<{ success: boolean; id: string }> {
    const res = await fetch(`${API_URL}/builds/${buildId}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to delete build' }));
      throw new Error(error.error || error.message || 'Failed to delete build');
    }
    return res.json();
  },

  async getActiveDeployment(projectId: string): Promise<Deployment | null> {
    const res = await fetch(`${API_URL}/projects/${projectId}/deployment`, {
      credentials: 'include',
    });
    if (!res.ok) {
      if (res.status === 404) return null;
      const error = await res.json().catch(() => ({ error: 'Failed to get active deployment' }));
      throw new Error(error.error || error.message || 'Failed to get active deployment');
    }
    return res.json();
  },

  async configureProjectPreview(projectId: string): Promise<{
    preview_url: string | null;
    embeddable: boolean;
  }> {
    const res = await fetch(`${API_URL}/projects/${projectId}/preview`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to configure the deployment preview');
    return res.json();
  },

  async getAccessSettings(projectId: string): Promise<AccessSettings> {
    const res = await fetch(`${API_URL}/projects/${projectId}/access`, {
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to fetch access settings');
    return res.json();
  },

  async updateAccessSettings(
    projectId: string,
    data: { enabled?: boolean; password?: string; session_hours?: number },
  ): Promise<AccessSettings> {
    const res = await fetch(`${API_URL}/projects/${projectId}/access`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to update access settings' }));
      throw new Error(error.error || error.message || 'Failed to update access settings');
    }
    return res.json();
  },

  /** Whether Umami is connected, so new projects can turn analytics on. */
  async getAnalyticsStatus(): Promise<{ configured: boolean }> {
    const res = await fetch(`${API_URL}/projects/analytics-status`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return { configured: false };
    return res.json();
  },

  async getAnalyticsSettings(projectId: string): Promise<AnalyticsSettings> {
    const res = await fetch(`${API_URL}/projects/${projectId}/analytics`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('Failed to fetch analytics settings');
    return res.json();
  },

  /** `enabled` adds or removes the tracker; `website_id` links an existing website (null unlinks). */
  async updateAnalyticsSettings(
    projectId: string,
    change: { enabled?: boolean; website_id?: string | null },
  ): Promise<AnalyticsSettings> {
    const res = await fetch(`${API_URL}/projects/${projectId}/analytics`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(change),
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to update analytics' }));
      throw new Error(error.error || error.message || 'Failed to update analytics');
    }
    return res.json();
  },

  async getWebsiteChoices(projectId: string): Promise<WebsiteChoices> {
    const res = await fetch(`${API_URL}/projects/${projectId}/analytics/websites`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to list Umami websites' }));
      throw new Error(error.error || error.message || 'Failed to list Umami websites');
    }
    return res.json();
  },

  async getSiteTracker(projectId: string): Promise<SiteTracker> {
    const res = await fetch(`${API_URL}/projects/${projectId}/analytics/site-tracker`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('Failed to check the site');
    return res.json();
  },

  /** Link every unlinked project to its existing Umami website (by tracker on the site or domain). */
  async linkExistingAnalytics(): Promise<LinkExistingResult> {
    const res = await fetch(`${API_URL}/projects/analytics/link-existing`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to link websites' }));
      throw new Error(error.error || error.message || 'Failed to link websites');
    }
    return res.json();
  },

  async getAnalyticsStats(projectId: string, range: AnalyticsRange): Promise<AnalyticsStats> {
    const res = await fetch(`${API_URL}/projects/${projectId}/analytics/stats?range=${range}`, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to load analytics' }));
      throw new Error(error.error || error.message || 'Failed to load analytics');
    }
    return res.json();
  },

  async getUptimeSettings(projectId: string): Promise<UptimeSettings> {
    const res = await fetch(`${API_URL}/projects/${projectId}/uptime`, {
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Failed to fetch uptime settings');
    return res.json();
  },

  async updateUptimeSettings(
    projectId: string,
    data: { enabled?: boolean; endpoint_url?: string | null; interval_seconds?: number },
  ): Promise<UptimeSettings> {
    const res = await fetch(`${API_URL}/projects/${projectId}/uptime`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to update uptime settings' }));
      throw new Error(error.error || error.message || 'Failed to update uptime settings');
    }
    return res.json();
  },

  async deleteProject(projectId: string): Promise<Project> {
    const res = await fetch(`${API_URL}/projects/${projectId}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to delete project' }));
      throw new Error(error.error || error.message || 'Failed to delete project');
    }
    return res.json();
  },
  async updateProject(projectId: string, data: any): Promise<Project> {
    const res = await fetch(`${API_URL}/projects/${projectId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to update project' }));
      throw new Error(error.error || error.message || 'Failed to update project');
    }
    return res.json();
  },
  async stopDeployment(projectId: string) {
    const res = await fetch(`${API_URL}/projects/${projectId}/stop`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to stop deployment' }));
      throw new Error(error.error || error.message || 'Failed to stop deployment');
    }
    return res.json();
  },
  async checkDomainAvailability(subdomain: string) {
    const res = await fetch(`${API_URL}/domains/check?subdomain=${subdomain}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || 'Failed to check domain');
    }
    return res.json() as Promise<{ available: boolean }>;
  },
  async checkPortAvailability(port: number) {
    const res = await fetch(`${API_URL}/projects/check-port`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ port }),
      credentials: 'include',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Failed to check port' }));
      throw new Error(err.error || err.message || 'Failed to check port');
    }
    return res.json() as Promise<{ port: number; available: boolean; reason?: string }>;
  },
  async getNextAvailablePort() {
    const res = await fetch(`${API_URL}/projects/next-port`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Failed to allocate port' }));
      throw new Error(err.error || err.message || 'Failed to allocate port');
    }
    return res.json() as Promise<{ port: number; available: boolean }>;
  },

  // GitHub Integration
  async getGithubInstallations() {
    const res = await fetch(`${API_URL}/github/installations`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res
        .json()
        .catch(() => ({ error: 'Failed to fetch GitHub installations' }));
      throw new Error(error.error || error.message || 'Failed to fetch GitHub installations');
    }
    return res.json();
  },

  /**
   * Identity of the server's GitHub App: slug, name and the URL to install it.
   * The UI reads the install URL from here rather than hard-coding
   * `github.com/apps/<slug>/…`, so dev and production just work.
   */
  async getGithubApp(): Promise<{ id: string; slug: string; name: string; installUrl: string }> {
    const res = await fetch(`${API_URL}/github/app`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch GitHub App info' }));
      throw new Error(error.error || error.message || 'Failed to fetch GitHub App info');
    }
    return res.json();
  },

  async getRepoFolders(installationId: number, fullName: string) {
    const res = await fetch(
      `${API_URL}/github/installations/${installationId}/repositories/${fullName}/folders`,
      { credentials: 'include' },
    );
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to read the repository' }));
      throw new Error(error.error || error.message || 'Failed to read the repository');
    }
    return res.json() as Promise<{ folders: RepoFolder[] }>;
  },
  async getRepoBranches(installationId: number, fullName: string): Promise<BranchList> {
    const res = await fetch(
      `${API_URL}/github/installations/${installationId}/repositories/${fullName}/branches`,
      { credentials: 'include' },
    );
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Could not list branches' }));
      throw new Error(error.error || error.message || 'Could not list branches');
    }
    return res.json();
  },
  async getProjectBranches(projectId: string): Promise<BranchList> {
    const res = await fetch(`${API_URL}/projects/${projectId}/branches`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Could not list branches' }));
      throw new Error(error.error || error.message || 'Could not list branches');
    }
    return res.json();
  },
  async getGithubRepositories(installationId: number) {
    const res = await fetch(`${API_URL}/github/installations/${installationId}/repositories`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch repositories' }));
      throw new Error(error.error || error.message || 'Failed to fetch repositories');
    }
    return res.json();
  },

  // Infrastructure Services
  async getInfraServices() {
    const res = await fetch(`${API_URL}/infra/services`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch services' }));
      throw new Error(error.error || error.message || 'Failed to fetch services');
    }
    return res.json();
  },

  async getInfraService(id: string) {
    const res = await fetch(`${API_URL}/infra/services/${id}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch service' }));
      throw new Error(error.error || error.message || 'Failed to fetch service');
    }
    return res.json();
  },

  async createInfraService(data: {
    name: string;
    service_type: 'redis' | 'postgres';
    version?: string;
    bind_localhost?: boolean;
  }) {
    const res = await fetch(`${API_URL}/infra/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to create service' }));
      throw new Error(error.error || error.message || 'Failed to create service');
    }
    return res.json();
  },

  async deleteInfraService(id: string) {
    const res = await fetch(`${API_URL}/infra/services/${id}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to delete service' }));
      throw new Error(error.error || error.message || 'Failed to delete service');
    }
    return res.json();
  },

  async restartInfraService(id: string) {
    const res = await fetch(`${API_URL}/infra/services/${id}/restart`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to restart service' }));
      throw new Error(error.error || error.message || 'Failed to restart service');
    }
    return res.json();
  },

  async getInfraServiceLogs(id: string, tail: number = 100) {
    const res = await fetch(`${API_URL}/infra/services/${id}/logs?tail=${tail}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch logs' }));
      throw new Error(error.error || error.message || 'Failed to fetch logs');
    }
    return res.json();
  },

  // Notifications
  async getNotificationSettings(): Promise<NotificationSettings> {
    const res = await fetch(`${API_URL}/notifications`, { credentials: 'include' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not load notification settings');
    return data;
  },

  async updateNotificationPreferences(
    preferences: Partial<NotificationPreferences>,
  ): Promise<NotificationPreferences> {
    const res = await fetch(`${API_URL}/notifications/preferences`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preferences),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not save notification settings');
    return data;
  },

  async removeNotificationDevice(id: string): Promise<void> {
    const res = await fetch(`${API_URL}/notifications/subscriptions`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (!res.ok && res.status !== 404) throw new Error('Could not remove the device');
  },

  async sendTestNotification(id?: string): Promise<{ sent: number; failed: number }> {
    const res = await fetch(`${API_URL}/notifications/test`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(id ? { id } : {}),
    });
    const data = await res.json().catch(() => ({ sent: 0, failed: 0 }));
    if (!res.ok && data.sent === 0) {
      throw new Error(
        data.failed ? 'The push service rejected the notification' : 'No device to send to',
      );
    }
    return data;
  },

  // Custom domains
  async checkProjectDomain(projectId: string, domain: string, www: boolean): Promise<DomainCheck> {
    const query = new URLSearchParams({ domain, www: String(www) });
    const res = await fetch(`${API_URL}/domains/project/${projectId}/check?${query}`, {
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not check the domain');
    return data;
  },

  async changeProjectDomain(
    projectId: string,
    domain: string,
    wwwRedirect: boolean,
  ): Promise<{ started: boolean; check: DomainCheck }> {
    const res = await fetch(`${API_URL}/domains/project/${projectId}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, www_redirect: wwwRedirect }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not change the domain');
    return data;
  },

  async getDomainSwitch(projectId: string): Promise<DomainSwitch | null> {
    const res = await fetch(`${API_URL}/domains/project/${projectId}/switch`, {
      credentials: 'include',
    });
    if (!res.ok) return null;
    return (await res.json()).switch ?? null;
  },

  // Domain Provisioning
  async getDomainStatus(projectId: string) {
    const res = await fetch(`${API_URL}/domains/status/${projectId}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to fetch domain status' }));
      throw new Error(error.error || error.message || 'Failed to fetch domain status');
    }
    return res.json();
  },

  async provisionDomain(projectId: string) {
    const res = await fetch(`${API_URL}/domains/provision/${projectId}`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to provision domain' }));
      throw new Error(error.error || error.message || 'Failed to provision domain');
    }
    return res.json();
  },

  async retryDomainProvision(projectId: string) {
    const res = await fetch(`${API_URL}/domains/retry/${projectId}`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: 'Failed to retry domain provision' }));
      throw new Error(error.error || error.message || 'Failed to retry domain provision');
    }
    return res.json();
  },

  // SSE Realtime Streams
  getBuildLogsStreamUrl: (buildId: string): string => {
    return `${API_URL}/builds/${encodeURIComponent(buildId)}/logs/stream`;
  },

  getProjectEventsStreamUrl: (projectId: string): string => {
    return `${API_URL}/projects/${encodeURIComponent(projectId)}/events`;
  },
};
