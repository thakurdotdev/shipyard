import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const octets = address.split('.').map(Number);
    const [a, b] = octets;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (version === 6) {
    const normalized = address.toLowerCase();
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      return isIP(mapped) === 4 ? isPrivateAddress(mapped) : true;
    }
    return (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      /^fe[89ab]/.test(normalized)
    );
  }
  return true;
}

const resolveAddresses = (name: string) => lookup(name, { all: true, verbatim: true });

export async function validatePublicEndpoint(value: string, resolve = resolveAddresses) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Endpoint must be a valid URL');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Endpoint must use HTTP or HTTPS');
  }
  if (url.username || url.password) throw new Error('Endpoint cannot contain credentials');

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Endpoint must be publicly reachable');
  }

  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new Error('Endpoint must be publicly reachable');
    return { url, address: hostname };
  } else {
    const addresses = await resolve(hostname);
    if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
      throw new Error('Endpoint must resolve only to public addresses');
    }
    const address = (addresses.find((a) => a.family === 4) ?? addresses[0]).address;
    return { url, address };
  }
}

export async function performCheck(
  endpoint: string,
  timeoutSeconds: number,
  extraHeaders: Record<string, string> = {},
  resolve = resolveAddresses,
) {
  const startedAt = Date.now();
  try {
    const { url, address } = await validatePublicEndpoint(endpoint, resolve);
    // Connect to the validated address. Preserve the original HTTP host and TLS identity
    // without resolving the host a second time or following a redirect.
    const status = await new Promise<number>((resolve, reject) => {
      const secure = url.protocol === 'https:';
      const request = secure ? https.request : http.request;
      const hostname = url.hostname.replace(/^\[|\]$/g, '');
      const req = request(
        {
          hostname: address,
          port: url.port || (secure ? 443 : 80),
          path: url.pathname + url.search,
          ...(secure && !isIP(hostname) ? { servername: hostname } : {}),
          headers: { 'User-Agent': 'ShipYard-Uptime/1.0', ...extraHeaders, Host: url.host },
          agent: false,
          signal: AbortSignal.timeout(timeoutSeconds * 1000),
        },
        (res) => {
          resolve(res.statusCode ?? 0);
          res.destroy();
        },
      );
      req.on('error', reject);
      req.end();
    });
    return {
      success: status >= 200 && status < 400,
      status_code: status,
      latency_ms: Date.now() - startedAt,
      error: status < 200 || status >= 400 ? `HTTP ${status}` : null,
    };
  } catch (error) {
    return {
      success: false,
      status_code: null,
      latency_ms: Date.now() - startedAt,
      error: error instanceof Error ? error.message.slice(0, 500) : 'Request failed',
    };
  }
}
