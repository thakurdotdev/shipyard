'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Panel, PanelHeader } from '@/components/ui/panel';
import { api } from '@/lib/api';
import type { AnalyticsStats } from '@/lib/types';
import { Change, formatCount } from '@/components/analytics/analytics-numbers';

/** Last week's visitors at a glance, for projects linked to Umami. */
export function AnalyticsPanel({ projectId }: { projectId: string }) {
  const [stats, setStats] = useState<AnalyticsStats | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getAnalyticsStats(projectId, '7d')
      .then((data) => !cancelled && setStats(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const href = `/projects/${projectId}?tab=analytics`;

  return (
    <Panel>
      <PanelHeader
        title="Analytics"
        description="Last 7 days"
        actions={
          <Link
            href={href}
            scroll={false}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Details
          </Link>
        }
      />
      <div className="px-4 py-4 sm:px-5">
        {failed ? (
          <p className="text-sm text-muted-foreground">Couldn’t reach Umami.</p>
        ) : !stats ? (
          <div className="h-12 animate-pulse rounded-md bg-surface-muted" />
        ) : (
          <dl className="grid grid-cols-2 gap-4">
            {[
              { label: 'Visitors', value: stats.visitors, previous: stats.previous.visitors },
              { label: 'Page views', value: stats.pageviews, previous: stats.previous.pageviews },
            ].map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                <dd className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-lg tabular-nums">{formatCount(item.value)}</span>
                  <Change current={item.value} previous={item.previous} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </Panel>
  );
}
