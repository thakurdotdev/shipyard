/**
 * Where to go after signing in. Only paths on this dashboard are accepted, so a crafted
 * `?next=https://evil.example` link can't send someone elsewhere after they sign in.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/';
  }
  // Never back to the pages that sign in.
  if (/^\/(login|setup)(?:[/?#]|$)/.test(value)) return '/';
  return value;
}

/** The sign-in page, remembering `path` to come back to. */
export function loginPath(path: string): string {
  const next = safeNextPath(path);
  return next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}
