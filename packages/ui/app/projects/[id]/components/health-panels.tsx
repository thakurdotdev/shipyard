'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Facts, Panel, PanelFooter, PanelHeader } from '@/components/ui/panel';
import { StatusLabel, TONE_TEXT, type Tone } from '@/components/ui/status';
import { api } from '@/lib/api';
import {
  certificateDaysLeft,
  certificateExpiryLabel,
  certificateExpiryTone,
} from '@/lib/certificate';
import { formatInterval, timeAgo } from '@/lib/format';
import { useUptime, type DomainProvision } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { CheckStrip } from './check-strip';

export function MonitoringPanel({ projectId }: { projectId: string }) {
  const { data: uptime, isLoading } = useUptime(projectId);
  const href = `/projects/${projectId}?tab=uptime`;

  const enabled = uptime?.enabled;
  const down = enabled && uptime.current_status === 'down';
  const tone: Tone = !enabled
    ? 'neutral'
    : down
      ? 'error'
      : uptime.current_status === 'up'
        ? 'success'
        : 'neutral';
  const label = !enabled
    ? 'Off'
    : down
      ? 'Down'
      : uptime.current_status === 'up'
        ? 'Up'
        : 'Waiting';

  return (
    <Panel>
      <PanelHeader
        title="Monitoring"
        actions={
          !isLoading && (
            <StatusLabel tone={tone} className="text-[13px]">
              {label}
            </StatusLabel>
          )
        }
      />
      <div className="px-4 py-4 sm:px-5">
        {isLoading ? (
          <div className="h-16 animate-pulse rounded-md bg-surface-muted" />
        ) : !enabled ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Get alerted when the site stops answering. Checks run from this server.
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link href={href} scroll={false}>
                Set up monitoring
              </Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {down && uptime.down_since && (
              <p className={cn('text-sm', TONE_TEXT.error)}>
                Down for {timeAgo(uptime.down_since).replace(' ago', '')}
              </p>
            )}
            <CheckStrip history={uptime.history} slots={36} compact />
            <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
              <span>
                <span className="text-foreground">
                  {uptime.summary?.uptime_percentage != null
                    ? `${uptime.summary.uptime_percentage}%`
                    : '—'}
                </span>{' '}
                {uptime.summary?.window_days ? `${uptime.summary.window_days}d` : 'uptime'}
              </span>
              <span>
                <span className="text-foreground">
                  {uptime.summary?.avg_latency_ms != null
                    ? `${uptime.summary.avg_latency_ms} ms`
                    : '—'}
                </span>{' '}
                avg
              </span>
              <span>every {formatInterval(uptime.interval_seconds)}</span>
            </p>
          </div>
        )}
      </div>
      {enabled && (
        <Link
          href={href}
          scroll={false}
          className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-surface-muted/40 hover:text-foreground sm:px-5"
        >
          Check history and settings
          <ArrowRight className="size-3.5" />
        </Link>
      )}
    </Panel>
  );
}

function provisionTone(status: string): Tone {
  if (['created', 'proxied', 'issued'].includes(status)) return 'success';
  if (status === 'failed') return 'error';
  if (['creating', 'issuing'].includes(status)) return 'progress';
  return 'neutral';
}

export function DomainPanel({
  projectId,
  domain,
  provision,
  onRefresh,
}: {
  projectId: string;
  domain: string | null;
  provision: DomainProvision | undefined;
  onRefresh: () => void;
}) {
  const [retrying, setRetrying] = useState(false);
  const failed = provision?.dns_status === 'failed' || provision?.ssl_status === 'failed';
  const settingsHref = `/projects/${projectId}?tab=settings#domain`;

  const retry = async () => {
    setRetrying(true);
    try {
      await api.retryDomainProvision(projectId);
      toast.success('Retrying DNS and certificate setup');
      onRefresh();
    } catch (error) {
      toast.error('Retry failed', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setRetrying(false);
    }
  };

  const expiry = provision?.ssl_expiry ? new Date(provision.ssl_expiry) : null;
  const daysLeft = expiry ? certificateDaysLeft(expiry) : null;
  const expiryTone = expiry ? certificateExpiryTone(expiry) : null;
  const canRenew = !!domain && provision?.provisioned && provision.ssl_status === 'issued';

  return (
    <Panel>
      <PanelHeader
        title="Domain"
        actions={
          failed ? (
            <Button variant="outline" size="sm" onClick={retry} disabled={retrying}>
              {retrying ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Retry
            </Button>
          ) : (
            <Link
              href={settingsHref}
              scroll={false}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Change
            </Link>
          )
        }
      />
      <div className="px-4 py-4 sm:px-5">
        {!domain ? (
          <p className="text-sm text-muted-foreground">
            No public domain.{' '}
            <Link
              href={settingsHref}
              scroll={false}
              className="text-foreground underline-offset-2 hover:underline"
            >
              Add one
            </Link>{' '}
            to put this app on the internet.
          </p>
        ) : !provision?.provisioned ? (
          <Facts
            items={[
              { label: 'Address', value: domain, mono: true },
              {
                label: 'DNS & SSL',
                value: <span className="text-muted-foreground">Set up on next deploy</span>,
              },
            ]}
          />
        ) : (
          <>
            <Facts
              items={[
                { label: 'Address', value: provision.full_domain ?? domain, mono: true },
                {
                  label: 'DNS',
                  value: (
                    <StatusLabel
                      tone={provisionTone(provision.dns_status)}
                      className="text-sm capitalize"
                    >
                      {provision.dns_status}
                    </StatusLabel>
                  ),
                },
                {
                  label: 'Certificate',
                  value: (
                    <StatusLabel
                      tone={provisionTone(provision.ssl_status)}
                      className="text-sm capitalize"
                    >
                      {provision.ssl_status}
                    </StatusLabel>
                  ),
                },
                ...(expiry && daysLeft !== null
                  ? [
                      {
                        label: 'Expires',
                        value: (
                          <span className={expiryTone ? TONE_TEXT[expiryTone] : undefined}>
                            {certificateExpiryLabel(expiry)}
                          </span>
                        ),
                        title: expiry.toLocaleString(),
                      },
                    ]
                  : []),
              ]}
            />
            {provision.error_message && (
              <p
                className={cn(
                  'mt-3 rounded-md border border-red-500/25 bg-red-500/5 p-2.5 text-xs',
                  TONE_TEXT.error,
                )}
              >
                {provision.error_message}
              </p>
            )}
            {expiryTone && daysLeft !== null && provision.ssl_status === 'issued' && (
              <p className={cn('mt-3 text-xs', TONE_TEXT[expiryTone])}>
                {daysLeft < 0
                  ? 'Browsers now refuse this site. Automatic renewal didn’t work; renew the certificate now.'
                  : 'Automatic renewal should have renewed this certificate by now. Renew it to be safe.'}
              </p>
            )}
          </>
        )}
      </div>
      {canRenew && (
        <PanelFooter className="justify-end">
          <RenewCertificateButton
            projectId={projectId}
            domain={provision.full_domain ?? domain}
            daysLeft={daysLeft}
            renewing={!!provision.ssl_renewing}
            prominent={!!expiryTone}
            onDone={onRefresh}
          />
        </PanelFooter>
      )}
    </Panel>
  );
}

/** Renews the certificate now, after saying what that does and when it is worth it. */
function RenewCertificateButton({
  projectId,
  domain,
  daysLeft,
  renewing: renewingElsewhere,
  prominent,
  onDone,
}: {
  projectId: string;
  domain: string;
  daysLeft: number | null;
  renewing: boolean;
  prominent: boolean;
  onDone: () => void;
}) {
  const [renewing, setRenewing] = useState(false);
  const busy = renewing || renewingElsewhere;

  const renew = async () => {
    setRenewing(true);
    const id = toast.loading(`Renewing the certificate for ${domain}…`, {
      description: 'Let’s Encrypt checks the domain first. This can take a minute.',
    });
    try {
      const result = await api.renewCertificate(projectId);
      const until = result.expiresAt ? new Date(result.expiresAt).toLocaleDateString() : null;
      if (result.reloadError) {
        toast.warning('Certificate renewed, but Nginx didn’t reload', {
          id,
          description: `It is served after the next reload. ${result.reloadError}`,
        });
      } else {
        toast.success('Certificate renewed', {
          id,
          description: until ? `${domain} is covered until ${until}.` : undefined,
        });
      }
    } catch (error) {
      toast.error('Renewal failed', {
        id,
        description: error instanceof Error ? error.message : undefined,
        duration: 15_000,
      });
    } finally {
      setRenewing(false);
      onDone();
    }
  };

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant={prominent ? 'outline' : 'ghost'}
          size="sm"
          className={prominent ? undefined : 'text-muted-foreground'}
          disabled={busy}
        >
          {busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
          {busy ? 'Renewing…' : 'Renew certificate'}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Renew the certificate for {domain}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                ShipYard asks Let’s Encrypt for a new certificate now. The site keeps its current
                certificate until the new one is in place, so visitors aren’t affected if this
                fails.
              </p>
              {daysLeft !== null && daysLeft >= 30 && (
                <p>
                  This one is still valid for {daysLeft} days, and certbot renews it on its own 30
                  days before it expires. Let’s Encrypt issues at most 5 certificates for the same
                  names a week, so only renew early when something is wrong with it.
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void renew()}>Renew now</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
