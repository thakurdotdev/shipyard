import type { Tone } from '@/components/ui/status';

/** certbot renews 30 days before expiry; under this many days left, it hasn't managed to. */
export const RENEWAL_OVERDUE_DAYS = 20;

const DAY_MS = 86_400_000;

/** Whole days until a certificate expires, counted toward zero: -1 means a day or more ago. */
export function certificateDaysLeft(expiresAt: string | Date, now = Date.now()): number {
  return Math.trunc((new Date(expiresAt).getTime() - now) / DAY_MS) || 0;
}

/** "in 45 days", "tomorrow", "today", "expired yesterday", "expired 3 days ago". */
export function certificateExpiryLabel(expiresAt: string | Date, now = Date.now()): string {
  const ms = new Date(expiresAt).getTime() - now;
  const days = Math.floor(Math.abs(ms) / DAY_MS);
  if (ms < 0) {
    if (days === 0) return 'expired today';
    return days === 1 ? 'expired yesterday' : `expired ${days} days ago`;
  }
  if (days === 0) return 'today';
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

export function certificateExpiryTone(expiresAt: string | Date, now = Date.now()): Tone | null {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms < 0) return 'error';
  if (ms < RENEWAL_OVERDUE_DAYS * DAY_MS) return 'warning';
  return null;
}
