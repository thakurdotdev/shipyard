import type { AnalyticsStats } from '@/lib/types';
import { cn } from '@/lib/utils';

type Numbers = Omit<AnalyticsStats, 'range' | 'previous' | 'top_pages'>;

export const formatCount = new Intl.NumberFormat(undefined, {
  notation: 'compact',
  maximumFractionDigits: 1,
}).format;

/** Share of visits that saw one page, 0-100; null without visits. */
export function bounceRate(stats: Numbers): number | null {
  return stats.visits ? (stats.bounces / stats.visits) * 100 : null;
}

/** Average visit length in seconds; null without visits. */
export function visitSeconds(stats: Numbers): number | null {
  return stats.visits ? stats.totaltime / stats.visits : null;
}

export function formatSeconds(seconds: number | null): string {
  if (seconds === null) return '—';
  const s = Math.round(seconds);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function percentChange(current: number | null, previous: number | null) {
  if (current === null || previous === null) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}

export function Change({
  current,
  previous,
  higherIsBetter = true,
  className,
}: {
  current: number | null;
  previous: number | null;
  higherIsBetter?: boolean;
  className?: string;
}) {
  const percent = percentChange(current, previous);
  const neutral = percent === null || percent === 0;
  const label = percent === null ? '—' : `${percent > 0 ? '+' : ''}${percent}%`;
  return (
    <span
      className={cn(
        'font-mono text-xs tabular-nums',
        neutral
          ? 'text-muted-foreground'
          : percent > 0 === higherIsBetter
            ? 'text-emerald-700 dark:text-emerald-400'
            : 'text-red-600 dark:text-red-400',
        className,
      )}
      title={percent === null ? 'No comparable baseline' : 'Change from the previous period'}
    >
      {label}
    </span>
  );
}
