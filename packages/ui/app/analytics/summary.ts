import type { AnalyticsStats, AnalyticsSummary } from '@/lib/types';

export type Site = AnalyticsSummary['sites'][number];
type Counts = AnalyticsStats['previous'];

function emptyCounts(): Counts {
  return { visitors: 0, pageviews: 0, visits: 0, bounces: 0, totaltime: 0 };
}

function add(total: Counts, counts: Counts) {
  total.visitors += counts.visitors;
  total.pageviews += counts.pageviews;
  total.visits += counts.visits;
  total.bounces += counts.bounces;
  total.totaltime += counts.totaltime;
}

export function summarize(sites: Site[], search: string) {
  const query = search.trim().toLowerCase();
  const matches = sites
    .filter((site) =>
      [site.name, site.domain].some((value) => value?.toLowerCase().includes(query)),
    )
    .sort((a, b) => (b.stats?.visitors ?? -1) - (a.stats?.visitors ?? -1));
  const total = { ...emptyCounts(), previous: emptyCounts() };
  let missing = 0;
  for (const { stats } of matches) {
    if (!stats) {
      missing++;
      continue;
    }
    // Derive rates from the combined visit counts so busy sites carry their share.
    add(total, stats);
    add(total.previous, stats.previous);
  }
  return { matches, missing, total: missing === matches.length ? null : total };
}
