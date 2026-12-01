import { afterEach, beforeAll, describe, expect, it, mock, spyOn } from 'bun:test';
import { createLineWriter, LogStreamer, splitLines } from './log-streamer';

interface SentLine {
  id: string;
  level: string;
  message: string;
  at: string;
}

/** Records what reaches the Control API; `answer` decides each response. */
function fakeApi(answer: (call: number) => Response | Promise<Response> = () => new Response('{}')) {
  const batches: SentLine[][] = [];
  let calls = 0;
  spyOn(globalThis, 'fetch').mockImplementation((async (_url: unknown, init?: RequestInit) => {
    const call = calls++;
    const response = await answer(call);
    // Only what the API accepted counts as delivered, as with the real one.
    if (response.ok) batches.push(JSON.parse(String(init?.body)).lines);
    return response;
  }) as typeof fetch);
  return { batches, calls: () => calls };
}

beforeAll(() => LogStreamer.tune({ retryDelaysMs: [1, 1, 1] }));

describe('splitLines', () => {
  it('gives one line per newline, without a trailing empty one', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\r\nb')).toEqual(['a', 'b']);
    expect(splitLines('')).toEqual(['']);
  });

  it('cuts very long lines', () => {
    const [line] = splitLines('x'.repeat(70 * 1024));
    expect(line.length).toBeLessThan(66 * 1024);
    expect(line.endsWith('…[cut]')).toBe(true);
  });
});

describe('createLineWriter', () => {
  it('joins a line split across chunks', () => {
    const lines: string[] = [];
    const writer = createLineWriter((line) => lines.push(line));
    writer.push('Compil');
    writer.push('ing...\nDone');
    expect(lines).toEqual(['Compiling...']);
    writer.end();
    expect(lines).toEqual(['Compiling...', 'Done']);
  });

  it('lets an unfinished line out after a pause', async () => {
    const lines: string[] = [];
    const writer = createLineWriter((line) => lines.push(line), 10);
    writer.push('Continue? [y/N] ');
    await Bun.sleep(30);
    expect(lines).toEqual(['Continue? [y/N] ']);
    writer.end();
    expect(lines).toHaveLength(1);
  });
});

describe('LogStreamer', () => {
  afterEach(() => mock.restore());

  it('delivers lines in order, each with its own id and time', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    // Hold the first request so the second flush has to wait behind it.
    const api = fakeApi(async (call) => {
      if (call === 0) await gate;
      return new Response('{}');
    });

    LogStreamer.stream('b-order', 'p', 'one\ntwo\n');
    const first = LogStreamer.flush('b-order');
    LogStreamer.stream('b-order', 'p', 'three\n', 'error');
    const second = LogStreamer.flush('b-order');
    release();
    await Promise.all([first, second]);
    await Bun.sleep(0);

    const lines = api.batches.flat();
    expect(lines.map((l) => l.message)).toEqual(['one\n', 'two\n', 'three\n']);
    expect(lines[2].level).toBe('error');
    expect(new Set(lines.map((l) => l.id)).size).toBe(3);
    expect(lines.every((l) => !Number.isNaN(Date.parse(l.at)))).toBe(true);
    expect(LogStreamer.pending).toBe(0);
  });

  it('retries a batch the API could not take, with the same ids', async () => {
    const ids: string[][] = [];
    spyOn(globalThis, 'fetch').mockImplementation((async (_url: unknown, init?: RequestInit) => {
      ids.push(JSON.parse(String(init?.body)).lines.map((l: SentLine) => l.id));
      return ids.length < 3 ? new Response('down', { status: 503 }) : new Response('{}');
    }) as typeof fetch);

    LogStreamer.stream('b-retry', 'p', 'line\n');
    await LogStreamer.ensureFlushed('b-retry');

    expect(ids).toHaveLength(3);
    expect(new Set(ids.flat()).size).toBe(1);
  });

  it('gives up after its retries when the API stays unreachable', async () => {
    const errors = spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    spyOn(globalThis, 'fetch').mockImplementation((async () => {
      calls++;
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch);
    LogStreamer.stream('b-down', 'p', 'line\n');
    await LogStreamer.ensureFlushed('b-down');
    await Bun.sleep(0);
    expect(calls).toBe(4);
    expect(String(errors.mock.calls.at(-1)?.[0])).toContain('lost');
    expect(LogStreamer.pending).toBe(0);
  });

  it('stops sending for a build the API no longer has', async () => {
    const api = fakeApi(() => new Response('gone', { status: 404 }));
    LogStreamer.stream('b-gone', 'p', 'one\n');
    await LogStreamer.ensureFlushed('b-gone');
    LogStreamer.stream('b-gone', 'p', 'two\n');
    await LogStreamer.ensureFlushed('b-gone');
    expect(api.calls()).toBe(1);
    LogStreamer.reset('b-gone');
  });

  it('caps plain output but keeps errors and steps', async () => {
    LogStreamer.tune({ maxBuildLogChars: 20 });
    try {
      const api = fakeApi();
      LogStreamer.stream('b-cap', 'p', 'aaaaaaaaaa\nbbbbbbbbbb\n');
      LogStreamer.stream('b-cap', 'p', 'dropped\n');
      LogStreamer.stream('b-cap', 'p', 'dropped too\n');
      LogStreamer.stream('b-cap', 'p', 'Build failed\n', 'error');
      await LogStreamer.ensureFlushed('b-cap');
      const lines = api.batches.flat();
      expect(lines.map((l) => l.level)).toEqual(['info', 'info', 'warning', 'error']);
      expect(lines[2].message).toContain("isn't saved");
    } finally {
      LogStreamer.tune({ maxBuildLogChars: 8 * 1024 * 1024 });
      LogStreamer.reset('b-cap');
    }
  });
});
