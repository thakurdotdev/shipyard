import { beforeEach, describe, expect, it } from 'bun:test';
import type { LogEntry } from '@/lib/types';
import { useLogStore } from './log-store';

const entry = (seq: number, message = `line ${seq}`): LogEntry => ({
  id: `id-${seq}`,
  build_id: 'b',
  level: 'info',
  message,
  timestamp: new Date(0).toISOString(),
  seq,
});

const held = () => useLogStore.getState().logs.b ?? [];

describe('log store', () => {
  beforeEach(() => useLogStore.getState().clearLogs('b'));

  it('ignores a streamed line it already has', () => {
    useLogStore.getState().setLogs('b', [entry(1), entry(2)]);
    useLogStore.getState().appendLog('b', 'line 2', 'info', { id: 'id-2', seq: 2 });
    expect(held().map((e) => e.seq)).toEqual([1, 2]);
  });

  it('puts lines that arrive out of order back in save order', () => {
    useLogStore.getState().setLogs('b', [entry(1)]);
    useLogStore.getState().appendLog('b', 'line 3', 'info', { id: 'id-3', seq: 3 });
    useLogStore.getState().mergeLogs('b', [entry(2), entry(3)]);
    expect(held().map((e) => e.seq)).toEqual([1, 2, 3]);
  });
});
