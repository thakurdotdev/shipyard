import { SettingsService } from './settings-service';

/**
 * Client for a self-hosted Umami (v2 or v3) on its own server. ShipYard signs in with the
 * account from Settings → Analytics (Umami) and creates one Umami website per project.
 */

export class UmamiError extends Error {}

export interface UmamiConfig {
  url: string;
  username: string;
  password: string;
  scriptName: string;
}

export interface UmamiStats {
  pageviews: number;
  visitors: number;
  visits: number;
  bounces: number;
  /** Seconds spent on the site, summed over visits. */
  totaltime: number;
}

export interface UmamiWebsite {
  id: string;
  name: string;
  domain: string | null;
}

/** Websites listed per request, and the most ShipYard will page through. */
const PAGE_SIZE = 100;
const MAX_WEBSITES = 1000;

function toWebsite(raw: unknown): UmamiWebsite | null {
  const row = raw as { id?: unknown; name?: unknown; domain?: unknown } | null;
  if (typeof row?.id !== 'string') return null;
  return {
    id: row.id,
    name: typeof row.name === 'string' ? row.name : row.id,
    domain: typeof row.domain === 'string' && row.domain ? row.domain : null,
  };
}

export interface UmamiTopPage {
  path: string;
  views: number;
}

const REQUEST_TIMEOUT_MS = 10_000;

let token: { value: string; key: string } | null = null;

/** Cache key: a new URL or account must sign in again. */
const accountKey = (c: UmamiConfig) => `${c.url}\n${c.username}\n${c.password}`;

export function umamiConfig(): UmamiConfig | null {
  const url = SettingsService.get('umami_url');
  const username = SettingsService.get('umami_username');
  const password = SettingsService.get('umami_password');
  if (!url || !username || !password) return null;
  return {
    url,
    username,
    password,
    scriptName: SettingsService.get('umami_script_name') || 'script.js',
  };
}

/** v2 reports `{ value, prev }` per metric, v3 plain numbers. */
function metric(raw: unknown): number {
  const value = typeof raw === 'object' && raw !== null ? (raw as { value?: unknown }).value : raw;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function describeFailure(response: Response): Promise<string> {
  const text = (await response.text().catch(() => '')).slice(0, 200).trim();
  let message = text;
  try {
    const body = JSON.parse(text);
    message = body?.error?.message ?? body?.error ?? body?.message ?? text;
  } catch {
    // Plain text answer.
  }
  return `Umami answered ${response.status}${message ? `: ${message}` : ''}`;
}

async function call(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new UmamiError(`Could not reach Umami at ${new URL(url).origin}: ${reason}`);
  }
}

export const UmamiService = {
  isConfigured(): boolean {
    return umamiConfig() !== null;
  },

  /** The tracker URL sites load, or null while Umami is not set up. */
  scriptSrc(): string | null {
    const config = umamiConfig();
    return config ? `${config.url}/${config.scriptName}` : null;
  },

  /** Where the project's numbers can be seen in full. */
  websiteUrl(websiteId: string): string | null {
    const config = umamiConfig();
    return config ? `${config.url}/websites/${websiteId}` : null;
  },

  /** Sign in with explicit details (to check them before saving) or the saved ones. */
  async login(config: UmamiConfig | null = umamiConfig()): Promise<string> {
    if (!config)
      throw new UmamiError('Umami is not connected. Add it in Settings → Analytics (Umami).');
    const response = await call(`${config.url}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: config.username, password: config.password }),
    });
    if (response.status === 401 || response.status === 403) {
      throw new UmamiError('Umami rejected the username or password');
    }
    if (!response.ok) throw new UmamiError(await describeFailure(response));
    const body = (await response.json().catch(() => null)) as { token?: unknown } | null;
    if (typeof body?.token !== 'string') {
      throw new UmamiError('That address answered, but not like an Umami server');
    }
    return body.token;
  },

  /** Authenticated API call; signs in again once when the cached token has expired. */
  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const config = umamiConfig();
    if (!config)
      throw new UmamiError('Umami is not connected. Add it in Settings → Analytics (Umami).');
    const key = accountKey(config);
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = !token || token.key !== key;
      if (fresh) token = { value: await this.login(config), key };
      const response = await call(`${config.url}/api${path}`, {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
          Authorization: `Bearer ${token!.value}`,
        },
      });
      if (response.status !== 401 || fresh) return response;
      token = null;
    }
    throw new UmamiError('Umami keeps rejecting the session');
  },

  /** Drop the signed-in session, e.g. after the account settings change. */
  resetSession() {
    token = null;
  },

  async createWebsite(name: string, domain: string): Promise<string> {
    const response = await this.request('/websites', {
      method: 'POST',
      body: JSON.stringify({ name: name.slice(0, 100), domain: domain.slice(0, 500) }),
    });
    if (!response.ok) throw new UmamiError(await describeFailure(response));
    const body = (await response.json()) as { id?: unknown };
    if (typeof body?.id !== 'string') throw new UmamiError('Umami did not return a website ID');
    return body.id;
  },

  /** Every website this account can see, its own and its teams'. */
  async listWebsites(): Promise<UmamiWebsite[]> {
    const websites = new Map<string, UmamiWebsite>();
    for (let page = 1; websites.size < MAX_WEBSITES; page++) {
      const response = await this.request(
        `/websites?includeTeams=true&page=${page}&pageSize=${PAGE_SIZE}`,
      );
      if (!response.ok) throw new UmamiError(await describeFailure(response));
      const body = (await response.json()) as unknown;
      // Paged `{ data, count }` since v2.x; early v2 answered with a plain array.
      const rows = Array.isArray(body) ? body : ((body as { data?: unknown[] })?.data ?? []);
      for (const row of rows) {
        const website = toWebsite(row);
        if (website) websites.set(website.id, website);
      }
      const count = Array.isArray(body) ? rows.length : Number((body as { count?: unknown }).count);
      if (Array.isArray(body) || rows.length < PAGE_SIZE || websites.size >= count) break;
    }
    return [...websites.values()].sort((a, b) => a.name.localeCompare(b.name));
  },

  /** The website, or null when this account can't see it (deleted or someone else's). */
  async getWebsite(websiteId: string): Promise<UmamiWebsite | null> {
    const response = await this.request(`/websites/${encodeURIComponent(websiteId)}`);
    if ([401, 403, 404].includes(response.status)) return null;
    if (!response.ok) throw new UmamiError(await describeFailure(response));
    return toWebsite(await response.json());
  },

  /**
   * Whether the website still exists for this account. Umami answers 401/403 rather than
   * 404 for a website it can't show, so all three mean "gone".
   */
  async websiteExists(websiteId: string): Promise<boolean> {
    const response = await this.request(`/websites/${encodeURIComponent(websiteId)}`);
    if (response.ok) return true;
    if ([401, 403, 404].includes(response.status)) return false;
    throw new UmamiError(await describeFailure(response));
  },

  async stats(websiteId: string, startAt: number, endAt: number): Promise<UmamiStats> {
    const response = await this.request(
      `/websites/${encodeURIComponent(websiteId)}/stats?startAt=${startAt}&endAt=${endAt}`,
    );
    if (!response.ok) throw new UmamiError(await describeFailure(response));
    const body = (await response.json()) as Record<string, unknown>;
    return {
      pageviews: metric(body.pageviews),
      visitors: metric(body.visitors),
      visits: metric(body.visits),
      bounces: metric(body.bounces),
      totaltime: metric(body.totaltime),
    };
  },

  /** Most viewed pages. v3 calls the metric `path`, v2 `url`. */
  async topPages(
    websiteId: string,
    startAt: number,
    endAt: number,
    limit = 5,
  ): Promise<UmamiTopPage[]> {
    for (const type of ['path', 'url']) {
      const response = await this.request(
        `/websites/${encodeURIComponent(websiteId)}/metrics?type=${type}&startAt=${startAt}&endAt=${endAt}&limit=${limit}`,
      );
      if (!response.ok) {
        if (response.status === 400) continue;
        throw new UmamiError(await describeFailure(response));
      }
      const rows = (await response.json()) as { x?: unknown; y?: unknown }[];
      if (!Array.isArray(rows)) return [];
      return rows
        .filter((row) => typeof row?.x === 'string')
        .slice(0, limit)
        .map((row) => ({ path: row.x as string, views: metric(row.y) }));
    }
    return [];
  },
};
