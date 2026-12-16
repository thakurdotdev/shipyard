import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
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

/**
 * Change from the previous period, coloured by whether it is good news: more visitors is,
 * a higher bounce rate isn't. Nothing is shown when there is nothing to compare with.
 */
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
  if (current === null || previous === null || !previous) return null;
  const percent = Math.round(((current - previous) / previous) * 100);
  if (!Number.isFinite(percent)) return null;
  if (percent === 0) {
    return <span className={cn('text-xs text-muted-foreground', className)}>no change</span>;
  }
  const up = percent > 0;
  const good = up === higherIsBetter;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 font-mono text-xs tabular-nums',
        good ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
        className,
      )}
      title="Compared with the period before"
    >
      <Icon className="size-3" aria-hidden />
      <span className="sr-only">{up ? 'up' : 'down'} </span>
      {Math.abs(percent)}%
    </span>
  );
}
