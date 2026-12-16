'use client';

import Link from 'next/link';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import {
  AnalyticsTiles,
  RANGES,
  SITE_COLUMNS,
  SiteMetrics,
} from '@/components/analytics/analytics-tiles';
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
import { summarize, type Site } from './summary';

export default function AnalyticsPage() {
  usePageTitle('Analytics');
  const [range, setRange] = useUrlState<AnalyticsRange>(
    'range',
    '24h',
    RANGES.map((r) => r.value),
  );
  const [query, setQuery] = useUrlState('q', '');
  const { data, error, refresh, isValidating } = useQuery(
    `analytics:summary:${range}`,
    () => api.getAnalyticsSummary(range),
    { staleTime: 60000 },
  );
  const { matches, missing, total } = summarize(data?.sites ?? [], query);

  return (
    <div className="page-width space-y-5 pt-7 pb-16 sm:pt-10">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="page-heading">Analytics</h1>
          <p className="mt-1 text-sm text-muted-foreground">Traffic across your Umami websites</p>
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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <FilterTabs
            className="w-fit"
            label="Time range"
            value={range}
            onChange={setRange}
            options={RANGES}
          />
          <SearchField
            className="sm:w-64"
            label="Search websites"
            placeholder="Search by site or domain"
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
            <p role="status" className="text-sm text-muted-foreground">
              Umami data is unavailable for {missing} of {matches.length} sites.{' '}
              {total && 'Totals exclude those sites.'} Refresh to retry.
            </p>
          )}
          {total && (
            <div className="space-y-2">
              <AnalyticsTiles stats={total} />
              <p className="text-xs leading-5 text-muted-foreground">
                Changes vs. the previous {RANGES.find((option) => option.value === range)?.label}.
                Visitors are counted per site.
              </p>
            </div>
          )}
          <Panel className="overflow-visible">
            <div className="flex items-center justify-between px-4 py-3 sm:px-5">
              <h2 className="text-sm font-medium">Websites ({matches.length})</h2>
              <span className="text-xs text-muted-foreground">Most visitors first</span>
            </div>
            <div
              aria-hidden
              className={`${rowLayout} sticky top-[calc(4rem+env(safe-area-inset-top))] z-10 border-y border-border bg-card py-2 text-xs font-medium text-muted-foreground`}
            >
              <span className="hidden md:block">Site</span>
              <div className="grid grid-cols-4 gap-1 md:text-right">
                {SITE_COLUMNS.map((label) => (
                  <span key={label}>{label}</span>
                ))}
              </div>
            </div>
            <ul className="divide-y divide-border">
              {matches.map((site) => (
                <WebsiteRow key={site.id} site={site} />
              ))}
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}

const rowLayout = 'grid items-center gap-x-4 px-4 sm:px-5 md:grid-cols-[minmax(0,2fr)_3fr]';

function WebsiteRow({ site }: { site: Site }) {
  const { stats, name, domain, dashboard_url } = site;
  return (
    <li className={`${rowLayout} gap-y-1.5 py-3`}>
      <div className="flex min-w-0 items-baseline gap-2">
        {dashboard_url ? (
          <a
            href={dashboard_url}
            target="_blank"
            rel="noreferrer"
            title={name}
            className="inline-flex min-w-0 shrink-0 max-w-[65%] items-center gap-1 text-sm font-medium hover:underline"
          >
            <span className="truncate">{name}</span>
            <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="sr-only">Open in Umami</span>
          </a>
        ) : (
          <span className="truncate text-sm font-medium">{name}</span>
        )}
        {domain && domain !== name && (
          <span title={domain} className="truncate text-xs text-muted-foreground">
            {domain}
          </span>
        )}
      </div>
      {stats ? (
        <SiteMetrics stats={stats} />
      ) : (
        <p className="text-sm text-muted-foreground md:text-right">Unavailable</p>
      )}
    </li>
  );
}
