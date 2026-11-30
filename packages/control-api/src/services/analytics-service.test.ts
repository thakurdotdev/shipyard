import { describe, expect, it } from 'bun:test';

process.env.DATABASE_URL ||= 'postgres://localhost:5432/unused';

const { matchByDomain, normalizeHost, scriptUrlsIn, trackerIdsIn, trackerIdsInScript } =
  await import('./analytics-service');

const ID = '3f1c2a5e-9b7d-4c1e-8f2a-6d5b4c3a2b1c';
const OTHER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

describe('normalizeHost', () => {
  it('treats scheme, www, port, path and case as the same site', () => {
    for (const value of [
      'example.com',
      'https://www.Example.com/',
      'http://example.com:8080/blog?x=1',
      'EXAMPLE.COM.',
    ]) {
      expect(normalizeHost(value)).toBe('example.com');
    }
    expect(normalizeHost('app.example.com')).toBe('app.example.com');
    expect(normalizeHost('')).toBeNull();
    expect(normalizeHost(null)).toBeNull();
  });
});

describe('matchByDomain', () => {
  const site = (id: string, domain: string | null) => ({ id, name: id, domain });

  it('links only an unambiguous match', () => {
    const websites = [site(ID, 'https://www.example.com'), site(OTHER, 'other.com')];
    expect(matchByDomain(websites, 'example.com')?.id).toBe(ID);
    expect(matchByDomain(websites, 'nothing.com')).toBeNull();
    expect(matchByDomain([...websites, site('dup', 'example.com')], 'example.com')).toBeNull();
    expect(matchByDomain(websites, null)).toBeNull();
  });
});

describe('trackerIdsIn', () => {
  it('finds the tracker as an HTML attribute, in any quoting', () => {
    expect(
      trackerIdsIn(
        `<script defer src="https://u.example/script.js" data-website-id="${ID}"></script>` +
          `<script data-website-id='${OTHER.toUpperCase()}' src=x></script>` +
          `<script data-website-id=${ID}></script>`,
      ),
    ).toEqual([ID, OTHER, ID]);
  });

  it('finds it in a serialized Next.js payload', () => {
    expect(trackerIdsIn(`["$","script",null,{"data-website-id":"${ID}","src":"x"}]`)).toEqual([ID]);
    expect(trackerIdsIn(`self.__next_f.push([1,"{\\"data-website-id\\":\\"${ID}\\"}"])`)).toEqual([
      ID,
    ]);
  });

  it('ignores pages without Umami', () => {
    expect(trackerIdsIn('<html><head></head></html>')).toEqual([]);
    expect(trackerIdsIn('data-website-id="not-a-uuid"')).toEqual([]);
  });
});

describe('trackerIdsInScript', () => {
  it('finds a tracker an SPA bundle adds at run time', () => {
    // As built by syncvibe's Vite bundle.
    const js = `{const t=document.createElement("script");t.defer=!0,t.src="https://analytics.example/script.js",t.setAttribute("data-website-id","${ID}"),document.head.appendChild(t)}`;
    expect(trackerIdsInScript(js)).toEqual([ID]);
    expect(trackerIdsInScript(`s.dataset.websiteId = '${OTHER}';`)).toEqual([OTHER]);
    expect(trackerIdsInScript(`const id = "${ID}";`)).toEqual([]);
  });
});

describe('scriptUrlsIn', () => {
  it('lists the page’s own scripts, resolved and without duplicates', () => {
    const html = `
      <script type="module" crossorigin src="/assets/index-Ab12.js"></script>
      <script src=chunk.js></script>
      <script src="https://cdn.example.com/lib.js"></script>
      <script defer src="https://site.example.com/assets/index-Ab12.js"></script>
      <script>inline()</script>`;
    expect(scriptUrlsIn(html, 'https://site.example.com/')).toEqual([
      'https://site.example.com/assets/index-Ab12.js',
      'https://site.example.com/chunk.js',
    ]);
  });
});
