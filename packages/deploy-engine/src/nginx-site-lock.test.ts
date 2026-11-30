import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { NginxService } from './services/nginx-service';

const SUB = 'lock-fixture';

describe('changes to one site', () => {
  let directory: string;
  let savedSitesDir: string | undefined;
  const savedControlApi = process.env.CONTROL_API_URL;
  let reload: ReturnType<typeof spyOn>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'shipyard-site-lock-'));
    savedSitesDir = process.env.NGINX_SITES_DIR;
    process.env.NGINX_SITES_DIR = directory;
    // The password gate proxies to the Control API; any plain origin will do here.
    process.env.CONTROL_API_URL = 'http://127.0.0.1:4010';
    reload = spyOn(NginxService, 'reload').mockResolvedValue(undefined);
  });

  afterEach(async () => {
    reload.mockRestore();
    if (savedSitesDir === undefined) delete process.env.NGINX_SITES_DIR;
    else process.env.NGINX_SITES_DIR = savedSitesDir;
    if (savedControlApi === undefined) delete process.env.CONTROL_API_URL;
    else process.env.CONTROL_API_URL = savedControlApi;
    await rm(directory, { recursive: true, force: true });
  });

  /** Starts a deploy of `root` whose readiness check waits until `finish` is called. */
  async function slowDeploy(root: string, outcome: 'ready' | 'broken') {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    let checking!: () => void;
    const started = new Promise<void>((resolve) => (checking = resolve));
    const done = NginxService.createStaticDomainConfig(SUB, root, async () => {
      checking();
      await gate;
      if (outcome === 'broken') throw new Error('new build not responding');
    });
    await started;
    return { finish, done };
  }

  const config = () => readFile(join(directory, `${SUB}.conf`), 'utf8');

  test('a toggle made while a deploy is going live applies to the new build', async () => {
    await NginxService.createStaticDomainConfig(SUB, '/srv/old-build', async () => {});
    const deploy = await slowDeploy('/srv/new-build', 'ready');

    const toggle = NginxService.setGate(SUB, null, true);
    await Bun.sleep(20);
    deploy.finish();
    await Promise.all([deploy.done, toggle]);

    expect(await config()).toContain('root "/srv/new-build";');
    expect(await config()).toContain('# shipyard-gate: on');
  });

  test('a toggle made while a deploy is going live survives the deploy rolling back', async () => {
    await NginxService.createStaticDomainConfig(SUB, '/srv/old-build', async () => {});
    const deploy = await slowDeploy('/srv/new-build', 'broken');

    // Without one change at a time, the toggle lands on the new config and the rollback
    // then restores the old one without it.
    const toggle = NginxService.setGate(SUB, null, true);
    await Bun.sleep(20);
    deploy.finish();
    await expect(deploy.done).rejects.toThrow('not responding');
    await toggle;

    expect(await config()).toContain('root "/srv/old-build";');
    expect(await config()).toContain('# shipyard-gate: on');
  });

  test('a failed change does not block the next one', async () => {
    await expect(
      NginxService.createStaticDomainConfig(SUB, '/srv/build', async () => {
        throw new Error('not ready');
      }),
    ).rejects.toThrow('not ready');
    await NginxService.createStaticDomainConfig(SUB, '/srv/build', async () => {});
    expect(NginxService.getStaticRoot(SUB)).toBe('/srv/build');
  });
});
