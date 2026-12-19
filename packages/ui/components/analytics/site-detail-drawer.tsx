'use client';

import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { AnalyticsMetricItem, AnalyticsRange, AnalyticsStats } from '@/lib/types';
import { api } from '@/lib/api';
import { useQuery } from '@/lib/use-query';
import { cn } from '@/lib/utils';
import { formatCount } from './analytics-numbers';
import { TrafficChart } from './traffic-chart';

type Stats = Omit<AnalyticsStats, 'range' | 'top_pages'>;
type DrawerTab = 'pages' | 'referrers' | 'countries' | 'tech';

const regionNames =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(undefined, { type: 'region' })
    : null;

function countryName(code: string): string {
  const clean = code.trim().toUpperCase();
  if (!clean) return 'Unknown';
  try {
    return regionNames?.of(clean) ?? clean;
  } catch {
    return clean;
  }
}

function BreakdownList({
  items,
  empty,
  formatLabel,
  mono = false,
}: {
  items: AnalyticsMetricItem[];
  empty: string;
  formatLabel?: (name: string) => string;
  mono?: boolean;
}) {
  if (!items.length) {
    return <p className="py-3 text-xs text-muted-foreground">{empty}</p>;
  }
  const max = Math.max(...items.map((item) => item.count), 1);
  return (
    <ul className="divide-y divide-border text-xs">
      {items.map((item) => {
        const label = formatLabel ? formatLabel(item.name) : item.name || 'Direct / none';
        const pct = item.count > 0 ? Math.max((item.count / max) * 100, 3) : 0;
        return (
          <li key={item.name} className="relative flex items-center justify-between gap-3 py-1.5">
            <span
              aria-hidden
              className="absolute inset-y-0.5 left-0 rounded-[3px] bg-foreground/[0.06]"
              style={{ width: `${pct}%` }}
            />
            <span
              title={label}
              className={cn('relative min-w-0 truncate pl-1.5', mono && 'font-mono text-[11.5px]')}
            >
              {label}
            </span>
            <span className="relative shrink-0 pr-1.5 font-mono text-[11.5px] text-muted-foreground tabular-nums">
              {formatCount(item.count)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function SiteDetailDrawer({
  websiteId,
  range,
  stats,
  totalVisitors,
  active,
  dashboardUrl,
}: {
  websiteId: string;
  range: AnalyticsRange;
  stats: Stats | null;
  totalVisitors: number;
  active: number | null | undefined;
  dashboardUrl: string | null;
}) {
  const [tab, setTab] = useState<DrawerTab>('pages');
  const { data, error, isLoading } = useQuery(
    `analytics:site:${websiteId}:${range}`,
    () => api.getAnalyticsSiteDetails(websiteId, range),
    { staleTime: 60000 },
  );

  const share = stats && totalVisitors > 0 ? Math.round((stats.visitors / totalVisitors) * 100) : 0;
  const viewsPerVisit = stats && stats.visits ? (stats.pageviews / stats.visits).toFixed(1) : '—';
  const prevViewsPerVisit =
    stats && stats.previous.visits
      ? (stats.previous.pageviews / stats.previous.visits).toFixed(1)
      : '—';
  const liveCount = data?.active ?? active ?? 0;

  const tabs: { id: DrawerTab; label: string }[] = [
    { id: 'pages', label: 'Pages' },
    { id: 'referrers', label: 'Referrers' },
    { id: 'countries', label: 'Countries' },
    { id: 'tech', label: 'Tech' },
  ];

  return (
    <div className="space-y-4 border-t border-border bg-surface-muted/30 px-4 py-3.5 sm:px-5 sm:pl-[46px]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:flex sm:flex-wrap">
          <div>
            <dt className="text-[11px] text-muted-foreground">Visits</dt>
            <dd className="text-xs font-medium tabular-nums">
              {stats ? formatCount(stats.visits) : '—'}
              {stats && (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {formatCount(stats.previous.visits)} prev
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">Bounces</dt>
            <dd className="text-xs font-medium tabular-nums">
              {stats ? formatCount(stats.bounces) : '—'}
              {stats && (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {formatCount(stats.previous.bounces)} prev
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">Views / visit</dt>
            <dd className="text-xs font-medium tabular-nums">
              {viewsPerVisit}
              {stats && (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {prevViewsPerVisit} prev
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">Share</dt>
            <dd className="text-xs font-medium tabular-nums">{share}%</dd>
          </div>
          {liveCount > 0 && (
            <div>
              <dt className="text-[11px] text-muted-foreground">Active now</dt>
              <dd className="text-xs font-medium text-emerald-700 tabular-nums dark:text-emerald-400">
                {liveCount}
              </dd>
            </div>
          )}
        </dl>

        {dashboardUrl && (
          <a
            href={dashboardUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Open in Umami
            <ArrowUpRight className="size-3.5" />
          </a>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          Could not load detailed analytics: {error.message}
        </p>
      ) : isLoading && !data ? (
        <div className="space-y-2.5">
          <div className="h-24 animate-pulse rounded-md bg-surface-muted/60" />
          <div className="h-20 animate-pulse rounded-md bg-surface-muted/40" />
        </div>
      ) : (
        data && (
          <>
            <TrafficChart
              pageviews={data.series.pageviews}
              sessions={data.series.sessions}
              unit={data.unit}
            />

            <div className="space-y-2">
              <div
                role="tablist"
                aria-label="Breakdown dimension"
                className="flex items-center gap-4 border-b border-border"
              >
                {tabs.map((item) => {
                  const selected = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setTab(item.id)}
                      className={cn(
                        '-mb-px cursor-pointer border-b-2 pb-1.5 text-xs font-medium transition-colors outline-none focus-visible:text-foreground',
                        selected
                          ? 'border-foreground text-foreground'
                          : 'border-transparent text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {tab === 'pages' && (
                <BreakdownList
                  items={data.top_pages.map((p) => ({ name: p.path, count: p.views }))}
                  empty="No page views recorded in this period."
                  mono
                />
              )}

              {tab === 'referrers' && (
                <BreakdownList
                  items={data.referrers}
                  empty="No external referrers recorded."
                  formatLabel={(name) => name || 'Direct / none'}
                />
              )}

              {tab === 'countries' && (
                <BreakdownList
                  items={data.countries}
                  empty="No country data recorded."
                  formatLabel={countryName}
                />
              )}

              {tab === 'tech' && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <h4 className="mb-1 text-[11px] font-medium text-muted-foreground">Devices</h4>
                    <BreakdownList items={data.devices} empty="No data" />
                  </div>
                  <div>
                    <h4 className="mb-1 text-[11px] font-medium text-muted-foreground">Browsers</h4>
                    <BreakdownList items={data.browsers} empty="No data" />
                  </div>
                  <div>
                    <h4 className="mb-1 text-[11px] font-medium text-muted-foreground">OS</h4>
                    <BreakdownList items={data.os} empty="No data" />
                  </div>
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
}
