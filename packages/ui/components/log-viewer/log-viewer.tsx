'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  CheckCircle2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  Loader2,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { copyText } from '@/components/ui/copy-button';
import { api } from '@/lib/api';
import {
  formatElapsed,
  groupSteps,
  stepDuration,
  stepMs,
  toRows,
  type LogOutcome,
  type LogStep,
} from '@/lib/build-log-steps';
import type { LogEntry } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useLogStore } from '@/stores/log-store';
import { LogLine } from './log-line';

/** Stable empty list, so memoised values don't recompute on every render before logs load. */
const NO_LOGS: LogEntry[] = [];

/**
 * The saved log of one build, kept live while it runs: the history first, then the
 * stream, with a backfill on every (re)connect so nothing between the two is lost.
 */
function useBuildLog(buildId: string) {
  const { logs, appendLog, setLogs, mergeLogs } = useLogStore();
  const entries = logs[buildId] ?? NO_LOGS;
  const [loading, setLoading] = useState(true);
  // The stream only connects once the history is in, so the fetch can never wipe out
  // lines that already arrived over it.
  const [historyReady, setHistoryReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    setHistoryReady(false);
    setLoading(true);
    api
      .getBuildLogs(buildId)
      .then((history) => mounted && history && setLogs(buildId, history))
      .catch((error) => console.error('Failed to fetch logs', error))
      .finally(() => {
        if (!mounted) return;
        setLoading(false);
        setHistoryReady(true);
      });
    return () => {
      mounted = false;
      // Only this viewer reads the store and it refetches on mount, so drop the lines
      // instead of keeping every build ever opened in memory for the life of the tab.
      useLogStore.getState().clearLogs(buildId);
    };
  }, [buildId, setLogs]);

  useEffect(() => {
    if (!historyReady) return;
    const backfill = async () => {
      try {
        // Resume after the newest saved line held. With none held yet (the log was empty
        // when the history loaded), that is everything saved since.
        const held = useLogStore.getState().logs[buildId] || [];
        const lastSeq = held.reduce((max, entry) => Math.max(max, entry.seq ?? 0), 0);
        const missing = await api.getBuildLogsAfter(buildId, lastSeq);
        if (missing?.length) mergeLogs(buildId, missing);
      } catch {
        // Non-fatal: the next reconnect picks these up.
      }
    };
    const es = new EventSource(api.getBuildLogsStreamUrl(buildId), { withCredentials: true });
    es.onopen = () => void backfill();
    const onBuildLog = (event: MessageEvent) => {
      try {
        const message = JSON.parse(event.data);
        if (message.buildId === buildId) {
          appendLog(buildId, message.data, message.level || 'info', {
            id: message.id,
            seq: message.seq,
            timestamp: message.timestamp,
          });
        }
      } catch {
        // Ignore malformed messages.
      }
    };
    es.addEventListener('build_log', onBuildLog);
    return () => {
      es.removeEventListener('build_log', onBuildLog);
      es.close();
    };
  }, [buildId, historyReady, appendLog, mergeLogs]);

  return { entries, loading };
}

/** Re-renders every second while `active`, for durations that are still counting. */
function useTicker(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

const STEP_ICON = {
  done: <CheckCircle2 className="size-3.5 text-emerald-400" aria-hidden="true" />,
  running: <Loader2 className="size-3.5 animate-spin text-sky-300" aria-hidden="true" />,
  failed: <XCircle className="size-3.5 text-red-400" aria-hidden="true" />,
};

const STEP_STATE_LABEL = { done: 'finished', running: 'running', failed: 'failed' };

const toolButton =
  'inline-grid size-7 cursor-pointer place-items-center rounded-md text-console-muted outline-none transition-colors hover:bg-console-surface hover:text-console-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';

interface LogViewerProps {
  buildId: string;
  /** How the deployment stands, which decides the state of its last step. */
  outcome: LogOutcome;
}

/**
 * A deployment's log split into steps (clone, install, build, deploy), each with its state
 * and time. Finished steps fold away; the running or failed one opens on its own.
 */
export function LogViewer({ buildId, outcome }: LogViewerProps) {
  const { entries, loading } = useBuildLog(buildId);
  const rows = useMemo(() => toRows(entries), [entries]);
  const steps = useMemo(() => groupSteps(rows, outcome), [rows, outcome]);
  const now = useTicker(outcome === 'running');

  const [filter, setFilter] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  /** Steps the user opened or closed; the rest follow {@link autoOpen}. */
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [following, setFollowing] = useState(outcome !== 'done');
  const [clearing, setClearing] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  // A step that opened because it was running stays open when it finishes, so the
  // output someone is watching doesn't fold away under them.
  // Only the newest step opens on its own: an earlier failed release is history.
  const latest = steps[steps.length - 1];
  const autoOpen = (step: LogStep) => step === latest && step.state !== 'done';

  useEffect(() => {
    const opened = steps.filter((step) => autoOpen(step) && toggled[step.id] === undefined);
    if (opened.length) {
      setToggled((prev) => ({
        ...prev,
        ...Object.fromEntries(opened.map((step) => [step.id, true])),
      }));
    }
  }, [steps, toggled]);

  const needle = filter.trim().toLowerCase();
  const narrowing = needle !== '' || errorsOnly;
  const visible = useMemo(
    () =>
      steps
        .map((step) => ({
          step,
          rows: narrowing
            ? step.rows.filter(
                (row) =>
                  (!errorsOnly || row.level === 'error') &&
                  (!needle || row.text.toLowerCase().includes(needle)),
              )
            : step.rows,
        }))
        .filter(({ rows }) => !narrowing || rows.length > 0),
    [steps, narrowing, errorsOnly, needle],
  );

  const errorCount = steps.reduce((sum, step) => sum + step.errors, 0);
  const isOpen = (step: LogStep) => narrowing || (toggled[step.id] ?? autoOpen(step));
  const allOpen = steps.length > 0 && steps.every(isOpen);

  const scrollToEnd = () => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  useLayoutEffect(() => {
    if (following) scrollToEnd();
  }, [rows, following, toggled]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'f') {
        event.preventDefault();
        filterRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const plainText = (withTime: boolean) =>
    rows
      .map((row) => (withTime ? `[${new Date(row.time).toISOString()}] ${row.text}` : row.text))
      .join('\n');

  const download = () => {
    const url = URL.createObjectURL(new Blob([plainText(true)], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `build-${buildId.slice(0, 8)}.log`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const clear = async () => {
    setClearing(true);
    try {
      await api.clearBuildLogs(buildId);
      useLogStore.getState().clearLogs(buildId);
      toast.success('Logs cleared');
    } catch {
      toast.error('Could not clear the logs');
    } finally {
      setClearing(false);
    }
  };

  // The sum of the steps, so a build released again weeks later doesn't count the weeks.
  const total = steps.length
    ? formatElapsed(steps.reduce((sum, step) => sum + stepMs(step, now), 0))
    : '';

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-console text-console-foreground">
      <div className="flex flex-wrap items-center gap-2 border-b border-console-border px-3 py-2">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 text-xs',
            outcome === 'running'
              ? 'text-sky-300'
              : outcome === 'failed'
                ? 'text-red-400'
                : 'text-console-muted',
          )}
        >
          {outcome === 'running' ? (
            <span className="size-1.5 animate-pulse rounded-full bg-sky-300" />
          ) : (
            STEP_ICON[outcome]
          )}
          {outcome === 'running' ? 'Live' : outcome === 'failed' ? 'Failed' : 'Finished'}
          {total && <span className="text-console-muted tabular-nums">· {total}</span>}
        </span>
        {loading && <Loader2 className="size-3 animate-spin text-console-muted" />}

        <input
          ref={filterRef}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setFilter('')}
          placeholder="Filter lines"
          aria-label="Filter log lines"
          spellCheck={false}
          className="ml-auto h-7 w-32 min-w-0 rounded-md border border-console-border bg-console-surface px-2 font-mono text-xs text-console-foreground outline-none placeholder:text-console-muted focus:border-white/25 sm:w-44"
        />
        {errorCount > 0 && (
          <button
            type="button"
            aria-pressed={errorsOnly}
            onClick={() => setErrorsOnly((value) => !value)}
            className={cn(
              'h-7 cursor-pointer rounded-md border px-2 font-mono text-xs transition-colors',
              errorsOnly
                ? 'border-red-400/40 bg-red-400/10 text-red-300'
                : 'border-console-border text-console-muted hover:text-console-foreground',
            )}
          >
            {errorCount} error{errorCount === 1 ? '' : 's'}
          </button>
        )}

        <div className="flex items-center">
          <button
            type="button"
            className={toolButton}
            disabled={steps.length === 0 || narrowing}
            onClick={() => setToggled(Object.fromEntries(steps.map((step) => [step.id, !allOpen])))}
            title={allOpen ? 'Collapse all steps' : 'Expand all steps'}
            aria-label={allOpen ? 'Collapse all steps' : 'Expand all steps'}
          >
            {allOpen ? (
              <ChevronsDownUp className="size-3.5" />
            ) : (
              <ChevronsUpDown className="size-3.5" />
            )}
          </button>
          <button
            type="button"
            className={toolButton}
            disabled={rows.length === 0}
            onClick={() => void copyText(plainText(false), 'Log copied')}
            title="Copy log"
            aria-label="Copy log"
          >
            <Copy className="size-3.5" />
          </button>
          <button
            type="button"
            className={toolButton}
            disabled={rows.length === 0}
            onClick={download}
            title="Download log"
            aria-label="Download log"
          >
            <Download className="size-3.5" />
          </button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button
                type="button"
                className={toolButton}
                disabled={rows.length === 0 || clearing || outcome === 'running'}
                title="Delete this log"
                aria-label="Delete this log"
              >
                {clearing ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this deployment’s log?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every line of its build and deploy output is removed. The build itself stays.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => void clear()}
                >
                  Delete log
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
          }}
          className="h-full overflow-auto overscroll-contain pb-3 font-mono text-xs leading-5"
          role="log"
          aria-live="off"
          aria-label="Deployment log"
        >
          {visible.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-console-muted">
              {loading
                ? 'Loading the log…'
                : narrowing
                  ? 'No lines match.'
                  : outcome === 'running'
                    ? 'Waiting for the build to start…'
                    : 'This deployment has no log lines.'}
            </p>
          ) : (
            visible.map(({ step, rows: stepRows }) => {
              const open = isOpen(step);
              return (
                <section key={step.id} aria-label={step.title}>
                  <h3 className="sticky top-0 z-10 border-b border-console-border bg-console">
                    <button
                      type="button"
                      aria-expanded={open}
                      disabled={narrowing}
                      onClick={() => setToggled((prev) => ({ ...prev, [step.id]: !open }))}
                      className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left font-sans text-[13px] outline-none hover:bg-console-surface/60 focus-visible:bg-console-surface disabled:cursor-default"
                    >
                      <ChevronRight
                        className={cn(
                          'size-3.5 shrink-0 text-console-muted transition-transform',
                          open && 'rotate-90',
                        )}
                        aria-hidden="true"
                      />
                      {STEP_ICON[step.state]}
                      <span
                        className={cn('font-medium', step.state === 'failed' && 'text-red-300')}
                      >
                        {step.title}
                      </span>
                      <span className="sr-only">{STEP_STATE_LABEL[step.state]}</span>
                      {step.errors > 0 && (
                        <span className="rounded bg-red-400/10 px-1.5 font-mono text-[11px] text-red-300">
                          {step.errors} error{step.errors === 1 ? '' : 's'}
                        </span>
                      )}
                      <span className="ml-auto font-mono text-[11px] text-console-muted tabular-nums">
                        {narrowing
                          ? `${stepRows.length} of ${step.rows.length} lines`
                          : `${step.rows.length} line${step.rows.length === 1 ? '' : 's'}`}
                      </span>
                      <span className="w-14 text-right font-mono text-[11px] text-console-muted tabular-nums">
                        {stepDuration(step.startedAt, step.endedAt, now)}
                      </span>
                    </button>
                  </h3>
                  {open && (
                    <div className="py-1.5">
                      {stepRows.map((row) => (
                        <LogLine key={row.key} row={row} />
                      ))}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>

        {!following && outcome === 'running' && (
          <button
            type="button"
            onClick={() => (setFollowing(true), scrollToEnd())}
            className="absolute right-4 bottom-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-console-border bg-console-surface px-3 py-1 text-xs text-console-foreground shadow-lg hover:border-white/25"
          >
            <ArrowDown className="size-3" />
            Jump to latest
          </button>
        )}
      </div>
    </div>
  );
}
