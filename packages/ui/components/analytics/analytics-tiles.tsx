import type { AnalyticsRange, AnalyticsStats } from '@/lib/types';
import { bounceRate, Change, formatCount, formatSeconds, visitSeconds } from './analytics-numbers';

export const RANGES: { value: AnalyticsRange; label: string }[] = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

export function AnalyticsTiles({
  stats,
  error,
}: {
  stats: Omit<AnalyticsStats, 'range' | 'top_pages'> | null;
  error?: string | null;
}) {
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
              <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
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
  );
}
