import { config, internalAuthHeaders } from '@shipyard/config';
export type LogLevel = 'info' | 'warning' | 'error' | 'success' | 'deploy';

/**
 * Sends build and deploy logs to the Control API, which saves and streams them.
 *
 * Every line gets an id and the time it was written here. Lines are sent in batches, in
 * order, and a batch that doesn't arrive is retried with the same ids, so the API saves
 * each line once even when an answer is lost. A build that floods its log is capped so
 * it can't fill the database.
 */

const FLUSH_INTERVAL = 300;
/** Flush early once this much output is waiting, so one request never carries megabytes. */
const MAX_BUFFERED_CHARS = 256 * 1024;
const MAX_BATCH_LINES = 2000;
/** A stuck Control API must not stall the build that is logging to it for long. */
const REQUEST_TIMEOUT_MS = 10_000;
/** Waits between attempts: about 15s in all, enough for the Control API to restart. */
let RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000];
/** Longer lines are cut, like minified bundles some tools print whole. */
export const MAX_LINE_CHARS = 64 * 1024;
/** Plain output saved per build; after this only warnings, errors and steps are kept. */
export const MAX_BUILD_LOG_CHARS = 8 * 1024 * 1024;
let maxBuildLogChars = MAX_BUILD_LOG_CHARS;

interface LogLine {
  id: string;
  level: LogLevel;
  message: string;
  at: string;
}

interface LogBuffer {
  lines: LogLine[];
  chars: number;
  timeout: Timer | null;
  /** The delivery in progress; the next one waits for it so lines arrive in order. */
  sending: Promise<void>;
}

interface Volume {
  chars: number;
  capped: boolean;
  /** The API answered that the build no longer exists. */
  gone: boolean;
  touched: number;
}

const buffers = new Map<string, LogBuffer>();
/** Output counted per build. Kept apart from buffers, which are dropped whenever idle. */
const volumes = new Map<string, Volume>();
const VOLUME_TTL_MS = 6 * 60 * 60 * 1000;

function volumeOf(buildId: string): Volume {
  let volume = volumes.get(buildId);
  if (!volume) {
    if (volumes.size > 200) {
      const cutoff = Date.now() - VOLUME_TTL_MS;
      for (const [id, v] of volumes) if (v.touched < cutoff) volumes.delete(id);
    }
    volume = { chars: 0, capped: false, gone: false, touched: Date.now() };
    volumes.set(buildId, volume);
  }
  volume.touched = Date.now();
  return volume;
}

/** A message as lines: one per `\n`, a trailing newline doesn't add an empty one. */
export function splitLines(message: string): string[] {
  const parts = message.replace(/\r\n/g, '\n').split('\n');
  if (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((part) =>
    part.length > MAX_LINE_CHARS ? `${part.slice(0, MAX_LINE_CHARS)} …[cut]` : part,
  );
}

/**
 * Turns a stream of output chunks into whole lines. A chunk can end mid-line; the rest
 * is held until its newline arrives, or until `idleMs` passes without one (a prompt or a
 * progress bar), so nothing waits forever.
 */
export function createLineWriter(emit: (line: string) => void, idleMs = 1000) {
  let pending = '';
  let timer: Timer | null = null;
  const release = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending) {
      const line = pending;
      pending = '';
      emit(line);
    }
  };
  return {
    push(chunk: string) {
      pending += chunk.replace(/\r\n/g, '\n');
      const parts = pending.split('\n');
      pending = parts.pop() ?? '';
      for (const part of parts) emit(part);
      if (timer) clearTimeout(timer);
      timer = null;
      if (pending.length > MAX_LINE_CHARS) release();
      else if (pending) timer = setTimeout(release, idleMs);
    },
    /** Sends what is left. Call when the stream closes. */
    end: release,
  };
}

const retryable = (status: number) => status >= 500 || status === 408 || status === 429;

/** Sends one batch, retrying while the Control API can't take it. */
async function deliver(buildId: string, lines: LogLine[]): Promise<void> {
  const volume = volumeOf(buildId);
  for (let attempt = 0; ; attempt++) {
    if (volume.gone) return;
    let problem: string;
    try {
      const res = await fetch(`${config.controlApiUrl}/builds/${buildId}/logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...internalAuthHeaders() },
        body: JSON.stringify({ lines }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) return;
      if (res.status === 404) {
        // The build was deleted; everything else it logs has nowhere to go.
        volume.gone = true;
        return;
      }
      problem = `HTTP ${res.status} ${res.statusText}`;
      if (!retryable(res.status)) {
        console.error(`[LogStreamer] ${buildId}: ${lines.length} lines refused (${problem})`);
        return;
      }
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    const delay = RETRY_DELAYS_MS[attempt];
    if (delay === undefined) {
      console.error(
        `[LogStreamer] ${buildId}: ${lines.length} log lines lost, the Control API didn't take them (${problem})`,
      );
      return;
    }
    await Bun.sleep(delay);
  }
}

export const LogStreamer = {
  /**
   * Queues a message for a build's log. Each line becomes its own entry, stamped now.
   * Pass whole lines; for raw process output use {@link createLineWriter} first.
   */
  stream(buildId: string, _projectId: string, message: string, level: LogLevel = 'info') {
    const volume = volumeOf(buildId);
    if (volume.gone) return;

    let buffer = buffers.get(buildId);
    if (!buffer) {
      buffer = { lines: [], chars: 0, timeout: null, sending: Promise.resolve() };
      buffers.set(buildId, buffer);
    }

    const at = new Date().toISOString();
    for (const text of splitLines(message)) {
      // Past the cap, plain output is dropped; what the steps and errors say still counts.
      if (volume.chars >= maxBuildLogChars && level === 'info') {
        if (!volume.capped) {
          volume.capped = true;
          buffer.lines.push({
            id: crypto.randomUUID(),
            level: 'warning',
            message: `⚠️ This log passed ${Math.round(maxBuildLogChars / 1024 / 1024)} MB; further output isn't saved\n`,
            at,
          });
        }
        continue;
      }
      volume.chars += text.length + 1;
      buffer.chars += text.length + 1;
      buffer.lines.push({ id: crypto.randomUUID(), level, message: `${text}\n`, at });
    }

    if (buffer.chars >= MAX_BUFFERED_CHARS || buffer.lines.length >= MAX_BATCH_LINES) {
      void this.flush(buildId);
    } else if (!buffer.timeout && buffer.lines.length) {
      buffer.timeout = setTimeout(() => void this.flush(buildId), FLUSH_INTERVAL);
    }
  },

  /** Sends everything queued so far; resolves once it (and any earlier batch) is delivered. */
  flush(buildId: string): Promise<void> {
    const buffer = buffers.get(buildId);
    if (!buffer) return Promise.resolve();

    if (buffer.timeout) {
      clearTimeout(buffer.timeout);
      buffer.timeout = null;
    }
    if (buffer.lines.length === 0) return buffer.sending;

    const batches: LogLine[][] = [];
    for (let i = 0; i < buffer.lines.length; i += MAX_BATCH_LINES) {
      batches.push(buffer.lines.slice(i, i + MAX_BATCH_LINES));
    }
    buffer.lines = [];
    buffer.chars = 0;
    const sent = buffer.sending.then(async () => {
      for (const batch of batches) await deliver(buildId, batch);
    });
    buffer.sending = sent;
    void sent.then(() => {
      // Forget idle builds so the map only holds builds that are logging right now. A
      // later line simply starts a new buffer; nothing is in flight, so order is kept.
      if (buffers.get(buildId) === buffer && buffer.sending === sent && !buffer.lines.length) {
        buffers.delete(buildId);
      }
    });
    return sent;
  },

  /** Sends everything still queued. Call when the build (or deployment step) is done. */
  async ensureFlushed(buildId: string) {
    await this.flush(buildId);
  },

  /** Builds with queued or in-flight output (for tests). */
  get pending() {
    return buffers.size;
  },

  /** Test hooks: shorter retries and a smaller cap, and a way to start a build afresh. */
  tune(options: { retryDelaysMs?: number[]; maxBuildLogChars?: number }) {
    if (options.retryDelaysMs) RETRY_DELAYS_MS = options.retryDelaysMs;
    if (options.maxBuildLogChars) maxBuildLogChars = options.maxBuildLogChars;
  },
  reset(buildId: string) {
    volumes.delete(buildId);
  },
};
