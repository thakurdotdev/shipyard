import {
  bigserial,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
  boolean,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    github_url: text('github_url').notNull(),
    root_directory: text('root_directory').default('./'),
    build_command: text('build_command').notNull(),
    /** Runs in the new build before it goes live (e.g. database migrations). */
    pre_deploy_command: text('pre_deploy_command'),
    app_type: varchar('app_type', { length: 50 }).notNull(), // Frontend: 'nextjs' | 'vite' | Backend: 'express' | 'hono' | 'elysia' | 'bun' | 'go'
    domain: varchar('domain', { length: 255 }).unique(),
    port: integer('port').unique(),
    github_repo_id: text('github_repo_id'),
    github_repo_full_name: text('github_repo_full_name'),
    github_branch: text('github_branch').default('main'),
    github_installation_id: text('github_installation_id').references(
      () => githubInstallations.github_installation_id,
    ),
    owner_id: text('owner_id').references(() => user.id, { onDelete: 'set null' }),
    auto_deploy: boolean('auto_deploy').default(true).notNull(),
    auto_deploy_paths: text('auto_deploy_paths'),
    /** Builds to keep after each successful deploy. Null keeps every build. */
    keep_builds: integer('keep_builds'),
    /**
     * How the live deployment is served: 'static' (files from Nginx, no process) or
     * 'process'. Set by each activation; null until the first one.
     */
    serving_mode: varchar('serving_mode', { length: 20 }),
    /** For a custom domain: also answer on www.<domain>, redirecting to the domain. */
    www_redirect: boolean('www_redirect').default(false).notNull(),
    /** Umami analytics: nginx adds the tracker to the site's pages while this is on. */
    analytics_enabled: boolean('analytics_enabled').default(false).notNull(),
    /** The project's website in Umami. Kept when analytics is turned off, so history stays. */
    umami_website_id: varchar('umami_website_id', { length: 64 }),
    created_at: timestamp('created_at').defaultNow().notNull(),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    // Composite index for fast webhook lookups by repo + branch
    githubRepoIdx: index('projects_github_repo_idx').on(table.github_repo_id, table.github_branch),
  }),
);

/**
 * Password gate for a project's public site. Kept out of `projects` so the hash
 * can never be returned by the project APIs, which serialize whole project rows.
 */
export const projectAccess = pgTable('project_access', {
  project_id: uuid('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  /** Argon2id hash of the visitor password. Null until one is set. */
  password_hash: text('password_hash'),
  /** How long a visitor stays signed in after entering the password. */
  session_hours: integer('session_hours').notNull().default(168),
  created_at: timestamp('created_at').defaultNow().notNull(),
  updated_at: timestamp('updated_at').defaultNow().notNull(),
});

export const uptimeMonitors = pgTable(
  'uptime_monitors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    project_id: uuid('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    enabled: boolean('enabled').notNull().default(false),
    endpoint_url: text('endpoint_url'),
    interval_seconds: integer('interval_seconds').notNull().default(300),
    timeout_seconds: integer('timeout_seconds').notNull().default(10),
    current_status: varchar('current_status', { length: 20 }).notNull().default('unknown'),
    consecutive_failures: integer('consecutive_failures').notNull().default(0),
    last_checked_at: timestamp('last_checked_at'),
    next_check_at: timestamp('next_check_at'),
    down_since: timestamp('down_since'),
    created_at: timestamp('created_at').defaultNow().notNull(),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    dueIdx: index('uptime_monitors_due_idx').on(table.enabled, table.next_check_at),
  }),
);

export const uptimeChecks = pgTable(
  'uptime_checks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    monitor_id: uuid('monitor_id')
      .references(() => uptimeMonitors.id, { onDelete: 'cascade' })
      .notNull(),
    checked_at: timestamp('checked_at').defaultNow().notNull(),
    success: boolean('success').notNull(),
    status_code: integer('status_code'),
    latency_ms: integer('latency_ms'),
    error: text('error'),
  },
  (table) => ({
    monitorCheckedIdx: index('uptime_checks_monitor_checked_idx').on(
      table.monitor_id,
      table.checked_at,
    ),
  }),
);

export const uptimeAlerts = pgTable('uptime_alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  monitor_id: uuid('monitor_id')
    .references(() => uptimeMonitors.id, { onDelete: 'cascade' })
    .notNull(),
  status: varchar('status', { length: 20 }).notNull(),
  occurred_at: timestamp('occurred_at').defaultNow().notNull(),
  delivered_at: timestamp('delivered_at'),
  attempts: integer('attempts').notNull().default(0),
  last_error: text('last_error'),
});

export const builds = pgTable(
  'builds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    project_id: uuid('project_id')
      .references(() => projects.id)
      .notNull(),
    status: varchar('status', { length: 50 }).notNull(), // 'pending' | 'building' | 'success' | 'failed' | 'cancelled'
    commit_sha: text('commit_sha'), // For duplicate build detection
    commit_message: text('commit_message'), // Git commit message
    logs: text('logs'),
    artifact_id: varchar('artifact_id', { length: 255 }),
    /** GitHub Deployment created for this build's commit (shown on the repo and its PRs). */
    github_deployment_id: text('github_deployment_id'),
    created_at: timestamp('created_at').defaultNow().notNull(),
    completed_at: timestamp('completed_at'),
  },
  (table) => {
    return {
      projectIdIdx: index('builds_project_id_idx').on(table.project_id),
    };
  },
);

export const deployments = pgTable(
  'deployments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    project_id: uuid('project_id')
      .references(() => projects.id)
      .notNull(),
    build_id: uuid('build_id')
      .references(() => builds.id)
      .notNull(),
    status: varchar('status', { length: 50 }).notNull(), // DeploymentStatus
    status_message: text('status_message'), // Human-readable detail (e.g. "Creating DNS A record...")
    failed_at_step: varchar('failed_at_step', { length: 50 }), // Which step failed, for retry logic
    activated_at: timestamp('activated_at').defaultNow().notNull(),
  },
  (table) => {
    return {
      buildIdIdx: index('deployments_build_id_idx').on(table.build_id),
      projectIdIdx: index('deployments_project_id_idx').on(table.project_id),
      statusIdx: index('deployments_status_idx').on(table.status),
    };
  },
);

export const environmentVariables = pgTable(
  'environment_variables',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    project_id: uuid('project_id')
      .references(() => projects.id)
      .notNull(),
    key: varchar('key', { length: 255 }).notNull(),
    value: text('value').notNull(), // Encrypted
    created_at: timestamp('created_at').defaultNow().notNull(),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => {
    return {
      projectIdIdx: index('env_vars_project_id_idx').on(table.project_id),
      projectKeyUnique: uniqueIndex('env_vars_project_key_unique').on(table.project_id, table.key),
    };
  },
);

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull(),
  image: text('image'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id),
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at'),
  updatedAt: timestamp('updated_at'),
});

/**
 * Platform settings edited from the dashboard (GitHub App, Cloudflare, email alerts...).
 * Secret values are encrypted with the platform encryption key. A row here overrides the
 * matching variable from `.env`; deleting the row falls back to `.env` again.
 */
export const platformSettings = pgTable('platform_settings', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: text('value').notNull(),
  encrypted: boolean('encrypted').notNull().default(false),
  updated_at: timestamp('updated_at').defaultNow().notNull(),
});

export const githubInstallations = pgTable('github_installations', {
  id: uuid('id').defaultRandom().primaryKey(),
  github_installation_id: text('github_installation_id').notNull().unique(),
  account_login: text('account_login').notNull(),
  account_id: text('account_id').notNull(),
  account_type: text('account_type').notNull(), // 'User' or 'Organization'
  created_at: timestamp('created_at').defaultNow().notNull(),
});

// Structured build logs table for scalable log storage
export const buildLogs = pgTable(
  'build_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    build_id: uuid('build_id')
      .references(() => builds.id, { onDelete: 'cascade' })
      .notNull(),
    level: varchar('level', { length: 20 }).notNull(), // 'info' | 'warning' | 'error' | 'success' | 'deploy'
    message: text('message').notNull(),
    /** When the line was written (by the engine for build output), shown next to it. */
    timestamp: timestamp('timestamp').defaultNow().notNull(),
    /** Order the lines were saved in: the order to show them, and the cursor to resume from. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => {
    return {
      buildIdIdx: index('build_logs_build_id_idx').on(table.build_id),
      timestampIdx: index('build_logs_timestamp_idx').on(table.build_id, table.timestamp),
      seqIdx: index('build_logs_seq_idx').on(table.build_id, table.seq),
    };
  },
);

// Log level type for type safety
export type LogLevel = 'info' | 'warning' | 'error' | 'success' | 'deploy';

// Domain provisions table — tracks DNS/SSL lifecycle per project
export const domainProvisions = pgTable(
  'domain_provisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    project_id: uuid('project_id')
      .references(() => projects.id)
      .notNull(),
    subdomain: varchar('subdomain', { length: 255 }).notNull(),
    full_domain: varchar('full_domain', { length: 255 }).notNull().unique(),
    dns_record_id: text('dns_record_id'), // Cloudflare DNS record ID
    /** Cloudflare zone of the record (null: the zone configured in Settings). */
    dns_zone_id: text('dns_zone_id'),
    /**
     * False when the record existed before ShipYard (e.g. a domain moved onto it):
     * such records are reused as they are and never changed or deleted.
     */
    dns_record_owned: boolean('dns_record_owned').default(true).notNull(),
    /** JSON [{ name, id, owned }] for redirect names (www.<domain>). */
    alias_records: text('alias_records'),
    /** True when an existing certificate was reused: it is never revoked by ShipYard. */
    ssl_reused: boolean('ssl_reused').default(false).notNull(),
    dns_status: varchar('dns_status', { length: 20 }).notNull().default('pending'), // DomainDnsStatus
    ssl_status: varchar('ssl_status', { length: 20 }).notNull().default('pending'), // DomainSslStatus
    ssl_cert_path: text('ssl_cert_path'),
    ssl_expiry: timestamp('ssl_expiry'),
    server_ip: text('server_ip').notNull(),
    error_message: text('error_message'), // Last error for retry UX
    created_at: timestamp('created_at').defaultNow().notNull(),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => {
    return {
      projectIdIdx: index('domain_provisions_project_id_idx').on(table.project_id),
      domainIdx: index('domain_provisions_domain_idx').on(table.full_domain),
    };
  },
);

// Domain provision status types
export type DomainDnsStatus = 'pending' | 'creating' | 'created' | 'proxied' | 'failed' | 'deleted';
export type DomainSslStatus = 'pending' | 'issuing' | 'issued' | 'failed';

// Infrastructure services table for standalone Redis/PostgreSQL instances
export const infrastructureServices = pgTable(
  'infrastructure_services',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 100 }).notNull(),
    service_type: varchar('service_type', { length: 20 }).notNull(), // 'redis' | 'postgres'
    container_id: text('container_id'),
    container_name: text('container_name').notNull().unique(),
    host: text('host').notNull(), // Server public IP or hostname
    port: integer('port').notNull().unique(), // External port (20000-25000 range)
    credentials: text('credentials').notNull(), // Encrypted JSON: { password, username?, database? }
    status: varchar('status', { length: 20 }).notNull().default('stopped'), // 'running' | 'stopped' | 'error' | 'starting'
    version: varchar('version', { length: 20 }), // e.g., '7' for Redis, '16' for Postgres
    bind_localhost: boolean('bind_localhost').default(false).notNull(), // Security: bind to localhost only
    created_by: text('created_by').references(() => user.id),
    created_at: timestamp('created_at').defaultNow().notNull(),
    updated_at: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => {
    return {
      serviceTypeIdx: index('infra_service_type_idx').on(table.service_type),
      statusIdx: index('infra_status_idx').on(table.status),
    };
  },
);

// Service types
export type ServiceType = 'redis' | 'postgres';
export type ServiceStatus = 'running' | 'stopped' | 'error' | 'starting';

// Deployment status — granular pipeline stages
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

/** A browser or installed app that receives push notifications (one row per device). */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    user_id: text('user_id')
      .references(() => user.id, { onDelete: 'cascade' })
      .notNull(),
    /** The push service URL; unique per browser installation. */
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    /** Shown in the device list, e.g. "Chrome on Android". */
    device_label: varchar('device_label', { length: 120 }),
    created_at: timestamp('created_at').defaultNow().notNull(),
    last_success_at: timestamp('last_success_at'),
    /** Consecutive delivery failures; the subscription is dropped after too many. */
    failure_count: integer('failure_count').notNull().default(0),
  },
  (table) => ({
    userIdx: index('push_subscriptions_user_idx').on(table.user_id),
  }),
);

/** Which events reach which channel, per user. Missing events use the defaults. */
export const notificationPreferences = pgTable('notification_preferences', {
  user_id: text('user_id')
    .references(() => user.id, { onDelete: 'cascade' })
    .primaryKey(),
  /** JSON: { [event]: { push: boolean, email: boolean } } */
  events: text('events').notNull().default('{}'),
  /** JSON array of project ids that never notify. */
  muted_projects: text('muted_projects').notNull().default('[]'),
  updated_at: timestamp('updated_at').defaultNow().notNull(),
});

// A null allowlist includes future projects. A deleted project never widens a grant.
export const agentTokens = pgTable(
  'agent_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    owner: text('owner')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    digest: text('digest').notNull().unique(),
    scopes: text('scopes').array().notNull(),
    projectIds: uuid('project_ids').array(),
    review: boolean('review').notNull(),
    created: timestamp('created').defaultNow().notNull(),
    expires: timestamp('expires').notNull(),
    revoked: timestamp('revoked'),
  },
  (t) => [index('agent_owner_idx').on(t.owner)],
);

export const agentEvents = pgTable(
  'agent_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    token: uuid('token')
      .notNull()
      .references(() => agentTokens.id, { onDelete: 'cascade' }),
    tool: text('tool').notNull(),
    project: uuid('project'),
    status: text('status').notNull(),
    // Only non-secret arguments for operations requiring human review.
    reviewInput: text('review_input'),
    created: timestamp('created').defaultNow().notNull(),
  },
  (t) => [index('agent_events_token_idx').on(t.token, t.created)],
);
