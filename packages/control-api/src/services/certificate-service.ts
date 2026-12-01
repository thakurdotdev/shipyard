import { eq } from 'drizzle-orm';
import { db } from '../db';
import { domainProvisions } from '../db/schema';
import { deployEngineFetch } from './deploy-engine-client';

/**
 * The HTTPS certificate of a project's domain as it is on the server, and renewing it by
 * hand. certbot renews certificates on its own (30 days before expiry); the stored expiry
 * is from the day ShipYard issued it, so it is checked against the real file here.
 */

export interface CertificateInfo {
  /** A certificate file exists for the domain. */
  exists: boolean;
  expiresAt: string | null;
  /** Names the certificate covers. */
  names: string[];
  /** It covers the domain and every alias (www). */
  covered: boolean;
}

export interface RenewResult {
  expiresAt: string | null;
  names: string[];
  /** Set when the certificate renewed but Nginx couldn't reload to serve it yet. */
  reloadError: string | null;
}

export class CertificateError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Reading a certificate runs openssl through sudo; once per few minutes per domain is enough. */
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; info: CertificateInfo }>();
/** Projects with a renewal running: certbot takes its own lock, so a second one would fail. */
const renewing = new Set<string>();
/** certbot waits for Let's Encrypt to validate, which can take a while. */
const RENEW_TIMEOUT_MS = 3 * 60 * 1000;

type Provision = typeof domainProvisions.$inferSelect;

/** Days until `expiresAt`, rounded down; negative once it has passed. */
export function daysLeft(expiresAt: string | Date, now = Date.now()): number {
  return Math.floor((new Date(expiresAt).getTime() - now) / 86_400_000);
}

export const CertificateService = {
  /** What the server holds for this domain, or null when the engine couldn't say. */
  async inspect(
    domain: string,
    aliases: string[] = [],
    fresh = false,
  ): Promise<CertificateInfo | null> {
    const key = `${domain}|${aliases.join(',')}`;
    const hit = cache.get(key);
    if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.info;
    try {
      const query = new URLSearchParams({ domain, aliases: aliases.join(',') });
      const res = await deployEngineFetch(`/ssl/status?${query}`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        success?: boolean;
        expiry?: string;
        names?: string[];
        covered?: boolean;
      };
      const info: CertificateInfo = {
        exists: data.success === true,
        expiresAt: data.expiry ?? null,
        names: Array.isArray(data.names) ? data.names : [],
        covered: data.covered === true,
      };
      cache.set(key, { at: Date.now(), info });
      return info;
    } catch {
      return null;
    }
  },

  /**
   * The provision with its expiry read from the real certificate, saved back when it
   * changed (certbot renewed it). Falls back to the stored value when the engine can't say.
   */
  async withLiveExpiry(provision: Provision, aliases: string[] = []): Promise<Provision> {
    if (provision.ssl_status !== 'issued') return provision;
    const info = await this.inspect(provision.full_domain, aliases);
    if (!info?.exists || !info.expiresAt) return provision;
    const live = new Date(info.expiresAt);
    if (provision.ssl_expiry?.getTime() === live.getTime()) return provision;
    await db
      .update(domainProvisions)
      .set({ ssl_expiry: live })
      .where(eq(domainProvisions.id, provision.id))
      .catch((error) => console.error('[CertificateService] Could not save expiry:', error));
    return { ...provision, ssl_expiry: live };
  },

  isRenewing(projectId: string) {
    return renewing.has(projectId);
  },

  /**
   * Requests a new certificate now. The site keeps serving the current one until the new
   * one is in place, so a failed renewal changes nothing for visitors.
   */
  async renew(
    projectId: string,
    provision: Provision,
    aliases: string[],
    onStatus: (step: string, message: string) => Promise<void> | void = () => {},
  ): Promise<RenewResult> {
    if (renewing.has(projectId)) {
      throw new CertificateError('A renewal for this domain is already running', 409);
    }
    renewing.add(projectId);
    const domain = provision.full_domain;
    const names = [domain, ...aliases].join(', ');
    try {
      await onStatus('ssl_issuing', `Renewing the SSL certificate for ${names}…`);
      let res: Response;
      try {
        res = await deployEngineFetch('/ssl/renew', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain, aliases }),
          signal: AbortSignal.timeout(RENEW_TIMEOUT_MS),
        });
      } catch (error) {
        throw new CertificateError(
          `The deploy engine didn't answer: ${error instanceof Error ? error.message : error}`,
          502,
        );
      }
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        expiry?: string;
        names?: string[];
        reloadError?: string | null;
      };

      if (!res.ok) {
        const reason = cleanCertbotError(body.error ?? `Deploy engine answered ${res.status}`);
        // The current certificate may still be valid; only call it failed when it isn't.
        const current = await this.inspect(domain, aliases, true);
        const stillValid = current?.exists && current.expiresAt && daysLeft(current.expiresAt) >= 0;
        await db
          .update(domainProvisions)
          .set({
            error_message: `Certificate renewal failed: ${reason}`,
            ...(stillValid ? {} : { ssl_status: 'failed' as const }),
            updated_at: new Date(),
          })
          .where(eq(domainProvisions.id, provision.id));
        await onStatus('failed', `Certificate renewal failed: ${reason}`);
        throw new CertificateError(reason, 502);
      }

      const expiresAt = body.expiry ?? null;
      await db
        .update(domainProvisions)
        .set({
          ssl_status: 'issued',
          ssl_expiry: expiresAt ? new Date(expiresAt) : provision.ssl_expiry,
          error_message: null,
          updated_at: new Date(),
        })
        .where(eq(domainProvisions.id, provision.id));
      cache.clear();
      await onStatus('ssl_issued', `SSL certificate renewed for ${names}`);
      return { expiresAt, names: body.names ?? [], reloadError: body.reloadError ?? null };
    } finally {
      renewing.delete(projectId);
    }
  },
};

/**
 * certbot's failure text is long and mostly boilerplate; keep the lines that say why.
 * Exported for tests.
 */
export function cleanCertbotError(text: string): string {
  const raw = text.replace(/^certbot failed:\s*/i, '').trim();
  const useful = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) =>
      /^(Detail:|Domain:|Type:|Hint:|Error|An unexpected error|Another instance|too many|Some challenges)/i.test(
        line,
      ),
    );
  const message = (useful.length ? useful.join(' ') : raw).replace(/\s+/g, ' ');
  return message.length > 400 ? `${message.slice(0, 400)}…` : message;
}
