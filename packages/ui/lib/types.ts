import { AppType } from './framework-config';

export interface Project {
  id: string;
  name: string;
  github_url: string;
  root_directory: string | null;
  build_command: string;
  /** Runs before each release goes live, e.g. database migrations. */
  pre_deploy_command?: string | null;
  app_type: AppType;
  domain: string | null;
  port?: number | null;
  github_repo_id: string | null;
  github_repo_full_name: string | null;
  github_branch: string | null;
  github_installation_id: string | null;
  auto_deploy: boolean;
  auto_deploy_paths: string | null;
  /** Builds kept after each successful deploy; null keeps all. */
  keep_builds?: number | null;
  /** 'static' when the live deployment is files served by Nginx (Vite, Next.js export). */
  serving_mode?: 'static' | 'process' | null;
  /** Custom domain only: www.<domain> redirects to the domain. */
  www_redirect?: boolean;
  created_at: string;
  updated_at: string;
  latest_build?: Pick<
    Build,
    'id' | 'status' | 'commit_sha' | 'commit_message' | 'created_at' | 'completed_at'
  > | null;
  latest_deployment?: {
    id: string;
    build_id: string;
    status: DeploymentStatus;
    status_message: string | null;
    activated_at: string;
  } | null;
  uptime_status?: 'unknown' | 'up' | 'down' | null;
  /** True when visitors must enter a password to reach the deployed site. */
  access_protected?: boolean;
  /** Umami analytics: nginx adds the tracker to the site's pages. */
  analytics_enabled?: boolean;
  umami_website_id?: string | null;
  /** Set on create only, when the project was made but analytics could not be turned on. */
  analytics_error?: string;
}

export type DeploymentStatus =
  | 'pending'
  | 'dns_creating'
  | 'dns_created'
  | 'ssl_issuing'
  | 'ssl_issued'
  | 'nginx_configuring'
  | 'nginx_configured'
  | 'app_starting'
  | 'health_checking'
  | 'active'
  | 'inactive'
  | 'failed';

export interface Build {
  id: string;
  project_id: string;
  /** `cancelled`: skipped before it started because a newer commit was queued. */
  status: 'pending' | 'building' | 'success' | 'failed' | 'cancelled';
  commit_sha?: string | null;
  commit_message?: string | null;
  artifact_id: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface Deployment {
  id: string;
  project_id: string;
  build_id: string;
  status: 'active' | 'inactive';
  activated_at: string;
}

export interface AccessSettings {
  enabled: boolean;
  has_password: boolean;
  session_hours: number;
  /** False on development servers, where nothing sits in front of deployed apps. */
  enforced: boolean;
  domain: string | null;
}

export interface UmamiWebsite {
  id: string;
  name: string;
  domain: string | null;
}

export interface AnalyticsSettings {
  /** Umami is connected in platform Settings. */
  configured: boolean;
  /** nginx adds the Umami tracker to the site's pages. */
  enabled: boolean;
  /** The linked Umami website; its numbers show even while the tracker is off. */
  website_id: string | null;
  /** Its name and domain; null when unlinked or Umami can't be reached. */
  website: UmamiWebsite | null;
  /** The project's page in Umami. */
  dashboard_url: string | null;
  /** False on development servers, where nothing sits in front of deployed apps. */
  enforced: boolean;
}

export type AnalyticsRange = '24h' | '7d' | '30d';

export interface WebsiteChoices {
  websites: UmamiWebsite[];
  suggested_id: string | null;
  /** 'site': the live site already loads it. 'domain': the only one with the project's domain. */
  suggested_reason: 'site' | 'domain' | null;
}

export interface SiteTracker {
  /** False when the live site could not be fetched. */
  reachable: boolean;
  /** Umami website IDs the site's own code loads (not the tracker ShipYard adds). */
  app_website_ids: string[];
}

export interface LinkExistingResult {
  linked: {
    project_id: string;
    project_name: string;
    website_name: string;
    via: 'site' | 'domain';
  }[];
  unmatched: string[];
}

export interface AnalyticsSummary {
  configured: boolean;
  sites: (UmamiWebsite & {
    dashboard_url: string | null;
    active?: number | null;
    stats: Omit<AnalyticsStats, 'range' | 'top_pages'> | null;
  })[];
}

export interface AnalyticsMetricItem {
  name: string;
  count: number;
}

export interface AnalyticsSeriesPoint {
  x: string;
  y: number;
}

export interface AnalyticsSiteDetails {
  website_id: string;
  range: AnalyticsRange;
  active: number;
  stats: Omit<AnalyticsStats, 'range' | 'top_pages'>;
  unit: 'hour' | 'day';
  series: {
    pageviews: AnalyticsSeriesPoint[];
    sessions: AnalyticsSeriesPoint[];
  };
  top_pages: { path: string; views: number }[];
  referrers: AnalyticsMetricItem[];
  countries: AnalyticsMetricItem[];
  devices: AnalyticsMetricItem[];
  browsers: AnalyticsMetricItem[];
  os: AnalyticsMetricItem[];
}

export interface AnalyticsStats {
  range: AnalyticsRange;
  pageviews: number;
  visitors: number;
  visits: number;
  bounces: number;
  /** Seconds, summed over visits. */
  totaltime: number;
  /** The same numbers for the period just before. */
  previous: {
    pageviews: number;
    visitors: number;
    visits: number;
    bounces: number;
    totaltime: number;
  };
  top_pages: { path: string; views: number }[];
}

export interface UptimeCheck {
  id: string;
  checked_at: string;
  success: boolean;
  status_code: number | null;
  latency_ms: number | null;
  error: string | null;
}

export interface UptimeSummary {
  uptime_percentage: number | null;
  avg_latency_ms: number | null;
  total_checks: number;
  successful_checks: number;
  window_days: number;
}

export interface UptimeSettings {
  enabled: boolean;
  endpoint_url: string | null;
  interval_seconds: number;
  current_status: 'unknown' | 'up' | 'down';
  consecutive_failures: number;
  last_checked_at: string | null;
  down_since: string | null;
  history: UptimeCheck[];
  summary?: UptimeSummary;
}

export interface EnvVar {
  id: string;
  project_id: string;
  key: string;
  value: string;
  created_at: string;
  updated_at: string;
}

// Structured log types
export type LogLevel = 'info' | 'warning' | 'error' | 'success' | 'deploy';

export interface LogEntry {
  id: string;
  build_id: string;
  level: LogLevel;
  message: string;
  timestamp: string;
  /** Save order on the server; absent only from Control APIs before it existed. */
  seq?: number;
}

// Infrastructure Services
export type ServiceType = 'redis' | 'postgres';
export type ServiceStatus = 'running' | 'stopped' | 'error' | 'starting';

export interface InfraService {
  id: string;
  name: string;
  service_type: ServiceType;
  container_id: string | null;
  container_name: string;
  host: string;
  port: number;
  status: ServiceStatus;
  version: string | null;
  bind_localhost: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // Only available when fetching single service
  credentials?: {
    password: string;
    username?: string;
    database?: string;
  };
  connection_url?: string;
}

export interface MigrationSuggestion {
  command: string;
  reason: string;
  detail?: string;
}

/** A deployable folder found by the repository scan. */
/** A GitHub repository's branches, default branch first. */
export interface BranchList {
  default_branch: string | null;
  branches: { name: string; protected: boolean }[];
  /** More branches exist than were listed. */
  truncated: boolean;
}

export interface RepoFolder {
  path: string;
  name: string;
  framework: string | null;
  frameworkInfo: { name: string; icon: string; color: string };
  hasPackageJson: boolean;
  detectionReason?: string;
  preDeploy?: { command: string; reason: string } | null;
  preDeployOptions?: MigrationSuggestion[];
  migrationNotes?: string[];
  buildCommand?: { command: string; reason: string } | null;
  runtimeVersion?: string | null;
}

export interface DomainHostCheck {
  name: string;
  status: 'ours' | 'missing' | 'elsewhere' | 'unknown';
  detail?: string;
  proxied?: boolean;
}

/** What moving a project to a domain would do. */
export interface DomainCheck {
  domain: string;
  site: string;
  custom: boolean;
  www_redirect: boolean;
  zone: string | null;
  hosts: DomainHostCheck[];
  replaces: { file: string; names: string[] }[];
  errors: string[];
  warnings: string[];
}

export interface DomainSwitch {
  state: 'running' | 'done' | 'failed';
  domain: string;
  www_redirect: boolean;
  previous_domain: string | null;
  message: string;
  started_at: string;
  finished_at?: string;
}

export type NotificationEventKey =
  | 'deploy_succeeded'
  | 'deploy_failed'
  | 'deploy_started'
  | 'uptime_down'
  | 'uptime_recovered'
  | 'domain_changed';

export interface NotificationPreferences {
  events: Record<NotificationEventKey, { push: boolean; email: boolean }>;
  muted_projects: string[];
}

export interface NotificationDevice {
  id: string;
  device_label: string | null;
  created_at: string;
  last_success_at: string | null;
  failure_count: number;
  /** End of the push endpoint, to recognise this browser's own row. */
  endpoint_hint: string;
}

export interface NotificationSettings {
  events: { key: NotificationEventKey; label: string; description: string }[];
  preferences: NotificationPreferences;
  devices: NotificationDevice[];
  projects: { id: string; name: string; domain: string | null }[];
  push: { available: boolean; vapid_public_key: string | null; error: string | null };
  email: { available: boolean };
}
