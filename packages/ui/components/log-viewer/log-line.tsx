'use client';

import { memo } from 'react';
import Ansi from 'ansi-to-react';
import type { LogRow } from '@/lib/build-log-steps';
import { cn } from '@/lib/utils';
import { logLevelConfig } from './log-utils';

const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** One line of a deployment log, with ANSI colours and the time it was written. */
export const LogLine = memo(function LogLine({ row }: { row: LogRow }) {
  const style = logLevelConfig[row.level];
  return (
    <div className={cn('flex gap-4 px-4 hover:bg-white/[0.03]', style.bg, style.text)}>
      <time
        dateTime={row.time}
        className="w-16 shrink-0 text-console-muted/70 tabular-nums select-none"
      >
        {clock.format(new Date(row.time))}
      </time>
      <span className="min-w-0 flex-1 break-all whitespace-pre-wrap">
        {row.text ? <Ansi>{row.text}</Ansi> : ' '}
      </span>
    </div>
  );
});
