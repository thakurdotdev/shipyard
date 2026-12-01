import { describe, expect, test } from 'bun:test';

process.env.DATABASE_URL ||= 'postgres://localhost:5432/unused';
const { cleanCertbotError, daysLeft } = await import('./certificate-service');

describe('cleanCertbotError', () => {
  test('keeps the lines that say why the challenge failed', () => {
    const text = `certbot failed: Saving debug log to /var/log/letsencrypt/letsencrypt.log
Requesting a certificate for app.example.com

Certbot failed to authenticate some domains (authenticator: webroot). The Certificate Authority reported these problems:
  Domain: app.example.com
  Type:   dns
  Detail: no valid A records found for app.example.com

Hint: The Certificate Authority failed to download the temporary challenge files created by Certbot.

Some challenges have failed.
Ask for help or search for solutions at https://community.letsencrypt.org.`;
    const message = cleanCertbotError(text);
    expect(message).toContain('Detail: no valid A records found for app.example.com');
    expect(message).toContain('Domain: app.example.com');
    expect(message).not.toContain('Saving debug log');
    expect(message).not.toContain('\n');
  });

  test('keeps a short message as it is', () => {
    expect(
      cleanCertbotError('certbot failed: Another instance of Certbot is already running.'),
    ).toBe('Another instance of Certbot is already running.');
  });
});

describe('daysLeft', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  test('counts whole days, negative once expired', () => {
    expect(daysLeft('2026-12-31T12:00:00Z', now)).toBe(30);
    expect(daysLeft('2026-12-01T18:00:00Z', now)).toBe(0);
    expect(daysLeft('2026-11-30T00:00:00Z', now)).toBe(-2);
  });
});
