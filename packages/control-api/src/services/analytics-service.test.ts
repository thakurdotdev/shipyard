import { describe, expect, it } from 'bun:test';

process.env.DATABASE_URL ||= 'postgres://localhost:5432/unused';

const { matchByDomain, normalizeHost, trackerIdsIn } = await import('./analytics-service');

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
