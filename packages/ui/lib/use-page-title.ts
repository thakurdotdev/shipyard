'use client';

import { useEffect } from 'react';

const APP = 'ShipYard';

/**
 * Sets the browser tab's title, e.g. "portfolio · Deployments – ShipYard", so several open
 * tabs (and the browser history) can be told apart. Parts that are still loading are skipped.
 */
export function usePageTitle(...parts: (string | null | undefined | false)[]) {
  const title = parts.filter(Boolean).join(' · ');
  useEffect(() => {
    document.title = title ? `${title} – ${APP}` : APP;
  }, [title]);
}
