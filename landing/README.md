# ShipYard landing page

The public marketing site for ShipYard. A static Vite site with no framework: the page is plain
HTML (so search engines read all of it), and a small script runs the hero's deploy replay, the
theme toggle and the copy button.

It is not part of the `packages/*` workspace, so the platform's own builds and installer ignore it.

```bash
cd landing
bun install
bun run dev       # http://localhost:5173
bun run build     # static files in dist/
```

## Deploy it with ShipYard

Create a project from this repository with:

- **Framework:** Vite
- **Root directory:** `landing`
- **Build command:** `bun run build`

Nginx serves `dist/` directly, with no app process. Push to `main` and it redeploys.

The build also publishes the platform installer at `/install.sh`, read from
`../scripts/install.sh` (see `vite.config.ts`), so
`curl -fsSL https://shipyard.thakur.dev/install.sh | bash` always runs the installer from the
deployed commit.

## Guides and search discovery

The site renders static HTML from the Markdown files in [docs](../docs) at build time.
Add each page to `site.ts` and create a matching `index.html` containing the guide placeholder.
The shared template is `guide.html`. Keep all guide routes under `/docs/`. The registry generates navigation, the sitemap, and the search index at `/docs/search.json`. Each guide exposes its Markdown at the matching `.md` path, starting with `/docs/index.md`. Agents can use `/docs/llms.txt` for discovery or `/docs/llms-full.txt` for the complete text. The build checks every Markdown file against the generated site.

Update the Deploy Engine before deploying the site. The marker `public/shipyard-pages.txt`
and `public/404.html` opt into file-based Vite routing. With a different host, configure
missing routes to return HTTP 404 instead of falling back to the homepage.

After release, verify the domain property in Search Console, submit `/sitemap.xml` and inspect
the homepage and a guide. Check actual search crawler access in Cloudflare logs and review
mobile and desktop Core Web Vitals once field data is available.

## Domain

The site lives at https://shipyard.thakur.dev. The canonical link, social preview tags,
structured data, `site.ts` and `public/robots.txt` all name that URL, so update
them together if it moves.

`public/og.png` is a 1200x630 capture of the hero. Retake it after changing the hero.
