'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Shown when a page throws while rendering, instead of a blank screen. The navigation stays
 * usable, and "Try again" re-renders the page without a full reload.
 */
export default function PageError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="page-width flex min-h-[60vh] flex-col items-center justify-center py-16 text-center">
      <p className="font-mono text-xs text-muted-foreground">Something broke</p>
      <h1 className="mt-2 text-lg font-medium">This page hit an error</h1>
      <p className="mt-1.5 max-w-md text-sm text-balance text-muted-foreground">
        Your apps and deployments aren’t affected: only this view failed to draw. Try again, or
        reload if it keeps happening.
      </p>
      {error.message && (
        <pre className="mt-4 max-w-full overflow-x-auto rounded-lg border border-border bg-surface-muted/40 px-3 py-2 text-left font-mono text-xs text-muted-foreground">
          {error.message}
        </pre>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button onClick={reset} className="gap-1.5">
          <RotateCcw className="size-4" />
          Try again
        </Button>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Reload page
        </Button>
        <Button variant="ghost" asChild>
          <Link href="/">All projects</Link>
        </Button>
      </div>
    </div>
  );
}
