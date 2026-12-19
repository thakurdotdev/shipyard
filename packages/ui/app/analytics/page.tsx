'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import {
  AnalyticsTiles,
  RANGE_DESCRIPTIONS,
  RANGES,
  SiteMetrics,
} from '@/components/analytics/analytics-tiles';
import { bounceRate, visitSeconds } from '@/components/analytics/analytics-numbers';
import { SiteDetailDrawer } from '@/components/analytics/site-detail-drawer';
import { SiteFavicon } from '@/components/analytics/site-favicon';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Panel } from '@/components/ui/panel';
import { SearchField } from '@/components/ui/search-field';
import { api } from '@/lib/api';
import type { AnalyticsRange } from '@/lib/types';
import { usePageTitle } from '@/lib/use-page-title';
import { useQuery } from '@/lib/use-query';
import { useUrlState } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';
import { summarize, type Site } from './summary';

type SortKey = 'visitors' | 'pageviews' | 'bounce' | 'duration';

const SORT_COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'visitors', label: 'Visitors' },
  { key: 'pageviews', label: 'Views' },
  { key: 'bounce', label: 'Bounce' },
  { key: 'duration', label: 'Avg. visit' },
];

function sortMetric(site: Site, key: SortKey): number {
  const stats = site.stats;
  if (!stats) return -1;
  if (key === 'visitors') return stats.visitors;
  if (key === 'pageviews') return stats.pageviews;
  if (key === 'bounce') return bounceRate(stats) ?? -1;
  return visitSeconds(stats) ?? -1;
}

function isQuiet(site: Site): boolean {
  return !!site.stats && site.stats.visitors === 0 && site.stats.pageviews === 0;
}

const rowGrid =
  'md:grid md:grid-cols-[minmax(0,1.85fr)_minmax(76px,0.78fr)_minmax(78px,0.82fr)_minmax(76px,0.78fr)_minmax(96px,0.96fr)] md:items-center md:gap-x-3';

export default function AnalyticsPage() {
  usePageTitle('Analytics');
  const [range, setRange] = useUrlState<AnalyticsRange>(
    'range',
    '24h',
    RANGES.map((r) => r.value),
  );
  const [query, setQuery] = useUrlState('q', '');
  const [sort, setSort] = useState<SortKey>('visitors');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [showQuiet, setShowQuiet] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data, error, refresh, isValidating } = useQuery(
    `analytics:summary:${range}`,
    () => api.getAnalyticsSummary(range),
    { staleTime: 60000 },
  );

  const { matches, missing, total } = useMemo(
    () => summarize(data?.sites ?? [], query),
    [data?.sites, query],
  );

  const liveTotal = useMemo(
    () => matches.reduce((sum, site) => sum + (site.active ?? 0), 0),
    [matches],
  );

  const hasQuery = query.trim().length > 0;

  const { activeSites, quietSites } = useMemo(() => {
    const active: Site[] = [];
    const quiet: Site[] = [];
    for (const site of matches) {
      if (isQuiet(site)) quiet.push(site);
      else active.push(site);
    }
    active.sort((a, b) => {
      const diff = sortMetric(b, sort) - sortMetric(a, sort);
      return dir === 'desc' ? diff : -diff;
    });
    return { activeSites: active, quietSites: quiet };
  }, [matches, sort, dir]);

  const visibleSites = showQuiet || hasQuery ? [...activeSites, ...quietSites] : activeSites;

  const handleSort = (key: SortKey) => {
    if (sort === key) {
      setDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSort(key);
      setDir('desc');
    }
  };

  return (
    <div className="page-width space-y-4 pt-7 pb-16 sm:pt-10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="page-heading">Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Traffic across your Umami websites
            {liveTotal > 0 && (
              <span className="ml-2 text-emerald-700 tabular-nums dark:text-emerald-400">
                · {liveTotal} active now
              </span>
            )}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          aria-label="Refresh analytics"
          disabled={isValidating}
          onClick={() => void refresh()}
        >
          <RefreshCw className={isValidating ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      </div>

      {data?.configured !== false && (
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <FilterTabs
            className="w-fit"
            label="Time range"
            value={range}
            onChange={(next) => {
              setRange(next);
              setOpenId(null);
            }}
            options={RANGES}
          />
          <SearchField
            className="sm:w-60"
            label="Search websites"
            placeholder="Search websites…"
            value={query}
            onChange={setQuery}
          />
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}. {data ? 'Showing the last available data.' : 'Refresh to try again.'}
        </p>
      )}

      {!data ? (
        !error && (
          <div
            aria-label="Loading analytics"
            role="status"
            className="h-56 animate-pulse rounded-xl border border-border bg-card"
          />
        )
      ) : !data.configured ? (
        <Panel>
          <EmptyState
            title="Connect Umami"
            description="Add your Umami account in Settings to see traffic across all your sites."
            action={
              <Button asChild size="sm">
                <Link href="/settings">Open settings</Link>
              </Button>
            }
          />
        </Panel>
      ) : !matches.length ? (
        <Panel>
          {data.sites.length ? (
            <EmptyState
              title="No matching websites"
              action={
                <Button size="sm" variant="outline" onClick={() => setQuery('')}>
                  Clear search
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No websites yet"
              description="Websites added to Umami will appear here."
            />
          )}
        </Panel>
      ) : (
        <>
          {missing > 0 && (
            <p role="status" className="text-xs text-muted-foreground">
              Umami data is unavailable for {missing} of {matches.length} sites.{' '}
              {total && 'Totals exclude those sites.'}
            </p>
          )}

          {total && <AnalyticsTiles stats={total} />}

          <Panel>
            <div
              className={cn(
                rowGrid,
                'flex h-9 items-center justify-between border-b border-border px-4 text-xs text-muted-foreground sm:px-5',
              )}
            >
              <div className="flex items-center gap-1.5 font-medium">
                <span>Website</span>
                <span className="font-normal opacity-75 tabular-nums">({matches.length})</span>
              </div>
              {SORT_COLUMNS.map((col) => {
                const active = sort === col.key;
                return (
                  <button
                    key={col.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSort(col.key)}
                    className={cn(
                      'hidden cursor-pointer items-center justify-end gap-1 font-medium whitespace-nowrap transition-colors outline-none hover:text-foreground focus-visible:text-foreground md:inline-flex',
                      active ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    <span>{col.label}</span>
                    {active && (
                      <span aria-hidden className="text-[9px] leading-none">
                        {dir === 'desc' ? '▼' : '▲'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {visibleSites.length === 0 ? (
              <p className="px-4 py-7 text-center text-xs text-muted-foreground sm:px-5">
                No traffic recorded in the last {RANGE_DESCRIPTIONS[range]}.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {visibleSites.map((site) => {
                  const quiet = isQuiet(site);
                  const open = openId === site.id;
                  return (
                    <li key={site.id} className={cn(quiet && 'opacity-65 hover:opacity-100')}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenId((prev) => (prev === site.id ? null : site.id))}
                        className={cn(
                          rowGrid,
                          'flex w-full cursor-pointer flex-col gap-2 px-4 py-3 text-left transition-colors outline-none hover:bg-accent/45 focus-visible:bg-accent/45 sm:px-5 md:min-h-12 md:py-2.5',
                          open && 'bg-accent/35',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <SiteFavicon domain={site.domain} name={site.name} />
                          <div className="flex min-w-0 flex-1 items-baseline gap-2">
                            <span className="shrink-0 text-[13px] font-medium text-foreground">
                              {site.name}
                            </span>
                            {site.domain && site.domain !== site.name && (
                              <span
                                title={site.domain}
                                className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
                              >
                                {site.domain}
                              </span>
                            )}
                            {(site.active ?? 0) > 0 && (
                              <span className="shrink-0 text-[11px] text-emerald-700 tabular-nums dark:text-emerald-400">
                                {site.active} live
                              </span>
                            )}
                          </div>
                        </div>
                        {site.stats ? (
                          <SiteMetrics stats={site.stats} />
                        ) : (
                          <p className="text-xs text-muted-foreground md:col-span-4 md:text-right">
                            Unavailable
                          </p>
                        )}
                      </button>

                      {open && (
                        <SiteDetailDrawer
                          websiteId={site.id}
                          range={range}
                          stats={site.stats}
                          totalVisitors={total?.visitors ?? 0}
                          active={site.active}
                          dashboardUrl={site.dashboard_url}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {quietSites.length > 0 && !hasQuery && (
              <button
                type="button"
                onClick={() => setShowQuiet((prev) => !prev)}
                className="flex h-10 w-full cursor-pointer items-center justify-between border-t border-border px-4 text-xs text-muted-foreground transition-colors hover:bg-accent/40 hover:text-foreground sm:px-5"
              >
                <span>
                  {showQuiet
                    ? `${quietSites.length} with no traffic in ${range}`
                    : `${quietSites.length} ${quietSites.length === 1 ? 'website' : 'websites'} with no traffic in ${range}`}
                </span>
                <span className="font-medium text-foreground">{showQuiet ? 'Hide' : 'Show'}</span>
              </button>
            )}
          </Panel>

          <p className="px-0.5 text-xs text-muted-foreground">
            Changes vs. previous {RANGE_DESCRIPTIONS[range]}. Visitors are counted per site. Click
            any row for traffic trends, pages, referrers, countries, and tech.
          </p>
        </>
      )}
    </div>
  );
}
