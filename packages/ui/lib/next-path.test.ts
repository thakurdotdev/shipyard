import { describe, expect, it } from 'bun:test';
import { loginPath, safeNextPath } from './next-path';

describe('safeNextPath', () => {
  it('keeps paths on this dashboard', () => {
    expect(safeNextPath('/projects/abc?tab=analytics')).toBe('/projects/abc?tab=analytics');
    expect(safeNextPath('/settings#analytics')).toBe('/settings#analytics');
  });

  it('refuses anything that leaves the dashboard', () => {
    for (const value of [
      'https://evil.example',
      '//evil.example/x',
      '/\\evil.example',
      'javascript:alert(1)',
      'projects',
      '',
      null,
      undefined,
    ]) {
      expect(safeNextPath(value)).toBe('/');
    }
  });

  it('never returns to the sign-in pages', () => {
    expect(safeNextPath('/login?next=/x')).toBe('/');
    expect(safeNextPath('/setup')).toBe('/');
    expect(safeNextPath('/loginx')).toBe('/loginx');
  });
});

describe('loginPath', () => {
  it('remembers where to come back to', () => {
    expect(loginPath('/projects/abc?tab=logs')).toBe('/login?next=%2Fprojects%2Fabc%3Ftab%3Dlogs');
    expect(loginPath('/')).toBe('/login');
  });
});
