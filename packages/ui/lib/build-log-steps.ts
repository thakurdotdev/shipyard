import type { LogEntry, LogLevel } from '@/lib/types';

/**
 * A deployment's log is one stream: the build (clone, install, compile) followed by the
 * release (domain, Nginx, start, health check). This splits it into those steps so the
 * viewer can show each with its own state and time instead of one long wall of text.
 */

export type StepKey = 'prepare' | 'clone' | 'install' | 'build' | 'deploy';
export type StepState = 'done' | 'running' | 'failed';
/** How the whole deployment ended, which decides the state of its last step. */
export type LogOutcome = 'running' | 'failed' | 'done';

export interface LogRow {
  /** Stable across re-renders: entry id plus line number. */
  key: string;
  level: LogLevel;
  text: string;
  time: string;
}

export interface LogStep {
  /** Unique within a log; a build released more than once has several deploy steps. */
  id: string;
  key: StepKey;
  title: string;
  rows: LogRow[];
  startedAt: string;
  /** Null while the step is still running. */
  endedAt: string | null;
  state: StepState;
  errors: number;
  warnings: number;
}

const TITLES: Record<StepKey, string> = {
  prepare: 'Prepare',
  clone: 'Clone repository',
  install: 'Install dependencies',
  build: 'Build',
  deploy: 'Deploy',
};

const ORDER: StepKey[] = ['prepare', 'clone', 'install', 'build', 'deploy'];

/**
 * Promoting, rolling back, redeploying or stopping a build appends to its log, often
 * days later. Such a run opens with a release line (or, in older logs, the domain check)
 * after a pause; within one release, lines that long apart are only progress notes.
 */
const RELEASE_GAP_MS = 30_000;
const RELEASE_OPENER = /^(Domain already provisioned)/;
const STOP = /^Stopping deployment/;
/** How a release that didn't go live ends, in current and older logs. */
const RELEASE_FAILED = /^(Deployment failed|Auto-deployment activation failed)/;

/** Lines the build writes as it moves to the next step (after any emoji). */
const MARKERS: [StepKey, RegExp][] = [
  ['clone', /^Cloning repository/],
  ['install', /^(Installing dependencies|Workspace root detected|Downloading Go modules)/],
  ['build', /^(Building project|TypeScript backend detected|Backend project detected)/],
];

/** One row per line. The engine sends output in batches, so one entry can hold many lines. */
export function toRows(entries: LogEntry[]): LogRow[] {
  const rows: LogRow[] = [];
  for (const entry of entries) {
    const lines = entry.message.replace(/\r\n/g, '\n').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    lines.forEach((line, index) => {
      // Progress bars redraw with \r; only the last frame is worth showing.
      const text = line.includes('\r') ? line.slice(line.lastIndexOf('\r') + 1) : line;
      rows.push({ key: `${entry.id}:${index}`, level: entry.level, text, time: entry.timestamp });
    });
  }
  return rows;
}

/** The line without the emoji and spacing in front. */
const bare = (text: string) => text.replace(/^[^\p{L}\p{N}]+/u, '');

function stepOf(row: LogRow): StepKey | null {
  // The release always logs at the `deploy` level; build output never does.
  if (row.level === 'deploy') return 'deploy';
  const text = bare(row.text);
  for (const [key, pattern] of MARKERS) if (pattern.test(text)) return key;
  return null;
}

/** Steps in the order they ran. Markers never move a log backwards to an earlier step. */
export function groupSteps(rows: LogRow[], outcome: LogOutcome): LogStep[] {
  const steps: LogStep[] = [];
  for (const row of rows) {
    const marker = stepOf(row);
    const current = steps[steps.length - 1];
    const startsNext =
      !current || (marker !== null && ORDER.indexOf(marker) > ORDER.indexOf(current.key));
    const releasesAgain =
      current?.key === 'deploy' &&
      (row.level === 'deploy' || RELEASE_OPENER.test(bare(row.text))) &&
      Date.parse(row.time) - Date.parse(current.rows[current.rows.length - 1].time) >
        RELEASE_GAP_MS;
    if (startsNext || releasesAgain) {
      const key = releasesAgain ? 'deploy' : current ? marker! : (marker ?? 'prepare');
      steps.push({
        id: `${key}-${steps.length}`,
        key,
        title: releasesAgain
          ? STOP.test(bare(row.text))
            ? 'Stop'
            : 'Redeploy'
          : key === 'build' && /skipping build step/.test(row.text)
            ? 'Build (not needed)'
            : TITLES[key],
        rows: [],
        startedAt: row.time,
        endedAt: null,
        state: 'done',
        errors: 0,
        warnings: 0,
      });
    }
    const step = steps[steps.length - 1];
    step.rows.push(row);
    if (row.level === 'error') step.errors++;
    if (row.level === 'warning') step.warnings++;
  }

  steps.forEach((step, index) => {
    const next = steps[index + 1];
    if (next) {
      // Build steps run back to back; a release ends at its own last line, since the
      // next one may come days later.
      step.endedAt = step.key === 'deploy' ? step.rows[step.rows.length - 1].time : next.startedAt;
      // An earlier release can have failed even though a later one went live.
      if (step.key === 'deploy' && step.rows.some((row) => RELEASE_FAILED.test(bare(row.text))))
        step.state = 'failed';
      return;
    }
    step.state = outcome;
    step.endedAt = outcome === 'running' ? null : step.rows[step.rows.length - 1].time;
  });
  return steps;
}

/** Milliseconds a step took, or has taken so far while it runs. */
export function stepMs(step: Pick<LogStep, 'startedAt' | 'endedAt'>, now = Date.now()): number {
  const ms = (step.endedAt ? Date.parse(step.endedAt) : now) - Date.parse(step.startedAt);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/** A duration as "<0.1s", "3.0s", "42s" or "2m 5s". */
export function formatElapsed(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 0.1) return '<0.1s';
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

/** How long a step took, as {@link formatElapsed} writes it. */
export function stepDuration(start: string, end: string | null, now = Date.now()): string {
  return formatElapsed(stepMs({ startedAt: start, endedAt: end }, now));
}
