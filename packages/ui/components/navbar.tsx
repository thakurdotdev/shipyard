'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import { Activity, Bell, ChartColumn, FolderKanban, LogOut, Plus, Settings } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ThemeSwitcher } from './theme-switcher';

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const projectRoute = pathname === '/' || pathname.startsWith('/projects');
  const isLogin = pathname === '/login' || pathname === '/setup';

  const navLinkClass = (active: boolean) =>
    cn(
      'inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors',
      active
        ? 'bg-accent text-foreground'
        : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
    );

  return (
    <nav
      aria-label="Main navigation"
      className="sticky top-0 z-40 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-background/85"
    >
      <div className="page-width flex h-16 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-7">
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Image src="/logo.png" alt="" width={28} height={28} className="rounded-md" />
            <span className="text-[15px] font-semibold tracking-tight">ShipYard</span>
          </Link>

          {/* Phones use the bottom tab bar instead (MobileTabBar). */}
          {session && (
            <div className="hidden items-center gap-1 sm:flex">
              <Link
                href="/"
                aria-label="Projects"
                className={navLinkClass(projectRoute)}
                aria-current={projectRoute ? 'page' : undefined}
              >
                <FolderKanban className="size-4" />
                <span className="hidden lg:inline">Projects</span>
              </Link>
              <Link
                href="/processes"
                aria-label="Processes"
                className={navLinkClass(pathname === '/processes')}
                aria-current={pathname === '/processes' ? 'page' : undefined}
              >
                <Activity className="size-4" />
                <span className="hidden lg:inline">Processes</span>
              </Link>
              <Link
                href="/analytics"
                aria-label="Analytics"
                className={navLinkClass(pathname === '/analytics')}
                aria-current={pathname === '/analytics' ? 'page' : undefined}
              >
                <ChartColumn className="size-4" />
                <span className="hidden lg:inline">Analytics</span>
              </Link>
              <Link
                href="/notifications"
                aria-label="Notifications"
                className={navLinkClass(pathname === '/notifications')}
                aria-current={pathname === '/notifications' ? 'page' : undefined}
              >
                <Bell className="size-4" />
                <span className="hidden xl:inline">Notifications</span>
              </Link>
              <Link
                href="/settings"
                aria-label="Settings"
                className={navLinkClass(pathname === '/settings')}
                aria-current={pathname === '/settings' ? 'page' : undefined}
              >
                <Settings className="size-4" />
                <span className="hidden lg:inline">Settings</span>
              </Link>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <ThemeSwitcher />
          {session ? (
            <>
              <Button asChild size="sm" className="h-9 gap-1.5 px-2.5 sm:px-3">
                <Link href="/projects/new" aria-label="Create project">
                  <Plus className="size-4" />
                  <span className="hidden md:inline">New project</span>
                </Link>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    aria-label="Open account menu"
                    className="size-9 rounded-full border border-border bg-card p-0 hover:bg-accent"
                  >
                    <Avatar className="size-7">
                      <AvatarImage src={session.user.image || ''} alt={session.user.name} />
                      <AvatarFallback>{session.user.name.charAt(0)}</AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-60" align="end" forceMount>
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-medium leading-none">{session.user.name}</p>
                      <p className="truncate text-xs leading-none text-muted-foreground">
                        {session.user.email}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() =>
                      authClient.signOut({
                        fetchOptions: {
                          credentials: 'include',
                          onSuccess: () => router.push('/login'),
                        },
                      })
                    }
                  >
                    <LogOut className="mr-2 size-4" />
                    Log out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : !isLogin ? (
            <Button asChild size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </nav>
  );
}

/** Bottom tab bar on phones: thumb-reachable, clear of the home indicator. */
export function MobileTabBar() {
  const pathname = usePathname();
  const { data: session } = authClient.useSession();
  if (!session || pathname === '/login' || pathname === '/setup') return null;
  const tabs = [
    {
      href: '/',
      label: 'Projects',
      icon: FolderKanban,
      active: pathname === '/' || pathname.startsWith('/projects'),
    },
    { href: '/processes', label: 'Processes', icon: Activity, active: pathname === '/processes' },
    {
      href: '/analytics',
      label: 'Analytics',
      icon: ChartColumn,
      active: pathname === '/analytics',
    },
    { href: '/notifications', label: 'Alerts', icon: Bell, active: pathname === '/notifications' },
    { href: '/settings', label: 'Settings', icon: Settings, active: pathname === '/settings' },
  ];
  return (
    <>
      {/* Keeps the end of every page above the bar. */}
      <div aria-hidden className="h-[calc(4rem+env(safe-area-inset-bottom))] sm:hidden" />
      <nav
        aria-label="Main navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:hidden"
      >
        <div className="grid h-16 grid-cols-5">
          {tabs.map(({ href, label, icon: Icon, active }) => (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center justify-center gap-1 text-[11px] font-medium outline-none transition-colors focus-visible:bg-accent',
                active ? 'text-foreground' : 'text-muted-foreground active:text-foreground',
              )}
            >
              <Icon className={cn('size-5', active && 'stroke-[2.25]')} />
              {label}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}
