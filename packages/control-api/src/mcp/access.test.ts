import { describe, expect, it } from 'bun:test';

process.env.DATABASE_URL ||= 'postgres://localhost/unused';
const { tokenInput, digest, secureEndpoint } = await import('./access');
const { tools } = await import('./tools');
const { handleMcp } = await import('./server');
const { decodeRuntimeTail } = await import('../routes/processes');
const { source } = await import('./repository');

describe('MCP policy', () => {
  const token = { name: 'Agent', projectIds: null, scopes: ['read'], days: 30, review: true };
  it('decodes pm0 JSON before masking, rejecting partial and unrelated records', () => {
    const sample = 'a"quoted\\value';
    const frame = (pm_id: number, name: string, data: string) =>
      'data: ' + JSON.stringify({ pm_id, name, data }) + '\n\n';
    const stream =
      ': pm0 log stream\n\n' +
      frame(0, 'app', sample) +
      frame(1, 'other', 'private') +
      frame(0, 'other', 'reused') +
      'data: {"unfinished"';
    expect(decodeRuntimeTail(stream, '0', 'app')).toBe(sample);
  });
  it('requires HTTPS outside local development', () => {
    expect(secureEndpoint('https://deploy.example.com')).toBe(true);
    expect(secureEndpoint('http://deploy.example.com')).toBe(false);
    expect(secureEndpoint('http://localhost:4013')).toBe(true);
    expect(secureEndpoint('http://localhost.example.com')).toBe(false);
  });
  it('rejects empty allowlists, arbitrary scopes and unbounded lifetimes', () => {
    expect(tokenInput.safeParse(token).success).toBe(true);
    for (const invalid of [
      { projectIds: [] },
      { days: 0 },
      { days: 366 },
      { scopes: [] },
      { scopes: ['admin'] },
      { owner: 'someone' },
    ])
      expect(tokenInput.safeParse({ ...token, ...invalid }).success).toBe(false);
  });
  it('uses independent scope checks for discovery and dispatch', async () => {
    const grant = {
      ...token,
      owner: 'one',
      digest: digest('test'),
      id: crypto.randomUUID(),
      created: new Date(),
      expires: new Date(),
      revoked: null,
    };
    expect(
      tools.filter((t) => t.allowed(grant)).every((t) => t.definition.annotations.readOnlyHint),
    ).toBe(true);
    const get = (name: string) => tools.find((t) => t.definition.name === name)!;
    expect(get('get_build_logs').allowed(grant)).toBe(false);
    await expect(get('deploy').invoke(grant, {})).rejects.toThrow('Permission denied');
    const limited = { ...grant, scopes: ['domains', 'processes'] };
    expect(get('stop_app').allowed(limited)).toBe(true);
    for (const action of ['add_domain', 'remove_domain', 'restart_app', 'start_app']) {
      expect(get(action).allowed(limited)).toBe(false);
      expect(get(action).allowed({ ...limited, scopes: [...limited.scopes, 'deploy'] })).toBe(true);
    }
    const restricted = {
      ...grant,
      scopes: ['projects', 'read', 'deploy', 'system'],
      projectIds: [crypto.randomUUID()],
    };
    expect(get('publish_project').allowed(restricted)).toBe(false);
    expect(get('get_server_stats').allowed(restricted)).toBe(false);
    await expect(
      get('get_project').invoke(restricted, { projectId: crypto.randomUUID() }),
    ).rejects.toThrow('unavailable');
    await expect(get('list_projects').invoke(grant, { owner: 'two' })).rejects.toThrow(
      'Invalid arguments',
    );
  });
  it('rejects unsafe paths and repository substitutions', () => {
    for (const name of ['a/..', 'a/.', 'https://github.com/a/repo', 'org/repo?other'])
      expect(source.repository.safeParse(name).success).toBe(false);
    for (const path of ['/tmp', '../app', 'client/../../apps', 'client%2Fsecret'])
      expect(source.root.safeParse(path).success).toBe(false);
    expect(source.root.safeParse('apps/web').success).toBe(true);
  });
  it('does not accept dashboard cookies, query tokens or unrelated origins', async () => {
    const call = (headers: Record<string, string>) =>
      handleMcp(new Request('https://example.com/api/mcp?token=test', { method: 'POST', headers }));
    expect((await call({ cookie: 'shipyard.session_token=anything' })).status).toBe(401);
    expect((await call({ origin: 'https://evil.invalid' })).status).toBe(403);
  });
});
