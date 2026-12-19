'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Real site favicon fetched via the Control API, falling back to a quiet initial tile. */
export function SiteFavicon({
  domain,
  name,
  className,
}: {
  domain: string | null;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!domain || failed) {
    return (
      <span
        aria-hidden
        className={cn(
          'inline-flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border border-border bg-secondary text-[10px] font-semibold uppercase text-muted-foreground',
          className,
        )}
      >
        {name.trim().charAt(0) || '?'}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={api.analyticsFaviconUrl(domain)}
      alt=""
      width={18}
      height={18}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn(
        'size-[18px] shrink-0 rounded-[4px] border border-border bg-secondary object-cover',
        className,
      )}
    />
  );
}
