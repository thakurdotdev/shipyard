'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Info, Link2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import type {
  AnalyticsRange,
  AnalyticsSettings,
  AnalyticsStats,
  SiteTracker,
  WebsiteChoices,
} from '@/lib/types';
import { Button } from '@/components/ui/button';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { SettingsSection } from '@/components/settings/settings-section';
import { EmptyState } from '@/components/ui/empty-state';
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { bounceRate, Change, formatCount, formatSeconds, visitSeconds } from './analytics-numbers';

interface AnalyticsTabProps {
  projectId: string;
  onAnalyticsChange?: (settings: AnalyticsSettings) => void;
}

const RANGES: { value: AnalyticsRange; label: string }[] = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'An unexpected error occurred';

function Notice({ tone, children }: { tone: 'warn' | 'info'; children: React.ReactNode }) {
  return tone === 'warn' ? (
    <p className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[13px] text-amber-700 dark:text-amber-400">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  ) : (
    <p className="flex gap-2 rounded-lg border border-border bg-surface-muted/40 p-3 text-[13px] text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Visitor numbers from Umami, and how the project is linked and tracked. */
export function AnalyticsTab({ projectId, onAnalyticsChange }: AnalyticsTabProps) {
  const [settings, setSettings] = useState<AnalyticsSettings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  /** What the live site loads from its own code; null until checked. */
  const [tracker, setTracker] = useState<SiteTracker | null>(null);

  const checkSite = useCallback(() => {
    api
      .getSiteTracker(projectId)
      .then(setTracker)
      .catch(() => setTracker(null));
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    setSettings(null);
    setLoadFailed(false);
    setTracker(null);
    api
      .getAnalyticsSettings(projectId)
      .then((data) => {
        if (cancelled) return;
        setSettings(data);
        if (data.configured) checkSite();
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, checkSite]);

  const save = async (
    change: { enabled?: boolean; website_id?: string | null },
    success: (data: AnalyticsSettings) => { title: string; description?: string },
    failure: string,
  ) => {
    setSaving(true);
    try {
      const data = await api.updateAnalyticsSettings(projectId, change);
      setSettings(data);
      setPicking(false);
      onAnalyticsChange?.(data);
      const message = success(data);
      toast.success(message.title, { description: message.description });
      checkSite();
    } catch (error) {
      toast.error(failure, { description: errorText(error) });
    } finally {
      setSaving(false);
    }
  };

  const toggle = (enabled: boolean) =>
    save(
      { enabled },
      (data) =>
        enabled
          ? {
              title: 'Tracker added',
              description: `Visits are recorded in ${data.website ? `“${data.website.name}”` : 'Umami'} from now on.`,
            }
          : {
              title: 'Tracker removed',
              description: 'The project stays linked; past data stays in Umami.',
            },
      enabled ? 'Couldn’t add the tracker' : 'Couldn’t remove the tracker',
    );

  const link = (websiteId: string) =>
    save(
      { website_id: websiteId },
      (data) => ({
        title: 'Website linked',
        description: data.website ? `Showing numbers from “${data.website.name}”.` : undefined,
      }),
      'Couldn’t link the website',
    );

  const unlink = () =>
    save(
      { website_id: null },
      () => ({ title: 'Website unlinked', description: 'Its data stays in Umami.' }),
      'Couldn’t unlink the website',
    );

  const linked = settings?.website_id ?? null;
  const appIds = tracker?.reachable ? tracker.app_website_ids : null;
  const doubleCounted = !!settings?.enabled && !!appIds?.length;
  const tracksItself = !!linked && !settings?.enabled && !!appIds?.includes(linked);
  const untracked = !!linked && !settings?.enabled && appIds !== null && !appIds.includes(linked);

  if (loadFailed) {
    return (
      <Panel>
        <EmptyState title="Couldn’t load analytics" description="Reload the page to try again." />
      </Panel>
    );
  }
  if (!settings) {
    return <div className="h-96 animate-pulse rounded-xl border border-border bg-card" />;
  }

  return (
    <div className="space-y-5">
      {linked && settings.configured && (
        <AnalyticsStatsView
          projectId={projectId}
          websiteName={settings.website?.name ?? null}
          dashboardUrl={settings.dashboard_url}
        />
      )}
      <SettingsSection
        id="analytics-setup"
        title="Setup"
        description="Link the project’s Umami website to see its numbers here. The switch adds the Umami tracker to every page through the web server: no code changes, no redeploy."
        aside={
          <Switch
            aria-label="Add the Umami tracker to the site"
            title="Add the Umami tracker to the site"
            checked={settings?.enabled ?? false}
            onCheckedChange={toggle}
            disabled={!settings || saving || (!settings.configured && !settings.enabled)}
          />
        }
      >
        {!settings.configured && (
          <p className="text-[13px] leading-5 text-muted-foreground">
            Connect Umami first in{' '}
            <Link
              href="/settings"
              className="font-medium text-foreground underline underline-offset-2"
            >
              Settings → Analytics (Umami)
            </Link>
            .
          </p>
        )}

        {settings?.configured && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <div className="min-w-0 text-[13px]">
              <div className="text-xs text-muted-foreground">Umami website</div>
              {linked ? (
                <div className="truncate">
                  <span className="font-medium">{settings.website?.name ?? 'Linked website'}</span>
                  {settings.website?.domain && (
                    <span className="text-muted-foreground"> · {settings.website.domain}</span>
                  )}
                  {!settings.website && (
                    <span className="font-mono text-xs text-muted-foreground"> {linked}</span>
                  )}
                </div>
              ) : (
                <div className="text-muted-foreground">
                  Not linked. Turning the switch on links or creates one.
                </div>
              )}
            </div>
            {!picking && (
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => setPicking(true)}
                >
                  <Link2 />
                  {linked ? 'Change' : 'Link existing'}
                </Button>
                {linked && (
                  <Button variant="ghost" size="sm" disabled={saving} onClick={unlink}>
                    Unlink
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {picking && (
          <WebsitePicker
            projectId={projectId}
            current={linked}
            saving={saving}
            onLink={link}
            onCancel={() => setPicking(false)}
          />
        )}

        {doubleCounted && (
          <Notice tone="warn">
            The site also loads Umami from its own code, so every visit is counted twice. Remove the
            Umami script from the app, or turn the switch off and let the app’s script do the work.
          </Notice>
        )}
        {tracksItself && (
          <Notice tone="info">
            The site’s own code loads the tracker for this website, so the switch can stay off.
          </Notice>
        )}
        {untracked && (
          <Notice tone="info">
            Couldn’t find the Umami tracker for this website on the site’s home page or in its
            scripts. If the site doesn’t load it some other way, turn the switch on to add it.
          </Notice>
        )}

        {settings?.enabled && !settings.enforced && (
          <Notice tone="warn">
            The production web server adds the tracker. This development instance serves apps
            directly, so nothing is recorded here.
          </Notice>
        )}
      </SettingsSection>
    </div>
  );
}

function WebsitePicker({
  projectId,
  current,
  saving,
  onLink,
  onCancel,
}: {
  projectId: string;
  current: string | null;
  saving: boolean;
  onLink: (websiteId: string) => void;
  onCancel: () => void;
}) {
  const [choices, setChoices] = useState<WebsiteChoices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    api
      .getWebsiteChoices(projectId)
      .then((data) => {
        if (cancelled) return;
        setChoices(data);
        setSelected(data.suggested_id ?? current ?? '');
      })
      .catch((e) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
  }, [projectId, current]);

  const hint =
    choices?.suggested_reason === 'site'
      ? 'Suggested: the website your live site already loads.'
      : choices?.suggested_reason === 'domain'
        ? 'Suggested: the website with this project’s domain.'
        : null;

  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface-muted/30 p-3">
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          Couldn’t list your Umami websites: {error}
        </p>
      ) : !choices ? (
        <div className="h-9 animate-pulse rounded-md bg-surface-muted/60" />
      ) : choices.websites.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          Your Umami has no websites yet. Turn the switch on to create one.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={selected} onValueChange={setSelected} disabled={saving}>
              <SelectTrigger className="w-full min-w-0" aria-label="Umami website">
                <SelectValue placeholder="Choose a website" />
              </SelectTrigger>
              <SelectContent>
                {choices.websites.map((website) => (
                  <SelectItem key={website.id} value={website.id}>
                    {website.name}
                    {website.domain ? ` · ${website.domain}` : ''}
                    {website.id === choices.suggested_id ? ' (suggested)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex shrink-0 gap-2">
              <Button
                size="sm"
                className="h-9"
                disabled={saving || !selected || selected === current}
                onClick={() => onLink(selected)}
              >
                Link
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-9"
                disabled={saving}
                onClick={onCancel}
              >
                Cancel
              </Button>
            </div>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {hint ? `${hint} ` : ''}Linking only shows its numbers here; whether ShipYard adds the
            tracker is the switch above.
          </p>
        </>
      )}
      {(error || choices?.websites.length === 0) && (
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Close
        </Button>
      )}
    </div>
  );
}

function AnalyticsStatsView({
  projectId,
  websiteName,
  dashboardUrl,
}: {
  projectId: string;
  websiteName: string | null;
  dashboardUrl: string | null;
}) {
  const [range, setRange] = useState<AnalyticsRange>('7d');
  const [stats, setStats] = useState<AnalyticsStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .getAnalyticsStats(projectId, range)
      .then((data) => !cancelled && setStats(data))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [projectId, range]);

  const tiles = stats
    ? [
        {
          label: 'Visitors',
          value: formatCount(stats.visitors),
          change: <Change current={stats.visitors} previous={stats.previous.visitors} />,
        },
        {
          label: 'Page views',
          value: formatCount(stats.pageviews),
          change: <Change current={stats.pageviews} previous={stats.previous.pageviews} />,
        },
        {
          label: 'Bounce rate',
          value: bounceRate(stats) === null ? '—' : `${Math.round(bounceRate(stats)!)}%`,
          change: (
            <Change
              current={bounceRate(stats)}
              previous={bounceRate(stats.previous)}
              higherIsBetter={false}
            />
          ),
        },
        {
          label: 'Avg. visit',
          value: formatSeconds(visitSeconds(stats)),
          change: <Change current={visitSeconds(stats)} previous={visitSeconds(stats.previous)} />,
        },
      ]
    : null;

  return (
    <Panel>
      <PanelHeader
        title="Visitors"
        description={websiteName ? `From “${websiteName}” in Umami` : 'From Umami'}
        actions={
          dashboardUrl && (
            <Button asChild variant="outline" size="sm">
              <a href={dashboardUrl} target="_blank" rel="noreferrer">
                Open in Umami <ArrowUpRight />
              </a>
            </Button>
          )
        }
      />
      <PanelBody className="space-y-5">
        <FilterTabs label="Time range" value={range} onChange={setRange} options={RANGES} />

        {error && (
          <p role="alert" className="text-[13px] text-destructive">
            Couldn’t load numbers from Umami: {error}
          </p>
        )}

        <dl
          className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border lg:grid-cols-4"
          aria-busy={!stats && !error}
        >
          {(
            tiles ??
            Array.from({ length: 4 }, (_, i) => ({
              label: `loading-${i}`,
              value: '',
              change: null as React.ReactNode,
            }))
          ).map((tile) => (
            <div key={tile.label} className="bg-card px-4 py-3">
              {tiles ? (
                <>
                  <dt className="text-xs text-muted-foreground">{tile.label}</dt>
                  <dd className="mt-1 flex items-baseline gap-2">
                    <span className="font-mono text-2xl tabular-nums">{tile.value}</span>
                    {tile.change}
                  </dd>
                </>
              ) : (
                <div className="h-14 animate-pulse rounded bg-surface-muted/50" />
              )}
            </div>
          ))}
        </dl>

        {stats && (
          <div>
            <h3 className="text-xs font-medium text-muted-foreground">Top pages</h3>
            {stats.top_pages.length === 0 ? (
              <p className="mt-1.5 text-[13px] text-muted-foreground">
                No page views in this period yet. Visits show up within a minute.
              </p>
            ) : (
              <ul className="mt-1.5 divide-y divide-border text-[13px]">
                {stats.top_pages.map((page) => {
                  const share = stats.top_pages[0].views
                    ? (page.views / stats.top_pages[0].views) * 100
                    : 0;
                  return (
                    <li
                      key={page.path}
                      className="relative flex items-center justify-between gap-3 py-2"
                    >
                      <span
                        aria-hidden
                        className="absolute inset-y-1 left-0 rounded bg-brand-500/10"
                        style={{ width: `${share}%` }}
                      />
                      <span className="relative min-w-0 truncate pl-2 font-mono">{page.path}</span>
                      <span className="relative shrink-0 pr-2 font-mono text-muted-foreground tabular-nums">
                        {formatCount(page.views)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
