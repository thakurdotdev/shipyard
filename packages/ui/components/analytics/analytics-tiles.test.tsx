import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { SiteMetrics } from './analytics-tiles';
import { percentChange } from './analytics-numbers';

it('shows signed changes for each site and treats lower bounce as an improvement', () => {
  const html = renderToStaticMarkup(
    <SiteMetrics
      stats={{
        visitors: 15,
        pageviews: 30,
        visits: 20,
        bounces: 4,
        totaltime: 600,
        previous: { visitors: 10, pageviews: 40, visits: 20, bounces: 8, totaltime: 400 },
      }}
    />,
  );
  expect(html.match(/>[+-]\d+%</g)).toEqual(['>+50%<', '>-25%<', '>-50%<', '>+50%<']);
  expect(html).toMatch(/text-emerald[^>]*>-50%</);
  expect(html).toMatch(/text-red[^>]*>-25%</);
});

it('distinguishes unchanged values from unavailable comparisons', () => {
  expect(percentChange(0, 0)).toBe(0);
  expect(percentChange(0, 2)).toBe(-100);
  expect(percentChange(5, 0)).toBeNull();
  expect(percentChange(null, 1)).toBeNull();
  expect(percentChange(1, null)).toBeNull();
});
