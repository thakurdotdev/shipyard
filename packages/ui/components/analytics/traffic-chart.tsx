'use client';

import { useState } from 'react';
import type { AnalyticsSeriesPoint } from '@/lib/types';
import { formatCount } from './analytics-numbers';

function formatTick(iso: string, unit: 'hour' | 'day') {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return unit === 'hour'
    ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)
    : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}

/** Minimal hairline bar chart for page views and sessions over the selected window. */
export function TrafficChart({
  pageviews,
  sessions,
  unit,
}: {
  pageviews: AnalyticsSeriesPoint[];
  sessions: AnalyticsSeriesPoint[];
  unit: 'hour' | 'day';
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!pageviews.length && !sessions.length) {
    return (
      <p className="py-4 text-center text-xs text-muted-foreground">
        No time-series data for this period.
      </p>
    );
  }

  const sessionMap = new Map(sessions.map((pt) => [pt.x, pt.y]));
  const points = (pageviews.length ? pageviews : sessions).map((pt) => ({
    x: pt.x,
    views: pageviews.length ? pt.y : 0,
    visits: sessionMap.get(pt.x) ?? 0,
  }));

  const maxVal = Math.max(...points.map((p) => Math.max(p.views, p.visits)), 1);
  const active = hoverIdx !== null ? points[hoverIdx] : null;
  const firstLabel = formatTick(points[0].x, unit);
  const lastLabel = formatTick(points[points.length - 1].x, unit);

  return (
    <div className="space-y-1.5">
      <div className="flex min-h-4 items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {active
            ? formatTick(active.x, unit)
            : unit === 'hour'
              ? 'Hourly traffic'
              : 'Daily traffic'}
        </span>
        {active ? (
          <span className="font-mono text-foreground tabular-nums">
            {formatCount(active.views)} views · {formatCount(active.visits)} visits
          </span>
        ) : (
          <span className="tabular-nums">Peak {formatCount(maxVal)} views</span>
        )}
      </div>
      <div
        className="flex h-20 items-end gap-[3px] rounded-md border border-border bg-card px-2 pt-2.5 pb-1.5"
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label="Page views over time"
      >
        {points.map((pt, idx) => {
          const heightPct = pt.views > 0 ? Math.max((pt.views / maxVal) * 100, 6) : 0;
          const isHovered = hoverIdx === idx;
          return (
            <div
              key={pt.x}
              onMouseEnter={() => setHoverIdx(idx)}
              onFocus={() => setHoverIdx(idx)}
              tabIndex={0}
              className="group flex h-full min-w-0 flex-1 items-end outline-none"
              title={`${formatTick(pt.x, unit)}: ${pt.views} views, ${pt.visits} visits`}
            >
              <div
                className={
                  pt.views > 0
                    ? `w-full rounded-[2px] transition-colors ${isHovered ? 'bg-foreground' : 'bg-foreground/30 group-hover:bg-foreground'}`
                    : 'h-[2px] w-full rounded-full bg-border'
                }
                style={pt.views > 0 ? { height: `${heightPct}%` } : undefined}
              />
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-[10.5px] text-muted-foreground tabular-nums">
        <span>{firstLabel}</span>
        <span>{lastLabel}</span>
      </div>
    </div>
  );
}
