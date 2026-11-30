import { API_URL } from '@/lib/api-url';
import { request } from '@/lib/http';

/** How the Control API addresses a process: `apps:3` for the apps daemon, `3` otherwise. */
export function processTarget(p: Pick<PM0Process, 'pm_id' | 'target'>): string {
  return p.target ?? String(p.pm_id);
}

// Sanitized process object returned by our proxy (no env vars)
export interface PM0Process {
  pid: number;
  name: string;
  pm_id: number;
  /** Which pm0 daemon runs it: the platform's own, or the unprivileged apps daemon. */
  daemon?: 'platform' | 'apps';
  /** Identifier to act on this process (pm_id alone repeats across daemons). */
  target?: string;
  project_id?: string;
  monit: { memory: number; cpu: number };
  status: string;
  exec_mode: string;
  interpreter: string;
  script: string;
  cwd: string;
  instances: number;
  autorestart: boolean;
  restart_time: number;
  unstable_restarts: number;
  created_at: number | null;
  pm_uptime: number;
  exit_code: number | null;
  max_restarts: number;
  watch: boolean;
  args: string[];
}

export interface PM0Health {
  ok: boolean;
  version: string;
  commit: string;
  pid: number;
  kill_mode: string;
  kernel_release: string;
  cgroup_warning: string;
}

export interface PM0SystemStats {
  cpu_cores: number;
  load_1: number;
  load_5: number;
  load_15: number;
  has_load: boolean;
  memory_total_bytes: number;
  memory_used_bytes: number;
  memory_used_pct: number;
  has_memory: boolean;
}

export interface PM0ProcessListResponse {
  processes: PM0Process[];
  system: PM0SystemStats | null;
}

export interface PM0ClearLogsResult {
  ok: boolean;
  affected_pm_ids: number[];
  cleared_files: number;
}

export interface PM0ActionResult {
  ok: boolean;
  affected_pm_ids: number[];
}

export interface PM0SaveResult {
  ok: boolean;
  dump_path: string;
  saved_count: number;
}

const target = encodeURIComponent;

export const pm0Api = {
  getHealth: () => request<PM0Health>('/pm0/health', 'Failed to fetch PM0 health'),

  getProcesses: () => request<PM0Process[]>('/pm0/processes', 'Failed to fetch processes'),

  async getProcessesWithSystem(): Promise<PM0ProcessListResponse> {
    const data = await request<PM0Process[] | Partial<PM0ProcessListResponse>>(
      '/pm0/processes?system=true',
      'Failed to fetch processes',
    );
    // Older Control APIs answered with the bare list.
    if (Array.isArray(data)) return { processes: data, system: null };
    return { processes: data.processes ?? [], system: data.system ?? null };
  },

  getProcess: (name: string) =>
    request<PM0Process>(`/pm0/processes/${target(name)}`, 'Failed to fetch process'),

  stopProcess: (name: string) =>
    request<PM0ActionResult>(`/pm0/processes/${target(name)}/stop`, 'Failed to stop process', {
      method: 'POST',
    }),

  restartProcess: (name: string) =>
    request<PM0ActionResult>(
      `/pm0/processes/${target(name)}/restart`,
      'Failed to restart process',
      { method: 'POST' },
    ),

  reloadProcess: (name: string) =>
    request<PM0ActionResult>(`/pm0/processes/${target(name)}/reload`, 'Failed to reload process', {
      method: 'POST',
    }),

  deleteProcess: (name: string) =>
    request<PM0ActionResult>(`/pm0/processes/${target(name)}`, 'Failed to delete process', {
      method: 'DELETE',
    }),

  saveDump: () =>
    request<PM0SaveResult>('/pm0/daemon/save', 'Failed to save dump', { method: 'POST' }),

  clearLogs: (name: string) =>
    request<PM0ClearLogsResult>(
      `/pm0/processes/${target(name)}/logs/clear`,
      'Failed to clear logs',
      { method: 'POST' },
    ),

  /** Returns the SSE EventSource URL for process logs */
  getLogsUrl(name: string, options?: { lines?: number; follow?: boolean; stderr?: boolean }) {
    const qs = new URLSearchParams();
    if (options?.lines !== undefined) qs.set('lines', String(options.lines));
    if (options?.follow !== undefined) qs.set('follow', String(options.follow));
    if (options?.stderr !== undefined) qs.set('stderr', String(options.stderr));
    return `${API_URL}/pm0/processes/${target(name)}/logs?${qs.toString()}`;
  },
};
