import { db } from '../db';
import { buildLogs, LogLevel } from '../db/schema';
import { and, asc, eq, gt } from 'drizzle-orm';
import { EventStreamService } from './event-stream-service';

export interface LogEntry {
  id: string;
  build_id: string;
  level: LogLevel;
  message: string;
  timestamp: Date;
  /** Save order: lines are shown by it, and `?after=<seq>` resumes from it. */
  seq: number;
}

/** A line from the deploy engine, which names it so a retried request saves it once. */
export interface IncomingLogLine {
  id: string;
  level: LogLevel;
  message: string;
  /** When the engine wrote it (ISO). */
  at?: string;
}

export const LOG_LEVELS: readonly LogLevel[] = ['info', 'warning', 'error', 'success', 'deploy'];

/** One line can't hold more than this; anything longer is cut with a note. */
export const MAX_LINE_CHARS = 64 * 1024;

/** Engine clocks within this of ours are trusted for a line's time. */
const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toLogEntry(log: typeof buildLogs.$inferSelect): LogEntry {
  return {
    id: log.id,
    build_id: log.build_id,
    level: log.level as LogLevel,
    message: log.message,
    timestamp: log.timestamp,
    seq: log.seq,
  };
}

/** Every saved line ends with a newline and is of a sane size. */
export function normalizeMessage(message: string): string {
  let text =
    message.length > MAX_LINE_CHARS ? `${message.slice(0, MAX_LINE_CHARS)} …[cut]` : message;
  if (!text.endsWith('\n')) text += '\n';
  return text;
}

function lineTime(at: string | undefined, now: number): Date {
  const parsed = at ? Date.parse(at) : NaN;
  return Number.isFinite(parsed) && Math.abs(parsed - now) < MAX_CLOCK_SKEW_MS
    ? new Date(parsed)
    : new Date(now);
}

function announce(row: LogEntry) {
  EventStreamService.broadcast(row.build_id, row.message, row.level, {
    id: row.id,
    seq: row.seq,
    timestamp: row.timestamp.toISOString(),
  });
}

export const LogService = {
  /**
   * Saves one line to a build's log and streams it to anyone watching, with the saved
   * row's id and position so a client that reconnects never shows it twice. The one
   * way the Control API writes to a log.
   */
  async write(buildId: string, message: string, level: LogLevel = 'info'): Promise<LogEntry> {
    const [row] = await db
      .insert(buildLogs)
      .values({ build_id: buildId, level, message: normalizeMessage(message) })
      .returning();
    const entry = toLogEntry(row);
    announce(entry);
    return entry;
  },

  /** {@link write}, for callers that must not fail because a log line couldn't be saved. */
  async tryWrite(buildId: string, message: string, level: LogLevel = 'info') {
    try {
      return await this.write(buildId, message, level);
    } catch (error) {
      console.error(`[LogService] Could not write to the log of build ${buildId}:`, error);
      return null;
    }
  },

  /**
   * Saves a batch from the deploy engine in its order. Lines already saved (a retry
   * after a lost answer) are skipped, so nothing is saved or streamed twice.
   */
  async writeBatch(buildId: string, lines: IncomingLogLine[]): Promise<LogEntry[]> {
    if (lines.length === 0) return [];
    const now = Date.now();
    const rows = await db
      .insert(buildLogs)
      .values(
        lines.map((line) => ({
          id: line.id,
          build_id: buildId,
          level: line.level,
          message: normalizeMessage(line.message),
          timestamp: lineTime(line.at, now),
        })),
      )
      .onConflictDoNothing({ target: buildLogs.id })
      .returning();
    const saved = rows.map(toLogEntry).sort((a, b) => a.seq - b.seq);
    saved.forEach(announce);
    return saved;
  },

  /** Checks a batch body from the engine; returns the lines or a reason it was refused. */
  parseBatch(body: unknown): IncomingLogLine[] | string {
    const lines = (body as { lines?: unknown } | null)?.lines;
    if (!Array.isArray(lines)) return 'Expected { lines: [...] }';
    if (lines.length > 5000) return 'Too many lines in one request';
    const parsed: IncomingLogLine[] = [];
    for (const raw of lines) {
      const line = raw as Partial<IncomingLogLine> | null;
      if (!line || typeof line.id !== 'string' || !UUID.test(line.id))
        return 'Line without a valid id';
      if (typeof line.message !== 'string') return 'Line without a message';
      const level = LOG_LEVELS.includes(line.level as LogLevel) ? (line.level as LogLevel) : 'info';
      parsed.push({
        id: line.id,
        level,
        message: line.message,
        at: typeof line.at === 'string' ? line.at : undefined,
      });
    }
    return parsed;
  },

  /** All of a build's log, in the order it was written. */
  async getLogs(buildId: string): Promise<LogEntry[]> {
    const logs = await db
      .select()
      .from(buildLogs)
      .where(eq(buildLogs.build_id, buildId))
      .orderBy(asc(buildLogs.seq));
    return logs.map(toLogEntry);
  },

  /** Lines saved after `seq`, for a client resuming after a dropped stream. */
  async getLogsAfter(buildId: string, seq: number): Promise<LogEntry[]> {
    const logs = await db
      .select()
      .from(buildLogs)
      .where(and(eq(buildLogs.build_id, buildId), gt(buildLogs.seq, seq)))
      .orderBy(asc(buildLogs.seq));
    return logs.map(toLogEntry);
  },

  /**
   * Lines saved after a time. Older dashboards resume this way; `after` is exact, while
   * this can miss lines that share a millisecond.
   */
  async getLogsSince(buildId: string, since: Date): Promise<LogEntry[]> {
    const logs = await db
      .select()
      .from(buildLogs)
      .where(and(eq(buildLogs.build_id, buildId), gt(buildLogs.timestamp, since)))
      .orderBy(asc(buildLogs.seq));
    return logs.map(toLogEntry);
  },

  async clearLogs(buildId: string) {
    await db.delete(buildLogs).where(eq(buildLogs.build_id, buildId));
  },

  /** The whole log as plain text. */
  async getLogsAsText(buildId: string): Promise<string> {
    const logs = await this.getLogs(buildId);
    return logs.map((log) => log.message).join('');
  },
};
