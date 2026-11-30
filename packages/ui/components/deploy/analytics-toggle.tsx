'use client';

import { useEffect, useState } from 'react';
import { ChartNoAxesColumn } from 'lucide-react';
import { api } from '@/lib/api';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

/** Whether Umami is connected; null while asking. New projects offer analytics only then. */
export function useAnalyticsAvailable(): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    api
      .getAnalyticsStatus()
      .then((status) => !cancelled && setAvailable(status.configured))
      .catch(() => !cancelled && setAvailable(false));
    return () => {
      cancelled = true;
    };
  }, []);
  return available;
}

/** "Enable analytics" for a project that does not exist yet. */
export function AnalyticsToggle({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-muted/40 px-3 py-2.5">
      <Label htmlFor="create-analytics-enabled" className="flex items-start gap-2.5 font-normal">
        <ChartNoAxesColumn className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span>
          <span className="block text-sm font-medium text-foreground">Enable analytics</span>
          <span className="block text-xs text-muted-foreground">
            Creates a website in your Umami and tracks visits from the first deploy.
          </span>
        </span>
      </Label>
      <Switch id="create-analytics-enabled" checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}
