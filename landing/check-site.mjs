// Check the actual static export, including links generated from Markdown.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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

// Every Markdown file must be navigable, searchable and available to agents.
const search = JSON.parse(read('/docs/search.json'));
const full = read('/docs/llms-full.txt');
assert.equal(read('/docs/llms.txt'), guides);
assert.equal(search.length, urls.length - 1);
const sources = readdirSync(new URL('../docs/', import.meta.url), { recursive: true }).filter(
  (name) => name.endsWith('.md'),
);
assert.equal(search.length, sources.length);
for (const source of sources) {
  const raw = '/docs/' + source;
  const path = source === 'index.md' ? '/docs/' : raw.replace(/\.md$/, '/');
  const page = read(path + 'index.html');
  const body = read(raw);
  assert(page.includes('type="text/markdown" href="' + raw + '"'), path);
  assert(page.includes('href="' + path + '" aria-current="page"'), path);
  assert(guides.includes(origin + raw), raw);
  assert(full.includes(body.split('\n')[0] + '\n'), raw);
  assert.equal(search.find((g) => g.path === path)?.body, body);
  for (const [, href] of body.matchAll(/\]\(([^):]+\.md)\)/g))
    assert(existsSync(file(new URL(href, origin + raw).pathname)), raw + ' links to ' + href);
  if (/^(deploy|compare)\//.test(source))
    assert(read(path.slice(5) + 'index.html').includes('url=' + path), path);
}
console.log('Checked navigation, search and agent exports for ' + sources.length + ' guides.');
