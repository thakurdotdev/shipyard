import { describe, expect, it } from 'bun:test';
import { certificateDaysLeft, certificateExpiryLabel, certificateExpiryTone } from './certificate';

const now = Date.parse('2026-12-01T12:00:00Z');
const inHours = (h: number) => new Date(now + h * 3_600_000).toISOString();

describe('certificate expiry', () => {
  it('counts whole days toward zero', () => {
    expect(certificateDaysLeft('2027-01-29T10:36:25Z', now)).toBe(58);
    expect(certificateDaysLeft(inHours(-25), now)).toBe(-1);
    expect(certificateDaysLeft(inHours(-5), now)).toBe(0);
  });

  it('never says "in -1 days", and counts past days as they are', () => {
    expect(certificateExpiryLabel(inHours(-5), now)).toBe('expired today');
    expect(certificateExpiryLabel(inHours(-25), now)).toBe('expired yesterday');
    expect(certificateExpiryLabel(inHours(-24 * 5 - 1), now)).toBe('expired 5 days ago');
    expect(certificateExpiryLabel(inHours(5), now)).toBe('today');
    expect(certificateExpiryLabel(inHours(30), now)).toBe('tomorrow');
    expect(certificateExpiryLabel('2027-01-29T10:36:25Z', now)).toBe('in 58 days');
  });

  it('warns once automatic renewal is overdue', () => {
    expect(certificateExpiryTone(inHours(24 * 58), now)).toBeNull();
    expect(certificateExpiryTone(inHours(24 * 25), now)).toBeNull();
    expect(certificateExpiryTone(inHours(24 * 19), now)).toBe('warning');
    expect(certificateExpiryTone(inHours(-1), now)).toBe('error');
  });
});
