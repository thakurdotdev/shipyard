import { describe, expect, test } from 'bun:test';

process.env.DATABASE_URL ||= 'postgres://localhost:5432/unused';
const { LogService, normalizeMessage, MAX_LINE_CHARS } = await import('./log-service');

const id = '6f1c2b1e-7a52-4c55-9b0c-2f0c4b5d9a10';

describe('parseBatch', () => {
  test('accepts named lines and defaults an unknown level to info', () => {
    expect(
      LogService.parseBatch({
        lines: [{ id, level: 'bogus', message: 'hi', at: '2026-12-01T00:00:00.000Z' }],
      }),
    ).toEqual([{ id, level: 'info', message: 'hi', at: '2026-12-01T00:00:00.000Z' }]);
  });

  test('refuses lines without an id or message', () => {
    expect(LogService.parseBatch({ lines: [{ message: 'x' }] })).toBeString();
    expect(LogService.parseBatch({ lines: [{ id: 'not-a-uuid', message: 'x' }] })).toBeString();
    expect(LogService.parseBatch({ lines: [{ id }] })).toBeString();
    expect(LogService.parseBatch({ logs: 'x' })).toBeString();
  });
});

describe('normalizeMessage', () => {
  test('ends every line with a newline', () => {
    expect(normalizeMessage('Container started')).toBe('Container started\n');
    expect(normalizeMessage('done\n')).toBe('done\n');
  });

  test('cuts a line that is too long', () => {
    const cut = normalizeMessage('x'.repeat(MAX_LINE_CHARS + 10));
    expect(cut.length).toBeLessThan(MAX_LINE_CHARS + 20);
    expect(cut).toEndWith('…[cut]\n');
  });
});
