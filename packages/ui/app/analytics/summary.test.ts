import { expect, it } from 'bun:test';
import { summarize, type Site } from './summary';

const previous = { visitors: 2, pageviews: 5, visits: 4, bounces: 2, totaltime: 60 };
const blog: Site = {
  id: 'a',
  name: 'Writing',
  domain: 'blog.example.com',
  dashboard_url: null,
  stats: { ...previous, previous },
};
const shop: Site = {
  ...blog,
  id: 'b',
  name: 'Shop',
  domain: null,
  stats: { visitors: 5, pageviews: 12, visits: 6, bounces: 1, totaltime: 240, previous },
};
const unavailable = { ...blog, id: 'c', stats: null };

it('ranks sites and sums both periods without treating missing data as zero', () => {
  const { total, matches, missing } = summarize([blog, unavailable, shop], '');
  expect(matches).toEqual([shop, blog, unavailable]);
  expect(missing).toBe(1);
  expect(total).toEqual({
    visitors: 7,
    pageviews: 17,
    visits: 10,
    bounces: 3,
    totaltime: 300,
    previous: { visitors: 4, pageviews: 10, visits: 8, bounces: 4, totaltime: 120 },
  });
  expect(summarize([unavailable], '').total).toBeNull();
});

it('filters the totals and rows together by name or domain', () => {
  expect(summarize([blog, shop], ' BLOG. ').total).toEqual(blog.stats);
  expect(summarize([blog, shop], 'shop').matches).toEqual([shop]);
  expect(summarize([blog, shop], 'missing').total).toBeNull();
});
