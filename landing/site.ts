import MarkdownIt from 'markdown-it';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';

const origin = 'https://shipyard.thakur.dev';
const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const repo = 'https://github.com/thakurdotdev/shipyard/blob/main/docs/';
const md = new MarkdownIt({ html: false });
const escape = md.utils.escapeHtml;
const pages = [
  [
    'docs',
    'Introduction',
    'book-open',
    'Getting started',
    'ShipYard documentation',
    'Install ShipYard, deploy a GitHub project and connect your coding agent.',
  ],
  [
    'docs/installation',
    'Installation',
    'download',
    'Getting started',
    'Install ShipYard',
    'Set up a Debian or Ubuntu server, connect GitHub and verify your first deployment.',
  ],
  [
    'docs/deployments',
    'Deployments',
    'rocket',
    'Getting started',
    'Deployments and rollback',
    'Follow a GitHub push through the build queue, inspect failures and restore a retained build.',
  ],
  [
    'docs/domains',
    'Domains and HTTPS',
    'globe',
    'Getting started',
    'Domains and HTTPS',
    'Configure wildcard DNS, connect a custom domain and verify the certificate.',
  ],
  [
    'docs/configuration',
    'Configuration',
    'settings-2',
    'Platform',
    'Configuration',
    'Set platform environment variables, integrations and deployment preferences.',
  ],
  [
    'docs/security',
    'Security',
    'shield-check',
    'Platform',
    'ShipYard security',
    'Isolate deployed code, protect sites with passwords and restrict origin traffic.',
  ],
  [
    'docs/mcp',
    'MCP and agents',
    'bot',
    'Platform',
    'ShipYard MCP',
    'Connect Codex, Claude Code or Cursor to your server with scoped tokens and optional approvals.',
  ],
  [
    'docs/deploy/nextjs',
    'Next.js',
    'nextdotjs',
    'Framework guides',
    'Deploy Next.js',
    'Choose between a Next.js server and a static export on ShipYard.',
  ],
  [
    'docs/deploy/vite',
    'Vite',
    'vite',
    'Framework guides',
    'Deploy Vite',
    'Serve a Vite build with Nginx and choose between SPA and file-based routing.',
  ],
  [
    'docs/deploy/bun',
    'Bun',
    'bun',
    'Framework guides',
    'Deploy a Bun app',
    'Configure a Bun start script, listen on the assigned port and verify the running service.',
  ],
  [
    'docs/deploy/go',
    'Go',
    'go',
    'Framework guides',
    'Deploy a Go app',
    'Build a Go executable from the module root or a cmd directory and check its health.',
  ],
  [
    'docs/compare/coolify',
    'vs Coolify',
    'git-compare',
    'Comparisons',
    'ShipYard vs Coolify',
    'Compare a single-server GitHub workflow with Docker-based deployments across servers.',
  ],
  [
    'docs/compare/dokploy',
    'vs Dokploy',
    'git-compare',
    'Comparisons',
    'ShipYard vs Dokploy',
    'Choose between deploying a GitHub app directly and managing a Compose stack.',
  ],
  [
    'docs/compare/vercel',
    'vs Vercel',
    'git-compare',
    'Comparisons',
    'ShipYard vs Vercel',
    'Compare running your own deployment server with managed production and preview environments.',
  ],
].map(([slug, label, icon, group, title, description]) => ({
  label,
  icon,
  group,
  raw: '/' + (slug === 'docs' ? 'docs/index' : slug) + '.md',
  slug,
  title,
  description,
  url: origin + '/' + slug + '/',
  input: local('./' + slug + '/index.html'),
  source: local('../docs/' + (slug === 'docs' ? 'index' : slug.replace(/^docs\//, '')) + '.md'),
}));
export const guideInputs = [local('./index.html'), ...pages.map((p) => p.input)];
const template = local('./guide.html');
type Page = (typeof pages)[number];
const legacy = pages.filter((p) => /^docs\/(deploy|compare)\//.test(p.slug));

function icon(name: string) {
  const brand = ['nextdotjs', 'vite', 'bun', 'go', 'github'].includes(name);
  const library = brand ? 'simple-icons' : 'lucide-static';
  const svg = readFileSync(local('./node_modules/' + library + '/icons/' + name + '.svg'), 'utf8');
  return svg
    .slice(svg.indexOf('<svg'))
    .replace('<svg', '<svg aria-hidden="true" ' + (brand ? 'fill="currentColor"' : ''))
    .replace(/<title>.*?<\/title>/, '');
}

function markdown(page: Page) {
  // Preserve links within the docs tree. Resolve repository files against GitHub.
  const base = new URL(page.raw.slice('/docs/'.length), repo);
  return readFileSync(page.source, 'utf8').replace(/\]\(([^)\s]+)\)/g, (link, href) => {
    const target = new URL(href, base);
    return target.href.startsWith(repo) ? link : '](' + target.href + ')';
  });
}

function discovery(): Record<string, string> {
  const sources = pages.map((p) => markdown(p));
  const index = pages.map((p, i) => ({
    title: p.title,
    label: p.label,
    path: '/' + p.slug + '/',
    body: sources[i],
  }));
  return {
    ...Object.fromEntries(pages.map((p, i) => [p.raw.slice(1), sources[i]])),
    'docs/search.json': JSON.stringify(index),
    'docs/llms-full.txt': sources
      .map((source, i) =>
        source.replace(
          /\]\(([^):]+\.md)\)/g,
          (_, path) => '](' + new URL(path, origin + pages[i].raw).href + ')',
        ),
      )
      .join('\n---\n\n'),
    ...Object.fromEntries(
      legacy.map((p) => [
        p.slug.slice(5) + '/index.html',
        `<!doctype html><meta charset="utf-8"><link rel="canonical" href="${p.url}"><meta http-equiv="refresh" content="0;url=/${p.slug}/"><a href="/${p.slug}/">${p.title}</a>`,
      ]),
    ),

    'sitemap.xml':
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      [origin + '/', ...pages.map((p) => p.url)]
        .map((url) => '  <url><loc>' + url + '</loc></url>')
        .join('\n') +
      '\n</urlset>\n',
    'docs/llms.txt':
      '# ShipYard\n\n> Open-source deployment platform for GitHub projects on your own Linux server.\n\n## Guides\n\n' +
      pages
        .map((p) => `- [${p.title}](${origin}${p.raw}): ${p.description} (${p.url})`)
        .join('\n') +
      '\n\n[Full documentation](' +
      origin +
      '/docs/llms-full.txt)\n\n## Source\n\n- [GitHub](https://github.com/thakurdotdev/shipyard)\n',
  };
}

function sidebar(page: Page) {
  return [...new Set(pages.map((p) => p.group))]
    .map(
      (group) =>
        `<h2>${group}</h2>` +
        pages
          .filter((p) => p.group === group)
          .map(
            (p) =>
              `<a href="/${p.slug}/" ${p === page ? 'aria-current="page"' : ''}>${icon(p.icon)}${p.label}</a>`,
          )
          .join(''),
    )
    .join('');
}

function pager(page: Page) {
  const i = pages.indexOf(page);
  return [-1, 1]
    .map((step) => {
      const p = pages[i + step];
      if (!p) return '';
      const rel = step < 0 ? 'prev' : 'next';
      return `<a rel="${rel}" href="/${p.slug}/"><small>${step < 0 ? '← Previous' : 'Next →'}</small>${p.label}</a>`;
    })
    .join('');
}

function render(page: Page) {
  const { title, url, description, slug } = page;
  const tokens = md.parse(markdown(page), {});
  const toc: string[] = [];
  for (const [i, token] of tokens.entries()) {
    if (token.type === 'heading_open' && ['h2', 'h3'].includes(token.tag)) {
      const label = tokens[i + 1].content;
      const id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      token.attrSet('id', id);
      if (token.tag === 'h2') toc.push(`<a href="#${id}">${escape(label)}</a>`);
    }
    for (const child of token.children ?? []) {
      const href = child.attrGet('href');
      if (typeof href !== 'string' || child.type !== 'link_open' || /^(https?:|#|\/)/.test(href))
        continue;
      const resolved = new URL(href, pathToFileURL(page.source));
      const target = pages.find((p) => p.source === fileURLToPath(resolved));
      if (!target) throw new Error('Unregistered guide link in ' + page.source + ': ' + href);
      child.attrSet('href', '/' + target.slug + '/' + resolved.hash);
    }
  }
  // The overview lists remain ordinary links in Markdown and become cards in HTML.
  if (slug === 'docs') {
    for (const token of tokens) {
      if (token.type !== 'inline' || token.children?.[0]?.type !== 'link_open') continue;
      const href = token.children[0].attrGet('href');
      const target = pages.find((p) => '/' + p.slug + '/' === href);
      if (!target) throw new Error('Unknown overview link ' + href);
      const [, name, , summary] = token.children;
      token.type = 'html_block';
      token.content = `<a class="doc-card" href="${href}">${icon(target.icon)}<strong>${escape(name.content)}</strong><span>${escape(summary.content)}</span>${icon('arrow-up-right')}</a>`;
    }
  }
  const crumbs = [
    { name: 'ShipYard', item: origin + '/' },
    { name: 'Documentation', item: origin + '/docs/' },
  ];
  if (slug !== 'docs') crumbs.push({ name: title, item: url });
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': slug === 'docs' ? 'CollectionPage' : 'TechArticle',
        name: title,
        headline: title,
        url,
        description,
        about: { '@id': origin + '/#software' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, ...c })),
      },
    ],
  };
  const metadata = `<title>${escape(title)} | ShipYard</title>
 <meta name="description" content="${escape(description)}">
 <link rel="alternate" type="text/markdown" href="${page.raw}">
 <link rel="canonical" href="${url}">
 <meta property="og:type" content="article">
 <meta property="og:url" content="${url}">
 <meta property="og:title" content="${escape(title)}">
 <meta property="og:description" content="${escape(description)}">
 <meta property="og:image" content="${origin}/og.png">
 <meta name="twitter:card" content="summary_large_image">
 <script type="application/ld+json">${JSON.stringify(schema)}</script>`;
  return readFileSync(template, 'utf8')
    .replace('<!-- metadata -->', () => metadata)
    .replace(/<!-- icon:([a-z-]+) -->/g, (_, name) => icon(name))
    .replace(
      '<!-- section -->',
      page.group + ' ' + icon('chevron-right') + ' <span>' + page.label + '</span>',
    )
    .replace('<!-- sidebar -->', () => sidebar(page))
    .replace('<!-- pager -->', () => pager(page))
    .replaceAll('RAW_PATH', page.raw)
    .replace('ARTICLE_CLASS', slug === 'docs' ? 'overview' : 'article')
    .replace('<!-- toc -->', () => toc.join(''))
    .replace('<!-- content -->', () => md.renderer.render(tokens, md.options, {}));
}

export function guides(): Plugin {
  return {
    name: 'shipyard-guides',
    configureServer(server) {
      for (const p of legacy)
        server.middlewares.use('/' + p.slug.slice(5), (_req, res) => {
          res.writeHead(302, { Location: '/' + p.slug + '/' });
          res.end();
        });
      const files = [template, ...pages.map((p) => p.source)];
      server.watcher.add(files);
      server.watcher.on('change', (file) => {
        if (files.includes(file)) server.ws.send({ type: 'full-reload' });
      });
      for (const name of [...Object.keys(discovery()), 'llms.txt'])
        server.middlewares.use('/' + name, (_req, res) => {
          res.setHeader(
            'Content-Type',
            name.endsWith('xml')
              ? 'application/xml'
              : name.endsWith('json')
                ? 'application/json'
                : name.endsWith('md')
                  ? 'text/markdown; charset=utf-8'
                  : 'text/plain; charset=utf-8',
          );
          res.end(discovery()[name === 'llms.txt' ? 'docs/llms.txt' : name]);
        });
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const page = pages.find((p) => p.input === ctx.filename);
        if (page) return render(page);
        if (html.includes('<!-- ShipYard guide -->'))
          throw new Error('Missing guide ' + ctx.filename);
        return html;
      },
    },
    generateBundle() {
      const assets = discovery();
      assets['llms.txt'] = assets['docs/llms.txt'];
      for (const [fileName, source] of Object.entries(assets))
        this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
