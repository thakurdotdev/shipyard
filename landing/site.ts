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
    'ShipYard documentation',
    'Install ShipYard, deploy a GitHub project and connect your coding agent.',
  ],
  [
    'docs/installation',
    'Install ShipYard',
    'Set up a Debian or Ubuntu server, connect GitHub and verify your first deployment.',
  ],
  [
    'docs/deployments',
    'Deployments and rollback',
    'Follow a GitHub push through the build queue, inspect failures and restore a retained build.',
  ],
  [
    'docs/domains',
    'Domains and HTTPS',
    'Configure wildcard DNS, connect a custom domain and verify the certificate.',
  ],
  [
    'docs/security',
    'ShipYard security',
    'Isolate deployed code, protect sites with passwords and restrict origin traffic.',
  ],
  [
    'docs/mcp',
    'ShipYard MCP',
    'Connect Codex, Claude Code or Cursor to your server with scoped tokens and optional approvals.',
  ],
  [
    'deploy/nextjs',
    'Deploy Next.js',
    'Choose between a Next.js server and a static export on ShipYard.',
  ],
  [
    'deploy/vite',
    'Deploy Vite',
    'Serve a Vite build with Nginx and choose between SPA and file-based routing.',
  ],
  [
    'deploy/bun',
    'Deploy a Bun app',
    'Configure a Bun start script, listen on the assigned port and verify the running service.',
  ],
  [
    'deploy/go',
    'Deploy a Go app',
    'Build a Go executable from the module root or a cmd directory and check its health.',
  ],
  [
    'compare/coolify',
    'ShipYard vs Coolify',
    'Compare a single-server GitHub workflow with Docker-based deployments across servers.',
  ],
  [
    'compare/dokploy',
    'ShipYard vs Dokploy',
    'Choose between deploying a GitHub app directly and managing a Compose stack.',
  ],
  [
    'compare/vercel',
    'ShipYard vs Vercel',
    'Compare running your own deployment server with managed production and preview environments.',
  ],
].map(([slug, title, description]) => ({
  slug,
  title,
  description,
  url: origin + '/' + slug + '/',
  input: local('./' + slug + '/index.html'),
  source: local('../docs/' + (slug === 'docs' ? 'index' : slug.replace(/^docs\//, '')) + '.md'),
}));
export const guideInputs = [local('./index.html'), ...pages.map((p) => p.input)];
const template = local('./guide.html');
const discovery = {
  'sitemap.xml':
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [origin + '/', ...pages.map((p) => p.url)]
      .map((url) => '  <url><loc>' + url + '</loc></url>')
      .join('\n') +
    '\n</urlset>\n',
  'llms.txt':
    '# ShipYard\n\n> Open-source deployment platform for GitHub projects on your own Linux server.\n\n## Guides\n\n' +
    pages.map((p) => `- [${p.title}](${p.url}): ${p.description}`).join('\n') +
    '\n\n## Source\n\n- [GitHub](https://github.com/thakurdotdev/shipyard)\n',
};

function render(page: (typeof pages)[number]) {
  const { title, url, description, slug } = page;
  const tokens = md.parse(readFileSync(page.source, 'utf8'), {});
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
      const target = pages.find(
        (p) => p.source === fileURLToPath(new URL(href, pathToFileURL(page.source))),
      );
      child.attrSet('href', target ? '/' + target.slug + '/' : new URL(href, repo).href);
    }
  }
  const section = slug.startsWith('compare/')
    ? 'Comparison'
    : slug.startsWith('deploy/')
      ? 'Framework guide'
      : slug === 'docs'
        ? 'Overview'
        : 'Guide';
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
    .replace('<!-- section -->', section)
    .replace('<!-- toc -->', () => toc.join(''))
    .replace('<!-- content -->', () => md.renderer.render(tokens, md.options, {}));
}

export function guides(): Plugin {
  return {
    name: 'shipyard-guides',
    configureServer(server) {
      const files = [template, ...pages.map((p) => p.source)];
      server.watcher.add(files);
      server.watcher.on('change', (file) => {
        if (files.includes(file)) server.ws.send({ type: 'full-reload' });
      });
      for (const [name, body] of Object.entries(discovery))
        server.middlewares.use('/' + name, (_req, res) => {
          res.setHeader(
            'Content-Type',
            name.endsWith('xml') ? 'application/xml' : 'text/plain; charset=utf-8',
          );
          res.end(body);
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
      for (const [fileName, source] of Object.entries(discovery))
        this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
