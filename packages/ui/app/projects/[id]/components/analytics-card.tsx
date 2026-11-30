'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import type { AnalyticsRange, AnalyticsSettings, AnalyticsStats } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { SettingsSection } from '@/components/settings/settings-section';
import { Switch } from '@/components/ui/switch';

interface AnalyticsCardProps {
  projectId: string;
  onAnalyticsChange?: (settings: AnalyticsSettings) => void;
}

const RANGES: { value: AnalyticsRange; label: string }[] = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

const number = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

function visitLength(stats: AnalyticsStats): string {
  if (!stats.visits) return '—';
  const seconds = Math.round(stats.totaltime / stats.visits);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function AnalyticsCard({ projectId, onAnalyticsChange }: AnalyticsCardProps) {
  const [settings, setSettings] = useState<AnalyticsSettings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSettings(null);
    setLoadFailed(false);
    api
      .getAnalyticsSettings(projectId)
      .then((data) => !cancelled && setSettings(data))
      .catch((error) => {
        console.error(error);
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const toggle = async (enabled: boolean) => {
    setSaving(true);
    try {
      const data = await api.updateAnalyticsSettings(projectId, enabled);
      setSettings(data);
      onAnalyticsChange?.(data);
      toast.success(enabled ? 'Analytics is on' : 'Analytics is off', {
        description: enabled
          ? 'Page views are recorded in Umami from now on.'
          : 'The tracker is removed. Past data stays in Umami.',
      });
    } catch (error) {
      toast.error(enabled ? 'Couldn’t turn analytics on' : 'Couldn’t turn analytics off', {
        description: error instanceof Error ? error.message : 'An unexpected error occurred',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      id="analytics"
      title="Analytics"
      description="Visitor analytics with your Umami. The tracker is added to every page by the web server: no code changes, no redeploy."
      aside={
        <Switch
          aria-label="Analytics"
          checked={settings?.enabled ?? false}
          onCheckedChange={toggle}
          disabled={!settings || saving || (!settings.configured && !settings.enabled)}
        />
      }
    >
      {loadFailed && (
        <p role="alert" className="text-sm text-destructive">
          Couldn’t load analytics settings. Reload the page to try again.
        </p>
      )}
      {!loadFailed && !settings && (
        <div className="h-16 animate-pulse rounded-lg bg-surface-muted/50" />
      )}

      {settings && !settings.configured && (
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

      {settings?.enabled && !settings.enforced && (
        <p className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-[13px] text-amber-700 dark:text-amber-400">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          The production web server adds the tracker. This development instance serves apps
          directly, so nothing is recorded here.
        </p>
      )}

      {settings?.enabled && settings.configured && (
        <AnalyticsStatsView projectId={projectId} dashboardUrl={settings.dashboard_url} />
      )}
    </SettingsSection>
  );
}

function AnalyticsStatsView({
  projectId,
  dashboardUrl,
}: {
  projectId: string;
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
        { label: 'Visitors', value: number.format(stats.visitors) },
        { label: 'Page views', value: number.format(stats.pageviews) },
        {
          label: 'Bounce rate',
          value: stats.visits ? `${Math.round((stats.bounces / stats.visits) * 100)}%` : '—',
        },
        { label: 'Avg. visit', value: visitLength(stats) },
      ]
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilterTabs label="Time range" value={range} onChange={setRange} options={RANGES} />
        {dashboardUrl && (
          <Button asChild variant="outline" size="sm">
            <a href={dashboardUrl} target="_blank" rel="noreferrer">
              Open in Umami <ArrowUpRight />
            </a>
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-[13px] text-destructive">
          Couldn’t load numbers from Umami: {error}
        </p>
      )}

      <dl
        className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-4"
        aria-busy={!stats && !error}
      >
        {(tiles ?? Array.from({ length: 4 }, (_, i) => ({ label: `loading-${i}`, value: '' }))).map(
          (tile) => (
            <div key={tile.label} className="bg-card px-3 py-2.5">
              {tiles ? (
                <>
                  <dt className="text-xs text-muted-foreground">{tile.label}</dt>
                  <dd className="mt-0.5 font-mono text-lg tabular-nums">{tile.value}</dd>
                </>
              ) : (
                <div className="h-11 animate-pulse rounded bg-surface-muted/50" />
              )}
            </div>
          ),
        )}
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
              {stats.top_pages.map((page) => (
                <li key={page.path} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0 truncate font-mono">{page.path}</span>
                  <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                    {number.format(page.views)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
