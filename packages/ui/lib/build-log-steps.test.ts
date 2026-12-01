import { describe, expect, it } from 'bun:test';
import type { LogEntry, LogLevel } from './types';
import { groupSteps, stepDuration, toRows } from './build-log-steps';

let n = 0;
const entry = (message: string, level: LogLevel = 'info', second = n): LogEntry => ({
  id: `e${n++}`,
  build_id: 'b',
  level,
  message,
  timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
});

/** The shape of a real log: the engine batches lines, the release logs at `deploy`. */
function sampleLog(): LogEntry[] {
  n = 0;
  return [
    entry('🚀 Build starting immediately (no queue)\n'),
    entry('Authenticating with GitHub App...\nGitHub authentication completed in 0.3s\n'),
    entry('Starting build for b\nCloning repository (branch main, commit abc1234)...\n'),
    entry('Git clone completed in 2.1s\nInstalling dependencies...\n'),
    entry('bun install v1.3\n + react@19\n'),
    entry('Building project...\n▲ Next.js\n'),
    entry('Build completed successfully!\n', 'success'),
    entry('🚀 Starting deployment...\n', 'deploy'),
    entry('🌐 Domain already provisioned\n'),
    entry('✅ Your application is now live!\n', 'success'),
  ];
}

describe('toRows', () => {
  it('splits batched entries into lines with stable keys', () => {
    const rows = toRows([entry('one\ntwo\n')]);
    expect(rows.map((r) => r.text)).toEqual(['one', 'two']);
    expect(rows.map((r) => r.key)).toEqual([`e${n - 1}:0`, `e${n - 1}:1`]);
  });

  it('keeps only the last frame of a carriage-return progress line', () => {
    expect(toRows([entry('10%\r50%\r100%\n')])[0].text).toBe('100%');
  });
});

describe('groupSteps', () => {
  it('splits a finished log into its steps', () => {
    const steps = groupSteps(toRows(sampleLog()), 'done');
    expect(steps.map((s) => s.key)).toEqual(['prepare', 'clone', 'install', 'build', 'deploy']);
    expect(steps.every((s) => s.state === 'done')).toBe(true);
    // A marker in the middle of a batch starts its step at that line.
    expect(steps[1].rows.map((r) => r.text)).toEqual([
      'Cloning repository (branch main, commit abc1234)...',
      'Git clone completed in 2.1s',
    ]);
    expect(steps[1].rows[0].text).not.toContain('Starting build');
    expect(steps[4].rows.at(-1)?.text).toContain('now live');
  });

  it('marks the last step running or failed from the outcome', () => {
    const rows = toRows(sampleLog().slice(0, 5));
    const running = groupSteps(rows, 'running');
    expect(running.at(-1)).toMatchObject({ key: 'install', state: 'running', endedAt: null });
    expect(running.slice(0, -1).every((s) => s.state === 'done')).toBe(true);

    const failed = groupSteps(
      [...rows, ...toRows([entry('Build failed: exit 1\n', 'error')])],
      'failed',
    );
    expect(failed.at(-1)).toMatchObject({ key: 'install', state: 'failed', errors: 1 });
  });

  it('never moves back to an earlier step', () => {
    n = 0;
    const steps = groupSteps(
      toRows([
        entry('Cloning repository...\n'),
        entry('Building project...\n'),
        entry('Installing dependencies...\n'),
      ]),
      'done',
    );
    expect(steps.map((s) => s.key)).toEqual(['clone', 'build']);
    expect(steps[1].rows).toHaveLength(2);
  });

  it('times each step until the next one starts', () => {
    const steps = groupSteps(toRows(sampleLog()), 'done');
    expect(steps[0].startedAt).toBe(sampleLog()[0].timestamp);
    expect(steps[0].endedAt).toBe(steps[1].startedAt);
  });

  it('shows a later release of the same build as its own step', () => {
    const log = sampleLog();
    const later = (message: string, level: LogLevel, second: number) =>
      entry(message, level, second);
    const steps = groupSteps(
      toRows([
        ...log,
        // The first release of older logs wrote this twice within a second.
        later('📦 Starting deployment activation\n', 'deploy', 10),
        later('🚀 Starting deployment\n', 'deploy', 50),
        later('❌ Deployment failed: port busy\n', 'error', 52),
        // Older logs: a release that opened with the domain check, then a stop.
        later('🌐 Domain already provisioned (a.dev)\n', 'info', 100),
        later('⏳ a.dev: not answering yet\n', 'info', 131),
        later('📦 Stopping deployment\n', 'deploy', 171),
      ]),
      'done',
    );
    expect(steps.map((s) => s.title)).toEqual([
      'Prepare',
      'Clone repository',
      'Install dependencies',
      'Build',
      'Deploy',
      'Redeploy',
      'Redeploy',
      'Stop',
    ]);
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
    expect(steps[5]).toMatchObject({ errors: 1, state: 'failed' });
    expect(steps[4].state).toBe('done');
    // A long wait inside a release is only a progress note, not a new release.
    expect(steps[6].rows).toHaveLength(2);
    // A release ends at its own last line, not when the next one starts days later.
    expect(steps[4].endedAt).toBe(steps[4].rows.at(-1)!.time);
    expect(steps[3].endedAt).toBe(steps[4].startedAt);
  });

  it('has no steps for an empty log', () => {
    expect(groupSteps([], 'running')).toEqual([]);
  });
});

describe('stepDuration', () => {
  const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
  it('formats short and long durations', () => {
    expect(stepDuration(at(0), at(0))).toBe('<0.1s');
    expect(stepDuration(at(0), at(3))).toBe('3.0s');
    expect(stepDuration(at(0), at(42))).toBe('42s');
    expect(stepDuration(at(0), new Date(Date.UTC(2026, 0, 1, 0, 2, 5)).toISOString())).toBe(
      '2m 5s',
    );
  });
  it('counts a running step up to now', () => {
    expect(stepDuration(at(0), null, Date.parse(at(5)))).toBe('5.0s');
  });
});
