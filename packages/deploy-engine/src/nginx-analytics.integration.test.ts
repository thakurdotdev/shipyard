import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { request } from 'https';
import { tmpdir } from 'os';
import { join } from 'path';
import { gzipSync } from 'zlib';
import { NginxService } from './services/nginx-service';
import {
  analyticsTag,
  injectAnalytics,
  parseSiteAnalytics,
  type SiteAnalytics,
} from './services/site-analytics';

const nginx = process.env.NGINX_BIN || Bun.which('nginx');
const openssl = Bun.which('openssl');

const ANALYTICS: SiteAnalytics = {
  src: 'https://umami.example.org/script.js',
  websiteId: '3f1c2a5e-9b7d-4c1e-8f2a-6d5b4c3a2b1c',
};
const TAG = analyticsTag(ANALYTICS);
const page = '<!doctype html><html><HEAD><title>t</title></HEAD><body>hi</body></html>';
/** Untracked pages still pass through sub_filter, which writes `</head>` in lowercase. */
const untracked = page.replace('</HEAD>', '</head>');

describe('parseSiteAnalytics', () => {
  test('accepts an https script and a UUID', () => {
    expect(parseSiteAnalytics(ANALYTICS)).toEqual(ANALYTICS);
    expect(parseSiteAnalytics(null)).toBeNull();
  });

  test('rejects anything that could break out of the nginx string or the HTML attribute', () => {
    for (const src of [
      'http://umami.example.org/script.js',
      "https://umami.example.org/x.js' ; evil",
      'https://umami.example.org/$host.js',
      'https://umami.example.org/a"b.js',
      'https://umami.example.org',
      'javascript:alert(1)',
    ]) {
      expect(() => parseSiteAnalytics({ src, websiteId: ANALYTICS.websiteId })).toThrow();
    }
    expect(() => parseSiteAnalytics({ src: ANALYTICS.src, websiteId: 'not-a-uuid' })).toThrow();
    expect(() => parseSiteAnalytics('on')).toThrow();
  });
});

describe('injectAnalytics', () => {
  test('adds the tag before the first </head>, whatever its case', () => {
    expect(injectAnalytics(page, ANALYTICS)).toBe(page.replace('</HEAD>', `${TAG}</head>`));
    expect(injectAnalytics('<p>no head</p>', ANALYTICS)).toBe('<p>no head</p>');
    expect(injectAnalytics(page, null)).toBe(page);
  });
});

describe('analytics configuration', () => {
  const SUB = 'analytics-fixture';
  let sitesDir: string;
  const saved = process.env.NGINX_SITES_DIR;
  beforeAll(async () => {
    sitesDir = await mkdtemp(join(tmpdir(), 'shipyard-analytics-sites-'));
    process.env.NGINX_SITES_DIR = sitesDir;
  });
  afterAll(async () => {
    if (saved === undefined) delete process.env.NGINX_SITES_DIR;
    else process.env.NGINX_SITES_DIR = saved;
    await rm(sitesDir, { recursive: true, force: true });
  });

  test('leaves sites without analytics untouched', () => {
    for (const config of [
      NginxService.generateStaticDomainConfig(SUB, '/var/www/dist', false),
      NginxService.generateConfig(SUB, 5100, false),
      NginxService.generateHttpOnlyConfig(SUB, 5100, false),
    ]) {
      expect(config).not.toContain('sub_filter');
      expect(config).not.toContain('shipyard_analytics');
      expect(config).not.toContain('Accept-Encoding');
    }
  });

  test('is kept across regenerations that do not mention it, and removed by null', async () => {
    const config = NginxService.generateConfig(SUB, 5100, false, undefined, ANALYTICS);
    expect(config).toContain(`# shipyard-analytics: ${JSON.stringify(ANALYTICS)}`);
    await writeFile(join(sitesDir, `${SUB}.conf`), config);
    expect(NginxService.getAnalytics(SUB)).toEqual(ANALYTICS);
    // A redeploy or a gate toggle that says nothing about analytics keeps the tracker.
    expect(NginxService.generateConfig(SUB, 5100, true)).toContain(TAG);
    expect(NginxService.generateHttpOnlyConfig(SUB, 5100)).toContain('shipyard-analytics');
    expect(NginxService.generateConfig(SUB, 5100, false, undefined, null)).not.toContain(
      'sub_filter',
    );
    await rm(join(sitesDir, `${SUB}.conf`));
  });

  test('ignores a tampered marker', async () => {
    await writeFile(
      join(sitesDir, `${SUB}.conf`),
      `# shipyard-analytics: {"src":"https://x.example/a.js' evil","websiteId":"${ANALYTICS.websiteId}"}\n`,
    );
    expect(NginxService.getAnalytics(SUB)).toBeNull();
    await rm(join(sitesDir, `${SUB}.conf`));
  });
});

/** Requests the test origin with whatever headers the browser would send. */
function fetchOrigin(
  port: number,
  ca: Buffer,
  domain: string,
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        ca,
        servername: domain,
        agent: false,
        path,
        headers: { Host: domain, ...headers },
        signal: AbortSignal.timeout(2000),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Runs one generated site config in a throwaway nginx with a self-signed certificate. */
async function startNginx(sub: string, makeConfig: () => string) {
  const domain = NginxService.domainForSubdomain(sub);
  const directory = await mkdtemp(join(tmpdir(), 'shipyard-analytics-nginx-'));
  const cert = join(directory, 'cert.pem');
  const key = join(directory, 'key.pem');
  const certificate = Bun.spawn(
    [
      openssl!,
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      `/CN=${domain}`,
      '-addext',
      `subjectAltName=DNS:${domain}`,
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdout: 'ignore', stderr: 'pipe' },
  );
  expect(await certificate.exited).toBe(0);
  const ca = await readFile(cert);

  const probeHttp = Bun.serve({ port: 0, fetch: () => new Response('') });
  const probeTls = Bun.serve({ port: 0, fetch: () => new Response('') });
  const httpPort = probeHttp.port!;
  const tlsPort = probeTls.port!;
  probeHttp.stop(true);
  probeTls.stop(true);

  const config = makeConfig()
    .replace('listen 80;', `listen 127.0.0.1:${httpPort};`)
    .replace('listen 443 ssl;', `listen 127.0.0.1:${tlsPort} ssl;`)
    .replace(/ssl_certificate [^;]+;/, `ssl_certificate "${cert}";`)
    .replace(/ssl_certificate_key [^;]+;/, `ssl_certificate_key "${key}";`);
  const configPath = join(directory, 'nginx.conf');
  await writeFile(
    configPath,
    `
daemon off;
pid "${join(directory, 'nginx.pid')}";
error_log "${join(directory, 'error.log')}" info;
events {}
http {
    access_log off;
    include ${join(directory, 'mime.types')};
    client_body_temp_path "${join(directory, 'body')}";
    proxy_temp_path "${join(directory, 'proxy')}";
    fastcgi_temp_path "${join(directory, 'fastcgi')}";
    uwsgi_temp_path "${join(directory, 'uwsgi')}";
    scgi_temp_path "${join(directory, 'scgi')}";
${config}
}
`,
  );
  await writeFile(
    join(directory, 'mime.types'),
    'types { text/html html; application/javascript js; }',
  );
  const child = Bun.spawn([nginx!, '-p', directory, '-c', configPath], {
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const get = (path = '/', headers: Record<string, string> = {}) =>
    fetchOrigin(tlsPort, ca, domain, path, headers);
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await get();
      return {
        get,
        async stop() {
          child.kill();
          await child.exited;
          await rm(directory, { recursive: true, force: true });
        },
      };
    } catch {
      // Wait for the listener.
    }
    if (child.exitCode !== null) break;
    await Bun.sleep(20);
  }
  throw new Error(
    `Nginx did not start: ${await new Response(child.stderr as ReadableStream).text()}`,
  );
}

describe.skipIf(!nginx || !openssl)('analytics on a static site', () => {
  let site: Awaited<ReturnType<typeof startNginx>>;
  let root: string;
  let guards: string;
  const savedGuard = process.env.NGINX_SITE_GUARD;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'shipyard-analytics-root-'));
    await mkdir(join(root, 'assets'));
    await writeFile(join(root, 'index.html'), page);
    await writeFile(join(root, 'assets', 'app.js'), 'document.write("</head>")');
    guards = await mkdtemp(join(tmpdir(), 'shipyard-analytics-guards-'));
    process.env.NGINX_SITE_GUARD = join(guards, '*.conf');
    site = await startNginx('analytics-static', () =>
      NginxService.generateStaticDomainConfig(
        'analytics-static',
        root,
        false,
        'spa',
        [],
        ANALYTICS,
      ),
    );
  });
  afterAll(async () => {
    await site?.stop();
    if (savedGuard === undefined) delete process.env.NGINX_SITE_GUARD;
    else process.env.NGINX_SITE_GUARD = savedGuard;
    await rm(root, { recursive: true, force: true });
    await rm(guards, { recursive: true, force: true });
  });

  test('serves pages with the tracker, exactly as the readiness check expects', async () => {
    for (const path of ['/', '/index.html', '/some/client/route']) {
      const res = await site.get(path);
      expect(res.status).toBe(200);
      expect(res.body.toString()).toBe(injectAnalytics(page, ANALYTICS));
    }
  });

  test('leaves scripts and the dashboard preview alone', async () => {
    expect((await site.get('/assets/app.js')).body.toString()).toBe('document.write("</head>")');
    expect((await site.get('/__shipyard_preview/')).body.toString()).toBe(untracked);
    expect((await site.get('/__shipyard_preview/deep/route')).body.toString()).toBe(untracked);
  });
});

describe.skipIf(!nginx || !openssl)('analytics on a proxied app', () => {
  const seen: Record<string, string>[] = [];
  // Compresses whenever asked, like Next.js does.
  const app = Bun.serve({
    port: 0,
    fetch(req) {
      seen.push(Object.fromEntries(req.headers));
      const path = new URL(req.url).pathname;
      if (path === '/api') return Response.json({ html: '</head>' });
      const gzip = (req.headers.get('accept-encoding') ?? '').includes('gzip');
      return new Response(gzip ? gzipSync(page) : page, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
        },
      });
    },
  });
  let site: Awaited<ReturnType<typeof startNginx>>;
  let guards: string;
  const savedGuard = process.env.NGINX_SITE_GUARD;

  beforeAll(async () => {
    guards = await mkdtemp(join(tmpdir(), 'shipyard-analytics-guards-'));
    process.env.NGINX_SITE_GUARD = join(guards, '*.conf');
    site = await startNginx('analytics-proxy', () =>
      NginxService.generateConfig('analytics-proxy', app.port!, false, [], ANALYTICS),
    );
  });
  afterAll(async () => {
    await site?.stop();
    app.stop(true);
    if (savedGuard === undefined) delete process.env.NGINX_SITE_GUARD;
    else process.env.NGINX_SITE_GUARD = savedGuard;
    await rm(guards, { recursive: true, force: true });
  });

  test('injects into HTML even when the browser accepts gzip', async () => {
    seen.length = 0;
    const res = await site.get('/', { 'Accept-Encoding': 'gzip' });
    expect(res.status).toBe(200);
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.body.toString()).toBe(injectAnalytics(page, ANALYTICS));
    expect(seen[0]?.['accept-encoding']).toBeUndefined();
  });

  test('leaves JSON responses and the dashboard preview alone', async () => {
    expect(JSON.parse((await site.get('/api')).body.toString())).toEqual({ html: '</head>' });
    expect((await site.get('/__shipyard_preview/')).body.toString()).toBe(untracked);
  });
});
