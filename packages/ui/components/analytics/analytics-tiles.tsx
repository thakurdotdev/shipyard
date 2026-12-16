import type { AnalyticsRange, AnalyticsStats } from '@/lib/types';
import { bounceRate, Change, formatCount, formatSeconds, visitSeconds } from './analytics-numbers';

export const RANGES: { value: AnalyticsRange; label: string }[] = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

type Stats = Omit<AnalyticsStats, 'range' | 'top_pages'>;

export const SITE_COLUMNS = ['Visitors', 'Views', 'Bounce', 'Avg. visit'] as const;

function metrics(stats: Stats) {
  const rate = bounceRate(stats);
  return [
    {
      label: 'Visitors',
      value: formatCount(stats.visitors),
      current: stats.visitors,
      previous: stats.previous.visitors,
    },
    {
      label: 'Page views',
      value: formatCount(stats.pageviews),
      current: stats.pageviews,
      previous: stats.previous.pageviews,
    },
    {
      label: 'Bounce rate',
      value: rate === null ? '—' : `${Math.round(rate)}%`,
      current: rate,
      previous: bounceRate(stats.previous),
      higherIsBetter: false,
    },
    {
      label: 'Avg. visit',
      value: formatSeconds(visitSeconds(stats)),
      current: visitSeconds(stats),
      previous: visitSeconds(stats.previous),
    },
  ];
}

export function SiteMetrics({ stats }: { stats: Stats }) {
  return (
    <dl className="grid grid-cols-4 gap-1 md:text-right">
      {metrics(stats).map(({ label, value, ...change }) => (
        <div key={label}>
          <dt className="sr-only">{label}</dt>
          <dd className="flex flex-col items-start md:items-end">
            <span className="text-sm font-medium tabular-nums">{value}</span>
            <Change {...change} className="text-[11px] leading-4" />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AnalyticsTiles({ stats, error }: { stats: Stats | null; error?: string | null }) {
  const tiles = stats
    ? metrics(stats).map(({ label, value, ...change }) => ({
        label,
        value,
        change: <Change {...change} />,
      }))
    : null;

  return (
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
        <div key={tile.label} className="bg-card px-3 py-3 sm:px-4">
          {tiles ? (
            <>
              <dt className="text-xs text-muted-foreground">{tile.label}</dt>
              <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span className="text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">
                  {tile.value}
                </span>
                {tile.change}
              </dd>
            </>
          ) : (
            <div className="h-14 animate-pulse rounded bg-surface-muted/50" />
          )}
        </div>
      ))}
    </dl>
  );
}
