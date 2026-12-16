'use client';

import Link from 'next/link';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { AnalyticsTiles, RANGES } from '@/components/analytics/analytics-tiles';
import {
  bounceRate,
  formatCount,
  formatSeconds,
  visitSeconds,
} from '@/components/analytics/analytics-numbers';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Panel, PanelHeader } from '@/components/ui/panel';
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
    '7d',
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
                Compared with the previous period. Visitors are counted separately on each site.
              </p>
            </div>
          )}
          <Panel>
            <PanelHeader title={`Websites (${matches.length})`} description="Most visitors first" />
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

function WebsiteRow({ site }: { site: Site }) {
  const { stats, name, domain, dashboard_url } = site;
  const rate = stats && bounceRate(stats);
  return (
    <li className="grid items-center gap-3 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,1fr)_2fr]">
      <div className="min-w-0">
        {dashboard_url ? (
          <a
            href={dashboard_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex max-w-full items-center gap-1 text-sm font-medium hover:underline"
          >
            <span className="truncate">{name}</span>
            <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="sr-only">Open in Umami</span>
          </a>
        ) : (
          <p className="truncate text-sm font-medium">{name}</p>
        )}
        {domain && domain !== name && (
          <p className="truncate text-xs text-muted-foreground">{domain}</p>
        )}
      </div>
      {stats ? (
        <dl className="grid grid-cols-4 gap-1 md:text-right">
          {[
            ['Visitors', formatCount(stats.visitors)],
            ['Views', formatCount(stats.pageviews)],
            ['Bounce', rate === null ? '—' : `${Math.round(rate)}%`],
            ['Avg. visit', formatSeconds(visitSeconds(stats))],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 font-mono text-[13px] tabular-nums sm:text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground md:text-right">Unavailable</p>
      )}
    </li>
  );
}
