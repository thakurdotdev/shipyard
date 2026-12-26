'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { API_URL } from '@/lib/api-url';
import { request } from '@/lib/http';
import { usePageTitle } from '@/lib/use-page-title';

interface Grant {
  id: string;
  name: string;
  expires: string;
  revoked: string | null;
  projectIds: string[] | null;
  scopes: string[];
  review: boolean;
}
interface Activity {
  tokenId: string;
  id: string;
  name: string;
  tool: string;
  project: string | null;
  status: string;
  created: string;
  input: string | null;
}
interface Overview {
  permissions: Record<string, string>;
  grants: Grant[];
  activity: Activity[];
}

const path = '/agent-tokens';
const card = 'surface-card space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6';
const muted = 'text-sm text-muted-foreground';
const toggle = (items: string[], item: string) =>
  items.includes(item) ? items.filter((x) => x !== item) : [...items, item];
const copy = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
    toast.success('Copied');
  } catch {
    toast.error('Clipboard unavailable. Select and copy the text manually.');
  }
};

export default function McpSettings() {
  usePageTitle('MCP access');
  const [data, setData] = useState<Overview>();
  const [projects, setProjects] = useState<{ name: string; id: string }[]>([]);
  const [name, setName] = useState('');
  const [days, setDays] = useState(30);
  const [scopes, setScopes] = useState(['read']);
  const [selected, setSelected] = useState<string[] | null>([]);
  const [review, setReview] = useState(true);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState('');
  const [url, setUrl] = useState('');
  const [client, setClient] = useState('Codex');
  const refresh = useCallback(async () => {
    try {
      const [overview, list] = await Promise.all([
        request<Overview>(path, 'Could not load tokens'),
        api.getProjects(),
      ]);
      setData(overview);
      setProjects(list);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }, []);
  useEffect(() => {
    setUrl(new URL(API_URL + '/mcp', location.origin).href);
    void refresh();
  }, [refresh]);
  async function mutate(route: string, method: string, json?: unknown) {
    setBusy(true);
    try {
      const result = await request<{ token?: string }>(path + route, 'Could not save changes', {
        method,
        json,
      });
      if (result.token) {
        setSecret(result.token);
        setName('');
      } else setSecret('');
      await refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const needsDeploy =
    (scopes.includes('projects') || scopes.includes('domains')) && !scopes.includes('deploy');
  const config =
    client === 'Codex'
      ? `[mcp_servers.shipyard]
url = "${url}"
bearer_token_env_var = "SHIPYARD_MCP_TOKEN"`
      : JSON.stringify(
          {
            mcpServers: {
              shipyard:
                client === 'Claude Code'
                  ? {
                      type: 'http',
                      url,
                      headers: { Authorization: 'Bearer ${SHIPYARD_MCP_TOKEN}' },
                    }
                  : { url, headers: { Authorization: 'Bearer ${env:SHIPYARD_MCP_TOKEN}' } },
            },
          },
          null,
          2,
        );
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 text-sm">
      <header className="space-y-2">
        <Link href="/settings" className={muted}>
          ← Settings
        </Link>
        <h1 className="page-heading">MCP access</h1>
        <p className={muted}>
          Give each agent its own token. Access is limited to projects you own.
        </p>
      </header>
      {url.startsWith('http:') &&
        !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) && (
          <p role="alert" className="text-destructive">
            Configure HTTPS before sending credentials over the network.
          </p>
        )}
      {data && (
        <form
          className={card}
          onSubmit={(e) => {
            e.preventDefault();
            void mutate('', 'POST', { name, days, scopes, projectIds: selected, review });
          }}
        >
          <h2 className="text-base font-semibold">New token</h2>
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <label>
              Agent name
              <Input
                className="mt-2"
                required
                maxLength={80}
                placeholder="Production assistant"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Expires in days
              <Input
                className="mt-2"
                required
                type="number"
                min={1}
                max={365}
                value={days || ''}
                onChange={(e) => setDays(Number(e.target.value))}
              />
            </label>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 font-medium">Projects</legend>
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={selected === null}
                onChange={(e) => {
                  setSelected(e.target.checked ? null : []);
                  setScopes(scopes.filter((x) => x !== 'system'));
                }}
              />
              All current and future projects
            </label>
            {selected && (
              <div className="grid max-h-40 gap-2 overflow-y-auto sm:grid-cols-2">
                {projects.map((p) => (
                  <label className="flex gap-2" key={p.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(p.id)}
                      onChange={() => setSelected(toggle(selected, p.id))}
                    />
                    {p.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 font-medium">Permissions</legend>
            <div className="flex flex-wrap gap-2 pb-1">
              <Button type="button" size="sm" variant="outline" onClick={() => setScopes(['read'])}>
                Read only
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setScopes(['read', 'logs', 'deploy'])}
              >
                Deploy and debug
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setScopes(
                    Object.keys(data.permissions).filter(
                      (id) => id !== 'system' || selected === null,
                    ),
                  )
                }
              >
                All available permissions
              </Button>
            </div>
            {Object.entries(data.permissions).map(([id, label]) => (
              <label className="flex gap-2 has-disabled:opacity-50" key={id}>
                <input
                  type="checkbox"
                  disabled={id === 'system' && selected !== null}
                  checked={scopes.includes(id)}
                  onChange={() => setScopes(toggle(scopes, id))}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <p className={muted}>
            Publishing needs all projects, project management and deployment access. Source changes
            and deployments can run code with project secrets. Only grant these permissions to
            trusted agents.
          </p>
          <label className="flex items-start gap-2 border-t pt-4">
            <input
              className="mt-1"
              type="checkbox"
              checked={review}
              onChange={() => setReview(!review)}
            />
            Require approval for rollbacks, reactivation, cancellation, source changes on existing
            projects, domain switches, process controls and environment variable changes.
          </label>
          {needsDeploy && (
            <p role="alert">Select deployment access to enable project and domain changes.</p>
          )}
          <Button
            disabled={
              needsDeploy ||
              busy ||
              !name.trim() ||
              !scopes.length ||
              selected?.length === 0 ||
              !!secret
            }
          >
            Generate token
          </Button>
          {secret && (
            <div role="status" className="space-y-3 rounded-lg bg-muted p-4">
              <strong>Save this token now. It will only be shown once.</strong>
              <code className="block break-all select-all">{secret}</code>
              <Button type="button" onClick={() => copy(secret)}>
                Copy token
              </Button>{' '}
              <Button variant="outline" type="button" onClick={() => setSecret('')}>
                Done
              </Button>
            </div>
          )}
        </form>
      )}
      <section className={card}>
        <h2 className="text-base font-semibold">Connect an agent</h2>
        <p className={muted}>
          Set SHIPYARD_MCP_TOKEN in your client environment. Keep it out of repositories and chat.
        </p>
        <div className="flex flex-wrap gap-2">
          {['Codex', 'Claude Code', 'Cursor'].map((c) => (
            <Button
              key={c}
              size="sm"
              variant={client === c ? 'default' : 'outline'}
              onClick={() => setClient(c)}
            >
              {c}
            </Button>
          ))}
        </div>
        <pre className="overflow-auto rounded-md bg-muted p-3 text-xs">{config}</pre>
        <Button variant="outline" onClick={() => copy(config)}>
          Copy configuration
        </Button>
      </section>
      <section className={card}>
        <h2 className="text-base font-semibold">Tokens</h2>
        {data?.grants.length === 0 && <p className={muted}>No tokens yet.</p>}
        {data?.grants.map((g) => (
          <div key={g.id} className="flex items-center justify-between gap-3 border-t pt-3">
            <div className="min-w-0 break-words">
              <strong>{g.name}</strong> <code className={muted}>{g.id.slice(0, 8)}</code>
              <p className={muted}>
                {g.revoked
                  ? 'Revoked'
                  : new Date(g.expires) <= new Date()
                    ? 'Expired'
                    : 'Expires ' + new Date(g.expires).toLocaleDateString()}{' '}
                · {g.review ? 'Review enabled' : 'Direct access'}
              </p>
              <p>
                {g.projectIds
                  ?.map((id) => projects.find((p) => p.id === id)?.name ?? id)
                  .join(', ') ?? 'All projects'}{' '}
                · {g.scopes.join(', ')}
              </p>
            </div>
            {!g.revoked && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (confirm('Revoke access for ' + g.name + ' (' + g.id.slice(0, 8) + ')?'))
                    void mutate('/' + g.id, 'DELETE');
                }}
              >
                Revoke
              </Button>
            )}
          </div>
        ))}
      </section>
      <section className={card}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Reviews and recent activity</h2>
          <Button variant="outline" disabled={busy} onClick={refresh}>
            Refresh
          </Button>
        </div>
        <p className={muted}>
          Approvals expire after 10 minutes. The agent must repeat the same request to use an
          approval.
        </p>
        {data?.activity.map((a) => {
          const grant = data.grants.find((g) => g.id === a.tokenId);
          const pending =
            a.status === 'pending' &&
            grant &&
            !grant.revoked &&
            Date.parse(grant.expires) > Date.now() &&
            Date.now() - Date.parse(a.created) < 600000;
          return (
            <div key={a.id} className="space-y-2 break-words border-t pt-3">
              <strong>{a.name}</strong> <code className={muted}>{a.tokenId.slice(0, 8)}</code> ·{' '}
              <code>{a.tool}</code> · {a.status === 'pending' && !pending ? 'expired' : a.status}
              <p className={muted}>
                {new Date(a.created).toLocaleString()}{' '}
                {a.project && ' · ' + (projects.find((p) => p.id === a.project)?.name ?? a.project)}
              </p>
              {pending && (
                <>
                  <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
                    {a.input}
                  </pre>
                  {[true, false].map((approve) => (
                    <Button
                      key={String(approve)}
                      disabled={busy}
                      className="mr-2"
                      variant={approve ? 'default' : 'outline'}
                      onClick={() => mutate('/review/' + a.id, 'POST', { approve })}
                    >
                      {approve ? 'Approve once' : 'Deny'}
                    </Button>
                  ))}
                </>
              )}
            </div>
          );
        })}
      </section>
    </main>
  );
}
