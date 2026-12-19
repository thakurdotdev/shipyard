import { afterAll, beforeEach, describe, expect, it } from 'bun:test';

process.env.DATABASE_URL ||= 'postgres://localhost:5432/unused';

const { normalizeSetting, SettingsService } = await import('./settings-service');
const { UmamiService } = await import('./umami-service');

const WEBSITE = '3f1c2a5e-9b7d-4c1e-8f2a-6d5b4c3a2b1c';

/** A stand-in Umami speaking the v2 or v3 API, with tokens that can be expired on demand. */
const state = {
  version: 3 as 2 | 3,
  logins: 0,
  validToken: '',
  websites: new Set<string>([WEBSITE]),
  created: [] as { name: string; domain: string }[],
  /** How GET /api/websites answers: paged (v2.x, v3) or a plain array (early v2). */
  listing: 'paged' as 'paged' | 'array',
  extraWebsites: 0,
};
const umami = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/api/auth/login') {
      const body = (await req.json()) as { username: string; password: string };
      if (body.username !== 'admin' || body.password !== 'secret') {
        return Response.json({ error: 'Incorrect username and/or password.' }, { status: 401 });
      }
      state.logins++;
      state.validToken = `token-${state.logins}`;
      return Response.json({ token: state.validToken, user: { id: 'u1' } });
    }
    if (req.headers.get('authorization') !== `Bearer ${state.validToken}`) {
      return new Response('Unauthorized', { status: 401 });
    }
    if (url.pathname === '/api/websites' && req.method === 'GET') {
      const all = [
        { id: WEBSITE, name: 'Blog', domain: 'blog.example.com' },
        ...Array.from({ length: state.extraWebsites }, (_, i) => ({
          id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
          name: `Site ${String(i).padStart(3, '0')}`,
          domain: `site${i}.example.com`,
        })),
      ];
      if (state.listing === 'array') return Response.json(all);
      const page = Number(url.searchParams.get('page'));
      const pageSize = Number(url.searchParams.get('pageSize'));
      return Response.json({
        data: all.slice((page - 1) * pageSize, page * pageSize),
        count: all.length,
        page,
        pageSize,
      });
    }
    if (url.pathname === '/api/websites' && req.method === 'POST') {
      const body = (await req.json()) as { name: string; domain: string };
      state.created.push(body);
      const id = crypto.randomUUID();
      state.websites.add(id);
      return Response.json({ id, ...body });
    }
    const match = url.pathname.match(/^\/api\/websites\/([^/]+)(\/\w+)?$/);
    if (!match) return new Response('not found', { status: 404 });
    // Umami answers 401, not 404, for a website the account can't see.
    if (!state.websites.has(match[1])) return new Response('Unauthorized', { status: 401 });
    if (!match[2]) return Response.json({ id: match[1], name: 'Blog', domain: 'blog.example.com' });
    if (match[2] === '/stats') {
      return Response.json(
        state.version === 2
          ? {
              pageviews: { value: 120, prev: 100 },
              visitors: { value: 40, prev: 30 },
              visits: { value: 50, prev: 45 },
              bounces: { value: 20, prev: 10 },
              totaltime: { value: 3000, prev: 2000 },
            }
          : {
              pageviews: 120,
              visitors: 40,
              visits: 50,
              bounces: 20,
              totaltime: 3000,
              comparison: { pageviews: 100 },
            },
      );
    }
    if (match[2] === '/active') {
      return Response.json({ visitors: 3 });
    }
    if (match[2] === '/pageviews') {
      return Response.json({
        pageviews: [{ x: '2026-12-19T10:00:00Z', y: 12 }],
        sessions: [{ x: '2026-12-19T10:00:00Z', y: 4 }],
      });
    }
    if (match[2] === '/metrics') {
      const type = url.searchParams.get('type');
      if (type === 'referrer') return Response.json([{ x: 'github.com', y: 7 }]);
      if (type === 'country') return Response.json([{ x: 'US', y: 9 }]);
      if (type === 'device') return Response.json([{ x: 'mobile', y: 5 }]);
      if (type === 'browser') return Response.json([{ x: 'chrome', y: 8 }]);
      if (type === 'os') return Response.json([{ x: 'Linux', y: 6 }]);
      // v2 knows `url`, v3 renamed it to `path`.
      if ((state.version === 2 ? 'url' : 'path') !== type) {
        return Response.json({ error: 'Invalid type' }, { status: 400 });
      }
      return Response.json([
        { x: '/', y: 80 },
        { x: '/pricing', y: 40 },
      ]);
    }
    return new Response('not found', { status: 404 });
  },
});

afterAll(() => {
  umami.stop(true);
  SettingsService._setForTests({});
});

beforeEach(() => {
  state.version = 3;
  state.logins = 0;
  state.validToken = '';
  state.created = [];
  state.listing = 'paged';
  state.extraWebsites = 0;
  UmamiService.resetSession();
  SettingsService._setForTests({
    umami_url: `http://127.0.0.1:${umami.port}`,
    umami_username: 'admin',
    umami_password: 'secret',
  });
});

describe('Umami settings', () => {
  it('requires an https address and trims trailing slashes', () => {
    expect(normalizeSetting('umami_url', 'https://umami.example.com/')).toBe(
      'https://umami.example.com',
    );
    expect(normalizeSetting('umami_url', 'https://example.com/umami')).toBe(
      'https://example.com/umami',
    );
    expect(() => normalizeSetting('umami_url', 'http://umami.example.com')).toThrow();
    expect(() => normalizeSetting('umami_url', "https://umami.example.com/'x")).toThrow();
    expect(() => normalizeSetting('umami_url', 'https://umami.example.com/$host')).toThrow();
  });

  it('accepts custom tracker script names', () => {
    expect(normalizeSetting('umami_script_name', '/stats.js')).toBe('stats.js');
    expect(normalizeSetting('umami_script_name', 'a/b-c_d')).toBe('a/b-c_d');
    expect(() => normalizeSetting('umami_script_name', 'x.js?y=1')).toThrow();
  });

  it('builds the tracker URL from the address and the script name', () => {
    SettingsService._setForTests({
      umami_url: 'https://umami.example.com',
      umami_username: 'admin',
      umami_password: 'secret',
    });
    expect(UmamiService.scriptSrc()).toBe('https://umami.example.com/script.js');
    SettingsService._setForTests({
      umami_url: 'https://umami.example.com',
      umami_username: 'admin',
      umami_password: 'secret',
      umami_script_name: 'stats.js',
    });
    expect(UmamiService.scriptSrc()).toBe('https://umami.example.com/stats.js');
    SettingsService._setForTests({ umami_url: 'https://umami.example.com' });
    expect(UmamiService.scriptSrc()).toBeNull();
  });
});

describe('UmamiService', () => {
  it('signs in once and reuses the session', async () => {
    expect(await UmamiService.websiteExists(WEBSITE)).toBe(true);
    expect(await UmamiService.websiteExists(WEBSITE)).toBe(true);
    expect(state.logins).toBe(1);
  });

  it('signs in again when the session expires', async () => {
    await UmamiService.websiteExists(WEBSITE);
    state.validToken = 'rotated';
    expect(await UmamiService.websiteExists(WEBSITE)).toBe(true);
    expect(state.logins).toBe(2);
  });

  it('reports wrong credentials clearly', async () => {
    SettingsService._setForTests({
      umami_url: `http://127.0.0.1:${umami.port}`,
      umami_username: 'admin',
      umami_password: 'wrong',
    });
    await expect(UmamiService.createWebsite('x', 'x.example.com')).rejects.toThrow(
      'rejected the username or password',
    );
  });

  it('creates websites and spots deleted ones', async () => {
    const id = await UmamiService.createWebsite('Shop', 'shop.example.com');
    expect(state.created).toEqual([{ name: 'Shop', domain: 'shop.example.com' }]);
    expect(await UmamiService.websiteExists(id)).toBe(true);
    expect(await UmamiService.websiteExists(crypto.randomUUID())).toBe(false);
  });

  it('lists every website across pages', async () => {
    state.extraWebsites = 150;
    const websites = await UmamiService.listWebsites();
    expect(websites).toHaveLength(151);
    expect(websites[0]).toEqual({ id: WEBSITE, name: 'Blog', domain: 'blog.example.com' });
  });

  it('lists websites from Umami versions that answer with a plain array', async () => {
    state.listing = 'array';
    state.extraWebsites = 2;
    expect((await UmamiService.listWebsites()).map((w) => w.name)).toEqual([
      'Blog',
      'Site 000',
      'Site 001',
    ]);
  });

  it('reads a website, or null when it is gone', async () => {
    expect(await UmamiService.getWebsite(WEBSITE)).toEqual({
      id: WEBSITE,
      name: 'Blog',
      domain: 'blog.example.com',
    });
    expect(await UmamiService.getWebsite(crypto.randomUUID())).toBeNull();
  });

  for (const version of [2, 3] as const) {
    it(`reads stats and top pages from Umami v${version}`, async () => {
      state.version = version;
      expect(await UmamiService.stats(WEBSITE, 0, 1)).toEqual({
        pageviews: 120,
        visitors: 40,
        visits: 50,
        bounces: 20,
        totaltime: 3000,
      });
      expect(await UmamiService.topPages(WEBSITE, 0, 1)).toEqual([
        { path: '/', views: 80 },
        { path: '/pricing', views: 40 },
      ]);
    });
  }

  it('explains an unreachable server', async () => {
    SettingsService._setForTests({
      umami_url: 'http://127.0.0.1:1',
      umami_username: 'admin',
      umami_password: 'secret',
    });
    await expect(UmamiService.websiteExists(WEBSITE)).rejects.toThrow('Could not reach Umami');
  });
});

describe('All-site analytics', () => {
  it('keeps available statistics when another listed website is inaccessible', async () => {
    const { AnalyticsService } = await import('./analytics-service');
    state.extraWebsites = 1;
    const { sites } = await AnalyticsService.summary('24h');
    expect(sites).toHaveLength(2);
    expect(sites[0].stats?.visitors).toBe(40);
    expect(sites[0].stats?.previous.pageviews).toBe(120);
    expect(sites[1].stats).toBeNull();
  });

  it('loads active visitors, time series, and breakdown details for a site', async () => {
    const { AnalyticsService } = await import('./analytics-service');
    const details = await AnalyticsService.siteDetails(WEBSITE, '24h');
    expect(details.active).toBe(3);
    expect(details.unit).toBe('hour');
    expect(details.series.pageviews).toEqual([{ x: '2026-12-19T10:00:00Z', y: 12 }]);
    expect(details.referrers).toEqual([{ name: 'github.com', count: 7 }]);
    expect(details.countries).toEqual([{ name: 'US', count: 9 }]);
    expect(details.devices).toEqual([{ name: 'mobile', count: 5 }]);
    expect(details.browsers).toEqual([{ name: 'chrome', count: 8 }]);
    expect(details.os).toEqual([{ name: 'Linux', count: 6 }]);
  });

  it('does not query Umami before setup', async () => {
    const { AnalyticsService } = await import('./analytics-service');
    SettingsService._setForTests({});
    expect(await AnalyticsService.summary('7d')).toEqual({ configured: false, sites: [] });
    expect(state.logins).toBe(0);
  });
});
