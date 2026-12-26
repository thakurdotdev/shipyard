'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { PlatformSettings, platformApi, SettingKey } from '@/lib/platform-api';
import { api } from '@/lib/api';
import type { LinkExistingResult } from '@/lib/types';
import { ExternalLink, Link2, Loader2, Save } from 'lucide-react';
import { Github } from '@/components/icons';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { usePageTitle } from '@/lib/use-page-title';

type Drafts = Partial<Record<SettingKey, string>>;

interface FieldSpec {
  key: SettingKey;
  label: string;
  placeholder?: string;
  multiline?: boolean;
  help?: string;
}

function SourceBadge({ source }: { source: 'dashboard' | 'env' | null }) {
  if (source === 'env') return <Badge variant="outline">from .env</Badge>;
  if (source === 'dashboard') return <Badge variant="secondary">saved</Badge>;
  return (
    <Badge variant="outline" className="text-muted-foreground">
      not set
    </Badge>
  );
}

function SettingField({
  spec,
  data,
  draft,
  onChange,
  onClear,
}: {
  spec: FieldSpec;
  data: PlatformSettings;
  draft: string | undefined;
  onChange: (value: string) => void;
  onClear: () => void;
}) {
  const view = data.settings[spec.key];
  const id = `setting-${spec.key}`;
  const current = view.secret ? view.hint : view.value;
  const placeholder = view.configured
    ? view.secret
      ? `Saved (${view.hint}). Enter a new value to replace it`
      : spec.placeholder
    : spec.placeholder;
  const value = draft ?? (view.secret ? '' : (view.value ?? ''));
  const Field = spec.multiline ? Textarea : Input;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{spec.label}</Label>
        <div className="flex items-center gap-2">
          {view.source === 'dashboard' && (
            <button
              type="button"
              onClick={onClear}
              className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              Remove
            </button>
          )}
          <SourceBadge source={view.source} />
        </div>
      </div>
      <Field
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className={spec.multiline ? 'min-h-28 font-mono text-xs' : undefined}
        type={view.secret && !spec.multiline ? 'password' : 'text'}
      />
      {spec.help && <p className="text-xs text-muted-foreground">{spec.help}</p>}
      {!spec.help && view.source === 'env' && current && !view.secret && (
        <p className="text-xs text-muted-foreground">Saving here overrides the .env value.</p>
      )}
    </div>
  );
}

function Section({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="surface-card rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
        </div>
        {action}
      </div>
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

const GITHUB_FIELDS: FieldSpec[] = [
  { key: 'github_app_id', label: 'App ID', placeholder: '123456' },
  { key: 'github_app_slug', label: 'App slug', placeholder: 'my-shipyard' },
  { key: 'github_client_id', label: 'Client ID', placeholder: 'Iv1.…' },
  { key: 'github_client_secret', label: 'Client secret' },
  {
    key: 'github_private_key',
    label: 'Private key',
    multiline: true,
    placeholder: '-----BEGIN RSA PRIVATE KEY-----',
  },
  { key: 'github_webhook_secret', label: 'Webhook secret' },
];

const CLOUDFLARE_FIELDS: FieldSpec[] = [
  {
    key: 'cloudflare_api_token',
    label: 'API token',
    help: 'Needs Zone → DNS → Edit for the zone below.',
  },
  { key: 'cloudflare_zone_id', label: 'Zone ID', placeholder: 'From the zone’s Overview page' },
];

const PORT_FIELDS: FieldSpec[] = [
  { key: 'port_range_start', label: 'First app port', placeholder: '5000' },
  { key: 'port_range_end', label: 'Last app port', placeholder: '6000' },
];

const CERTBOT_FIELD: FieldSpec = {
  key: 'certbot_email',
  label: "Let's Encrypt email",
  placeholder: 'you@example.com',
  help: 'Used only if certbot has no account on this server yet. Leave empty to skip.',
};

const DEPLOYMENT_TEXT_KEYS: SettingKey[] = [...PORT_FIELDS.map((f) => f.key), CERTBOT_FIELD.key];

const EMAIL_FIELDS: FieldSpec[] = [
  { key: 'resend_api_key', label: 'Resend API key', placeholder: 're_…' },
  {
    key: 'resend_from_email',
    label: 'Sender',
    placeholder: 'ShipYard <uptime@example.com>',
    help: 'Must use a domain verified in Resend.',
  },
];

const UMAMI_FIELDS: FieldSpec[] = [
  {
    key: 'umami_url',
    label: 'Umami address',
    placeholder: 'https://umami.example.com',
    help: 'Must be https: visitors’ browsers load the tracker from here.',
  },
  {
    key: 'umami_script_name',
    label: 'Tracker script name',
    placeholder: 'script.js',
    help: 'Only if you set TRACKER_SCRIPT_NAME in Umami.',
  },
  { key: 'umami_username', label: 'Username', placeholder: 'admin' },
  { key: 'umami_password', label: 'Password' },
];

/** Link projects that already have a website in Umami, so their numbers show in ShipYard. */
function LinkExistingWebsites() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<LinkExistingResult | null>(null);

  const run = async () => {
    setRunning(true);
    try {
      const data = await api.linkExistingAnalytics();
      setResult(data);
      toast.success(
        data.linked.length
          ? `Linked ${data.linked.length} project${data.linked.length === 1 ? '' : 's'}`
          : 'No new matches found',
      );
    } catch (e: any) {
      toast.error('Could not link websites', { description: e.message });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Already using Umami?</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Link each project to the Umami website its live site already loads, or else the one with
            the same domain. This only links them so their numbers show here. Projects that are
            already linked stay as they are.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={run} disabled={running} className="gap-1.5">
          {running ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
          Link existing websites
        </Button>
      </div>
      {result && (
        <div className="mt-3 space-y-2 text-xs leading-5">
          {result.linked.length > 0 && (
            <ul className="space-y-0.5">
              {result.linked.map((item) => (
                <li key={item.project_id}>
                  <span className="font-medium">{item.project_name}</span>{' '}
                  <span className="text-muted-foreground">
                    → {item.website_name} (
                    {item.via === 'site' ? 'loaded by the site' : 'same domain'})
                  </span>
                </li>
              ))}
            </ul>
          )}
          {result.unmatched.length > 0 && (
            <p className="text-muted-foreground">
              No match for {result.unmatched.join(', ')}. Link those from each project’s Analytics
              tab, or turn the tracker on there to create a website.
            </p>
          )}
          {result.linked.length === 0 && result.unmatched.length === 0 && (
            <p className="text-muted-foreground">Every project is already linked.</p>
          )}
        </div>
      )}
    </div>
  );
}

function SettingsContent() {
  usePageTitle('Settings');
  const params = useSearchParams();
  const [data, setData] = useState<PlatformSettings | null>(null);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [organization, setOrganization] = useState('');
  const [showManual, setShowManual] = useState(false);

  const load = useCallback(() => {
    platformApi
      .getSettings()
      .then(setData)
      .catch((e) => toast.error('Could not load settings', { description: e.message }));
  }, []);

  useEffect(() => {
    load();
    if (params.get('github') === 'connected') toast.success('New GitHub App connected');
    const error = params.get('error');
    if (error) toast.error('GitHub App was not created', { description: error });
  }, [load, params]);

  const save = async (section: string, keys: SettingKey[], extra: Drafts = {}) => {
    const updates: Partial<Record<SettingKey, string | null>> = { ...extra };
    for (const key of keys) {
      const draft = drafts[key];
      if (draft !== undefined && draft !== (data?.settings[key].value ?? '')) {
        updates[key] = draft;
      }
    }
    if (Object.keys(updates).length === 0) {
      toast.info('Nothing to save');
      return;
    }
    setSaving(section);
    try {
      setData(await platformApi.saveSettings(updates));
      setDrafts((d) => {
        const next = { ...d };
        for (const key of Object.keys(updates)) delete next[key as SettingKey];
        return next;
      });
      toast.success('Settings saved');
    } catch (e: any) {
      toast.error('Could not save settings', { description: e.message });
    } finally {
      setSaving(null);
    }
  };

  const clear = async (key: SettingKey) => {
    try {
      setData(await platformApi.saveSettings({ [key]: null }));
      toast.success('Removed. The .env value (if any) applies again.');
    } catch (e: any) {
      toast.error('Could not remove setting', { description: e.message });
    }
  };

  const createApp = async () => {
    setCreating(true);
    try {
      await platformApi.createGitHubApp({ organization: organization.trim() || undefined });
    } catch (e: any) {
      toast.error('Could not start GitHub App creation', { description: e.message });
      setCreating(false);
    }
  };

  if (!data) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="size-5 animate-spin text-brand-500" />
      </div>
    );
  }

  const fieldProps = (spec: FieldSpec) => ({
    spec,
    data,
    draft: drafts[spec.key],
    onChange: (value: string) => setDrafts((d) => ({ ...d, [spec.key]: value })),
    onClear: () => clear(spec.key),
  });
  const saveButton = (section: string, keys: SettingKey[]) => (
    <Button onClick={() => save(section, keys)} disabled={saving !== null} className="gap-1.5">
      {saving === section ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <Save className="size-4" />
      )}
      Save
    </Button>
  );
  const slug = data.settings.github_app_slug.value;
  const cloudflareReady =
    data.settings.cloudflare_api_token.configured && data.settings.cloudflare_zone_id.configured;

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-10">
      <div>
        <div className="flex items-center justify-between gap-3">
          <h1 className="page-heading">Settings</h1>
          <Button variant="outline" asChild>
            <Link href="/settings/mcp">MCP access</Link>
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Server-wide integrations. Values saved here are encrypted and override the server’s .env
          file.
        </p>
      </div>

      <Section
        title="Server"
        description="Set when ShipYard was installed. Change PUBLIC_URL in .env to move the dashboard."
      >
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {[
            ['Dashboard', data.server.public_url],
            ['Apps', `*.${data.server.base_domain}`],
            ['Server IP', data.server.server_ip],
            ['Mode', data.server.production ? 'Production (Nginx + HTTPS)' : 'Development'],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="truncate font-mono text-[13px]">{value}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section
        title="GitHub App"
        description="Used to sign in, read repositories, receive push events and show deployments on GitHub."
        action={
          <Badge variant={data.github.app_ready ? 'secondary' : 'destructive'}>
            {data.github.app_ready ? 'Connected' : 'Not connected'}
          </Badge>
        }
      >
        {slug && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a
                href={`https://github.com/apps/${slug}/installations/new`}
                target="_blank"
                rel="noreferrer"
              >
                Install on repositories <ExternalLink className="size-3.5" />
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`https://github.com/settings/apps/${slug}`} target="_blank" rel="noreferrer">
                App settings on GitHub <ExternalLink className="size-3.5" />
              </a>
            </Button>
          </div>
        )}
        {data.github.deployment_status?.state === 'missing' && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-700 dark:text-amber-400">
            <p className="font-medium">Deployments aren&apos;t shown on GitHub yet</p>
            <p className="mt-1 text-xs leading-5">
              To show each deploy on commits, pull requests and the repository&apos;s Environments
              (as Vercel does), give the App <strong>Deployments</strong> and{' '}
              <strong>Commit statuses</strong> &ldquo;Read and write&rdquo; permissions, then accept
              the update on each installation (GitHub emails the owner a review link).
            </p>
            {slug && (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <a
                  href={`https://github.com/settings/apps/${slug}/permissions`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Edit App permissions <ExternalLink className="size-3.5" />
                </a>
              </Button>
            )}
          </div>
        )}
        <div className="rounded-lg border border-border p-4">
          <p className="text-sm font-medium">
            {data.github.app_ready ? 'Replace with a new App' : 'Create the App in one click'}
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            GitHub opens with the App filled in; confirm and you come back here.
            {data.github.app_ready && ' Repositories must then be installed on the new App.'}
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Input
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="Organization (optional)"
              aria-label="GitHub organization"
              className="sm:max-w-56"
            />
            <Button onClick={createApp} disabled={creating} className="gap-1.5">
              {creating ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Github className="size-4" />
              )}
              Create GitHub App
            </Button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="text-sm text-muted-foreground underline-offset-2 hover:underline"
          aria-expanded={showManual}
        >
          {showManual ? 'Hide' : 'Enter'} App credentials manually
        </button>
        {showManual && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {GITHUB_FIELDS.slice(0, 4).map((spec) => (
                <SettingField key={spec.key} {...fieldProps(spec)} />
              ))}
            </div>
            {GITHUB_FIELDS.slice(4).map((spec) => (
              <SettingField key={spec.key} {...fieldProps(spec)} />
            ))}
            <div className="flex justify-end">
              {saveButton(
                'github',
                GITHUB_FIELDS.map((f) => f.key),
              )}
            </div>
          </div>
        )}
      </Section>

      <Section
        title="DNS (Cloudflare)"
        description={
          cloudflareReady ? (
            'Each app gets its own DNS record automatically.'
          ) : (
            <>
              Optional. Without it, add one wildcard record yourself:{' '}
              <code>*.{data.server.base_domain}</code> → <code>{data.server.server_ip}</code>.
            </>
          )
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {CLOUDFLARE_FIELDS.map((spec) => (
            <SettingField key={spec.key} {...fieldProps(spec)} />
          ))}
        </div>
        <div className="flex justify-end">
          {saveButton(
            'cloudflare',
            CLOUDFLARE_FIELDS.map((f) => f.key),
          )}
        </div>
      </Section>

      <Section
        title="Analytics (Umami)"
        description="Optional. Connect your self-hosted Umami to turn on visitor analytics for any project from its Analytics tab. ShipYard creates the website in Umami and adds the tracker to the site’s pages, with no code changes."
        action={
          <Badge variant={data.analytics.umami_ready ? 'secondary' : 'outline'}>
            {data.analytics.umami_ready ? 'Connected' : 'Not connected'}
          </Badge>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {UMAMI_FIELDS.map((spec) => (
            <SettingField key={spec.key} {...fieldProps(spec)} />
          ))}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          ShipYard signs in to check these before saving. A dedicated Umami user is best; it only
          needs to create and read websites.
          {data.analytics.script_url && (
            <>
              {' '}
              Tracker: <code className="break-all">{data.analytics.script_url}</code>
            </>
          )}
        </p>
        <div className="flex justify-end">
          {saveButton(
            'analytics',
            UMAMI_FIELDS.map((f) => f.key),
          )}
        </div>
        {data.analytics.umami_ready && <LinkExistingWebsites />}
      </Section>

      <Section
        title="Uptime emails"
        description="Optional. Down and recovery alerts are sent through Resend; until it’s set they wait in a queue."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {EMAIL_FIELDS.map((spec) => (
            <SettingField key={spec.key} {...fieldProps(spec)} />
          ))}
        </div>
        <div className="flex justify-end">
          {saveButton(
            'email',
            EMAIL_FIELDS.map((f) => f.key),
          )}
        </div>
      </Section>

      <Section
        title="Deployments"
        description="How apps build and run on this server. Changes apply to the next build or deploy; running apps keep going until then."
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="use-docker">Run apps in Docker</Label>
              <SourceBadge source={data.settings.use_docker.source} />
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Off: apps run as pm0 processes, the lighter option. On: each app runs in its own
              container. Each app switches over on its next deploy.
            </p>
            {data.deployments.docker_available === false && (
              <p className="mt-1 text-xs leading-5 text-amber-700 dark:text-amber-400">
                Docker isn&apos;t available to the platform user on this server. Install it and add
                the user to the docker group to turn this on.
              </p>
            )}
            {data.deployments.docker_available === null && (
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Couldn&apos;t reach the Deploy Engine to check for Docker.
              </p>
            )}
          </div>
          <Switch
            id="use-docker"
            checked={data.settings.use_docker.value === 'true'}
            disabled={
              saving !== null ||
              (data.settings.use_docker.value !== 'true' &&
                data.deployments.docker_available !== true)
            }
            onCheckedChange={(checked) =>
              save('docker', [], { use_docker: checked ? 'true' : 'false' })
            }
          />
        </div>

        <div className="border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span id="build-concurrency-label" className="text-sm font-medium">
                Builds at a time
              </span>
              <SourceBadge source={data.settings.build_concurrency.source} />
            </div>
            <div
              role="radiogroup"
              aria-labelledby="build-concurrency-label"
              className="inline-flex rounded-lg border border-border p-0.5"
            >
              {Array.from({ length: data.deployments.max_build_concurrency }, (_, i) => {
                const n = String(i + 1);
                const selected = (data.settings.build_concurrency.value ?? '1') === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={saving !== null}
                    onClick={() => !selected && save('concurrency', [], { build_concurrency: n })}
                    className={
                      'h-8 min-w-9 rounded-md px-3 text-sm tabular-nums transition-colors disabled:opacity-60 ' +
                      (selected
                        ? 'bg-foreground text-background'
                        : 'text-muted-foreground hover:text-foreground')
                    }
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Installing and building can take a lot of memory. Raise this only if the server has RAM
            to spare. Builds of the same project always run one after another.
          </p>
        </div>

        <div className="space-y-4 border-t border-border pt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {PORT_FIELDS.map((spec) => (
              <SettingField key={spec.key} {...fieldProps(spec)} />
            ))}
          </div>
          <p className="-mt-2 text-xs leading-5 text-muted-foreground">
            New apps that run as a process get a free port from this range. Existing apps keep
            theirs.
          </p>
          <SettingField {...fieldProps(CERTBOT_FIELD)} />
          <div className="flex justify-end">{saveButton('deployments', DEPLOYMENT_TEXT_KEYS)}</div>
        </div>
      </Section>

      <Section title="Access" description="Anyone who can sign in can deploy code to this server.">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="allow-signups">Allow new sign-ups</Label>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Off: only existing accounts can sign in. Turn on briefly to let a teammate create an
              account, then turn it off again.
            </p>
          </div>
          <Switch
            id="allow-signups"
            checked={data.settings.allow_signups.value === 'true'}
            disabled={saving !== null}
            onCheckedChange={(checked) =>
              save('access', [], { allow_signups: checked ? 'true' : 'false' })
            }
          />
        </div>
      </Section>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="page-width">
      <Suspense>
        <SettingsContent />
      </Suspense>
    </div>
  );
}
