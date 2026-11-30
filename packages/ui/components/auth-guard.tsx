'use client';

import { authClient } from '@/lib/auth-client';
import { UNAUTHORIZED_EVENT } from '@/lib/http';
import { loginPath } from '@/lib/next-path';
import { Loader2 } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: session, isPending, refetch } = authClient.useSession();
  const router = useRouter();

  // /setup works before any account exists (it is how the first one gets created).
  const isPublicRoute = pathname === '/login' || pathname === '/setup';

  useEffect(() => {
    if (!isPublicRoute && !isPending && !session) {
      // Back to this page after signing in.
      router.replace(loginPath(window.location.pathname + window.location.search));
    }
  }, [session, isPending, router, isPublicRoute]);

  // An API call answered 401: the session may have ended (expired, or signed out in
  // another tab). Checking it again sends the user to sign in if so.
  useEffect(() => {
    if (isPublicRoute) return;
    let checking = false;
    const recheck = () => {
      if (checking) return;
      checking = true;
      void Promise.resolve(refetch()).finally(() => {
        checking = false;
      });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, recheck);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, recheck);
  }, [isPublicRoute, refetch]);

  if (isPublicRoute) {
    return <>{children}</>;
  }

  if (isPending) {
    return (
      <div className="flex min-h-svh w-full flex-col items-center justify-center gap-3 bg-background">
        <Loader2 className="size-5 animate-spin text-brand-500" />
        <p className="text-sm text-muted-foreground">Loading workspace</p>
      </div>
    );
  }

  if (!session) {
    return null; // Render nothing while redirecting
  }

  return <>{children}</>;
}
