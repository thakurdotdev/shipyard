import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="page-width flex min-h-[60vh] flex-col items-center justify-center py-16 text-center">
      <p className="font-mono text-xs text-muted-foreground">404</p>
      <h1 className="mt-2 text-lg font-medium">There’s nothing at this address</h1>
      <p className="mt-1.5 max-w-md text-sm text-balance text-muted-foreground">
        The link may be old, or the project it pointed to was deleted.
      </p>
      <Button className="mt-6" variant="outline" asChild>
        <Link href="/">All projects</Link>
      </Button>
    </div>
  );
}
