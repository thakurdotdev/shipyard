import type { AnalyticsRange, AnalyticsStats } from '@/lib/types';
import { cn } from '@/lib/utils';
import { bounceRate, Change, formatCount, formatSeconds, visitSeconds } from './analytics-numbers';

export const RANGES: { value: AnalyticsRange; label: string }[] = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
];

export const RANGE_DESCRIPTIONS: Record<AnalyticsRange, string> = {
  '24h': '24 hours',
  '7d': '7 days',
  '30d': '30 days',
};

type Stats = Omit<AnalyticsStats, 'range' | 'top_pages'>;

export const SITE_COLUMNS = ['Visitors', 'Views', 'Bounce', 'Avg. visit'] as const;

function metrics(stats: Stats) {
  const rate = bounceRate(stats);
  const prevRate = bounceRate(stats.previous);
  const avg = visitSeconds(stats);
  const prevAvg = visitSeconds(stats.previous);
  return [
    {
      label: 'Visitors',
      value: formatCount(stats.visitors),
      previousText: `${formatCount(stats.previous.visitors)} prev`,
      current: stats.visitors,
      previous: stats.previous.visitors,
    },
    {
      label: 'Page views',
      value: formatCount(stats.pageviews),
      previousText: `${formatCount(stats.previous.pageviews)} prev`,
      current: stats.pageviews,
      previous: stats.previous.pageviews,
    },
    {
      label: 'Bounce rate',
      value: rate === null ? '—' : `${Math.round(rate)}%`,
      previousText: prevRate === null ? 'No prior visits' : `${Math.round(prevRate)}% prev`,
      current: rate,
      previous: prevRate,
      higherIsBetter: false,
    },
    {
      label: 'Avg. visit',
      value: formatSeconds(avg),
      previousText: prevAvg === null ? 'No prior visits' : `${formatSeconds(prevAvg)} prev`,
      current: avg,
      previous: prevAvg,
    },
  ];
}

export function SiteMetrics({ stats }: { stats: Stats }) {
  return (
    <dl className="grid grid-cols-4 gap-2 md:contents">
      {metrics(stats).map(({ label, value, previousText: _prev, ...change }) => (
        <div key={label} className="min-w-0">
          <dt className="mb-0.5 text-[11px] text-muted-foreground md:hidden">{label}</dt>
          <dd className="flex flex-col items-start gap-0.5 md:flex-row md:items-baseline md:justify-end md:gap-1.5">
            <span className="text-[13px] font-medium tabular-nums">{value}</span>
            <Change
              {...change}
              className="text-[10.5px] leading-4 md:min-w-[36px] md:text-right md:text-[11px]"
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Unified hairline KPI strip shared across the all-sites page and project analytics tab. */
export function AnalyticsTiles({ stats, error }: { stats: Stats | null; error?: string | null }) {
  const tiles = stats ? metrics(stats) : null;

  return (
    <dl
      className="surface-card grid grid-cols-2 overflow-hidden rounded-xl border border-border bg-card lg:grid-cols-4"
      aria-busy={!stats && !error}
    >
      {(
        tiles ??
        Array.from({ length: 4 }, (_, i) => ({
          label: `loading-${i}`,
          value: '',
          previousText: '',
          current: null as number | null,
          previous: null as number | null,
          higherIsBetter: true,
        }))
      ).map((tile, idx) => (
        <div
          key={tile.label}
          className={cn(
            'min-w-0 px-3.5 py-3 sm:px-4 sm:py-3.5',
            idx % 2 === 0 && 'border-r border-border',
            idx < 2 && 'border-b border-border lg:border-b-0',
            idx === 1 && 'lg:border-r lg:border-border',
          )}
        >
          {tiles ? (
            <>
              <dt className="text-xs text-muted-foreground">{tile.label}</dt>
              <dd className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
                <span className="text-xl font-semibold tracking-tight tabular-nums sm:text-[22px]">
                  {tile.value}
                </span>
                <Change
                  current={tile.current}
                  previous={tile.previous}
                  higherIsBetter={tile.higherIsBetter}
                  className="text-[11.5px]"
                />
              </dd>
              <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                {tile.previousText}
              </p>
            </>
          ) : (
            <div className="h-[60px] animate-pulse rounded bg-surface-muted/50" />
          )}
        </div>
      ))}
    </dl>
  );
}
