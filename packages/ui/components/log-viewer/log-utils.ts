import type { LogLevel } from '@/lib/types';

// warning/error/success are SEMANTIC — they encode severity, not brand.
export const logLevelConfig: Record<LogLevel, { bg: string; text: string }> = {
  info: { bg: '', text: 'text-console-foreground' },
  warning: { bg: 'bg-amber-950/30', text: 'text-amber-300' },
  error: { bg: 'bg-red-950/50', text: 'text-red-300' },
  success: { bg: '', text: 'text-emerald-400' },
  deploy: { bg: '', text: 'text-console-foreground font-medium' },
};
