// Check the actual static export, including links generated from Markdown.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const origin = 'https://shipyard.thakur.dev';
const file = (path) => new URL('./dist' + path, import.meta.url);
const read = (path) => readFileSync(file(path), 'utf8');
const urls = [...read('/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const guides = read('/llms.txt');
const titles = new Set();
const descriptions = new Set();
assert(urls.includes(origin + '/') && urls.includes(origin + '/docs/mcp/'));
for (const url of urls) {
  const { pathname } = new URL(url);
  const page = read(pathname + 'index.html');
  assert(page.includes(`rel="canonical" href="${url}"`), url);
  assert(!page.includes('content="noindex"'), url);
  assert.equal(page.match(/<h1\b/g)?.length, 1, url);
  if (pathname !== '/') assert(guides.includes(url), url);
  titles.add(page.match(/<title>([^<]+)<\/title>/)[1]);
  descriptions.add(page.match(/name="description"\s+content="([^"]+)"/)[1]);
  JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  for (const [, href] of page.matchAll(/(?:href|src)="([/#][^"]*)"/g)) {
    const target = new URL(href, url);
    const path = target.pathname.endsWith('/') ? target.pathname + 'index.html' : target.pathname;
    assert(existsSync(file(path)), `${url} links to missing ${href}`);
    if (target.hash)
      assert(
        read(path).includes(`id="${target.hash.slice(1)}"`),
        `${url} links to missing ${href}`,
      );
  }
}
assert.equal(titles.size, urls.length);
assert.equal(descriptions.size, urls.length);
assert(read('/404.html').includes('noindex'));
assert(existsSync(file('/shipyard-pages.txt')));
console.log(`Checked ${urls.length} pages for metadata, discovery and local links.`);
