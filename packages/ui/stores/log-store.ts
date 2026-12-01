import { create } from 'zustand';
import { LogEntry, LogLevel } from '@/lib/types';

interface LogStore {
  logs: Record<string, LogEntry[]>;
  /** One line from the live stream; a line already held (same id) is ignored. */
  appendLog: (
    buildId: string,
    message: string,
    level: LogLevel,
    meta?: { id?: string; seq?: number; timestamp?: string },
  ) => void;
  setLogs: (buildId: string, entries: LogEntry[]) => void;
  /** Lines fetched to fill a gap; merged by id and kept in save order. */
  mergeLogs: (buildId: string, entries: LogEntry[]) => void;
  clearLogs: (buildId: string) => void;
}

/** Save order when the server gives it; arrival order otherwise. */
function inOrder(entries: LogEntry[]): LogEntry[] {
  if (entries.some((entry) => entry.seq === undefined)) return entries;
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].seq! < entries[i - 1].seq!) {
      return [...entries].sort((a, b) => a.seq! - b.seq!);
    }
  }
  return entries;
}

export const useLogStore = create<LogStore>((set) => ({
  logs: {},
  appendLog: (buildId, message, level, meta) =>
    set((state) => {
      const existing = state.logs[buildId] || [];
      if (meta?.id && existing.some((entry) => entry.id === meta.id)) return state;
      const entry: LogEntry = {
        id: meta?.id || `ws-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        build_id: buildId,
        level,
        message,
        timestamp: meta?.timestamp || new Date().toISOString(),
        seq: meta?.seq,
      };
      return { logs: { ...state.logs, [buildId]: inOrder([...existing, entry]) } };
    }),
  mergeLogs: (buildId, entries) =>
    set((state) => {
      const existing = state.logs[buildId] || [];
      const seen = new Set(existing.map((e) => e.id));
      const additions = entries.filter((e) => !seen.has(e.id));
      if (additions.length === 0) return state;
      return { logs: { ...state.logs, [buildId]: inOrder([...existing, ...additions]) } };
    }),
  setLogs: (buildId, entries) =>
    set((state) => ({ logs: { ...state.logs, [buildId]: inOrder(entries) } })),
  clearLogs: (buildId) =>
    set((state) => {
      const newLogs = { ...state.logs };
      delete newLogs[buildId];
      return { logs: newLogs };
    }),
}));
