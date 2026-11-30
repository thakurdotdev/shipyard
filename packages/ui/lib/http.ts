import { API_URL } from '@/lib/api-url';

/** A failed API call. `status` is 0 when the server could not be reached at all. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Fired on any 401, so the app can check whether the session has ended. */
export const UNAUTHORIZED_EVENT = 'shipyard:unauthorized';

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  /** Sent as a JSON body. */
  json?: unknown;
  body?: BodyInit | null;
}

/** The error text an API response carries, if any. */
function messageOf(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const { error, message } = data as { error?: unknown; message?: unknown };
  if (typeof error === 'string' && error) return error;
  if (typeof message === 'string' && message) return message;
  return undefined;
}

/**
 * Calls the Control API with the session cookie and returns the response with its parsed
 * JSON body (null when there is none). Only network failures throw; callers decide what a
 * status means. Prefer {@link request} unless a status other than 2xx is expected.
 */
export async function send(
  path: string,
  { json, headers, ...init }: RequestOptions = {},
): Promise<{ res: Response; data: any }> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      credentials: 'include',
      cache: 'no-store',
      ...init,
      headers: json === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      body: json === undefined ? init.body : JSON.stringify(json),
    });
  } catch {
    throw new ApiError('Could not reach the ShipYard server. Check your connection.', 0);
  }
  if (res.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  const data = await res.json().catch(() => null);
  return { res, data };
}

/**
 * Calls the Control API and returns the JSON body, or throws an {@link ApiError} with the
 * server's message (else `fallback`) for any status other than 2xx.
 */
export async function request<T>(
  path: string,
  fallback: string,
  options?: RequestOptions,
): Promise<T> {
  const { res, data } = await send(path, options);
  if (!res.ok) throw new ApiError(messageOf(data) ?? fallback, res.status);
  return data as T;
}

/** Like {@link request}, but a 404 means "there is none" and resolves to null. */
export async function requestOrNull<T>(
  path: string,
  fallback: string,
  options?: RequestOptions,
): Promise<T | null> {
  const { res, data } = await send(path, options);
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError(messageOf(data) ?? fallback, res.status);
  return data as T;
}
