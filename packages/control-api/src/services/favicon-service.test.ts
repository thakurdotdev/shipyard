import { describe, expect, it } from 'bun:test';
import { decodeDataImage, FaviconService, pickIconHrefs } from './favicon-service';

describe('FaviconService helpers', () => {
  it('prefers SVG and PNG icons over generic ico links and supports both quote styles', () => {
    const html = `
      <link rel="icon" href="/favicon.ico" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      <link rel='icon' type='image/svg+xml' href='/icon.svg' />
      <link rel="stylesheet" href="/app.css" />
    `;
    expect(pickIconHrefs(html)).toEqual(['/icon.svg', '/apple-touch-icon.png', '/favicon.ico']);
  });

  it('decodes inline data image URLs and rejects non-images', () => {
    const svg = decodeDataImage(
      'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E',
    );
    expect(svg?.contentType).toBe('image/svg+xml');
    expect(new TextDecoder().decode(svg?.body)).toContain('<svg');
    expect(decodeDataImage('data:text/html,<script>alert(1)</script>')).toBeNull();
  });

  it('only allows explicitly registered hosts', async () => {
    FaviconService._resetForTests();
    FaviconService.allowHosts(['https://www.example.com/path']);
    expect(FaviconService.isAllowed('example.com')).toBe('example.com');
    expect(FaviconService.isAllowed('127.0.0.1')).toBeNull();
    expect(await FaviconService.get('127.0.0.1')).toBeNull();
  });
});
