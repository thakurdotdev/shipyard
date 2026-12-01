'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { LogViewer } from '@/components/log-viewer/log-viewer';
import { ProcessLogViewer } from '@/components/process-manager/process-log-viewer';
import { processStatus } from '@/components/process-manager/process-utils';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterTabs } from '@/components/ui/filter-tabs';
import { Panel, PanelHeader } from '@/components/ui/panel';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StatusDot, StatusLabel } from '@/components/ui/status';
import { commitTitle, timeAgo } from '@/lib/format';
import { servesStaticFiles } from '@/lib/framework-config';
import { processTarget } from '@/lib/pm0-api';
import {
  projectProcess,
  useProcessList,
  type ActiveDeployment,
  type BuildWithDeployment,
} from '@/lib/queries';
import type { Project } from '@/lib/types';
import { useUrlState } from '@/lib/use-url-state';
import { buildStatus, logOutcome, type DeploymentEvent } from '../project-state';

const SOURCES = ['runtime', 'build'] as const;
type Source = (typeof SOURCES)[number];

/** Builds offered in the picker; older ones are on the Deployments tab. */
const PICKER_LIMIT = 30;

const VIEWER_HEIGHT = 'h-[calc(100svh-24rem)] min-h-[420px]';

/**
 * Both kinds of log in one place: what the running app prints (runtime), and what each
 * deploy printed while it built and released the app (saved per build).
 */
export function LogsTab({
  project,
  builds,
  buildsLoading,
  activeDeployment,
  deploymentEvent,
}: {
  project: Project;
  builds: BuildWithDeployment[];
  buildsLoading: boolean;
  activeDeployment: ActiveDeployment | null;
  deploymentEvent: DeploymentEvent | null;
}) {
  const staticSite = servesStaticFiles(project);
  const [chosen, setSource] = useUrlState<Source>(
    'source',
    staticSite ? 'build' : 'runtime',
    SOURCES,
  );
  // A static site has no process of its own, so it only has deploy logs.
  const source: Source = staticSite ? 'build' : chosen;

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {staticSite ? (
          <h2 className="text-sm font-medium">Build &amp; deploy logs</h2>
        ) : (
          <FilterTabs
            label="Which logs"
            value={source}
            onChange={setSource}
            options={[
              { value: 'runtime', label: 'Runtime' },
              { value: 'build', label: 'Build & deploy' },
            ]}
          />
        )}
        <p className="text-xs text-muted-foreground">
          {staticSite
            ? 'Nginx serves the built files directly, so there is no app process to log. Each deploy saves its own log.'
            : source === 'runtime'
              ? 'What your app prints while it runs, live from its process.'
              : 'What each deploy printed while it built and released your app. Saved per build.'}
        </p>
      </div>

      {source === 'runtime' ? (
        <RuntimeLogs project={project} onShowDeployLogs={() => setSource('build')} />
      ) : (
        <DeployLogs
          builds={builds}
          loading={buildsLoading}
          activeDeployment={activeDeployment}
          deploymentEvent={deploymentEvent}
        />
      )}
    </div>
  );
}

/** Live stdout and stderr of the process serving the project. */
function RuntimeLogs({
  project,
  onShowDeployLogs,
}: {
  project: Project;
  onShowDeployLogs: () => void;
}) {
  const { data, error, isLoading } = useProcessList(10_000);
  const process = projectProcess(data?.processes, project.id);

  if (isLoading)
    return (
      <div className={`${VIEWER_HEIGHT} animate-pulse rounded-xl border border-border bg-card`} />
    );

  if (!process) {
    return (
      <Panel>
        <EmptyState
          title={error ? 'PM0 isn’t responding' : 'The app isn’t running'}
          description={
            error
              ? 'Runtime logs come from the PM0 daemon, which didn’t answer.'
              : 'Runtime logs appear once a deploy starts the app. If the last deploy failed, its log says why.'
          }
          action={
            <Button variant="outline" size="sm" onClick={onShowDeployLogs}>
              Build &amp; deploy logs
            </Button>
          }
        />
      </Panel>
    );
  }

  const status = processStatus(process.status);
  return (
    <Panel>
      <PanelHeader
        title={
          <span className="flex items-center gap-3">
            {process.name}
            <StatusLabel tone={status.tone} className="text-xs font-normal">
              {status.label}
            </StatusLabel>
          </span>
        }
        description={<span className="font-mono">PM0 process #{process.pm_id}</span>}
        actions={
          <Button variant="ghost" size="sm" className="text-muted-foreground" asChild>
            <Link href={`/processes?process=${encodeURIComponent(processTarget(process))}`}>
              Open in Processes
              <ArrowUpRight />
            </Link>
          </Button>
        }
      />
      <ProcessLogViewer
        key={processTarget(process)}
        target={processTarget(process)}
        processName={process.name}
        // The panel header sits above this scroller, unlike the deploy log's.
        className="h-[calc(100svh-28rem)] min-h-[360px]"
      />
    </Panel>
  );
}

/** The saved log of one build, the newest unless another is picked. */
function DeployLogs({
  builds,
  loading,
  activeDeployment,
  deploymentEvent,
}: {
  builds: BuildWithDeployment[];
  loading: boolean;
  activeDeployment: ActiveDeployment | null;
  deploymentEvent: DeploymentEvent | null;
}) {
  const [picked, setPicked] = useUrlState<string>('build', '');
  const build = builds.find((item) => item.id === picked) ?? builds[0];

  if (loading)
    return (
      <div className={`${VIEWER_HEIGHT} animate-pulse rounded-xl border border-border bg-card`} />
    );

  if (!build) {
    return (
      <Panel>
        <EmptyState
          title="No deploys yet"
          description="Each deploy saves the output of its build and release here."
        />
      </Panel>
    );
  }

  // Keep the picked build in the list even when it is older than the newest few.
  const options = builds.slice(0, PICKER_LIMIT);
  if (!options.includes(build)) options.push(build);
  const status = buildStatus(build, deploymentEvent);

  return (
    <Panel>
      <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <Select value={build.id} onValueChange={(id) => setPicked(id === builds[0]?.id ? '' : id)}>
          <SelectTrigger
            size="sm"
            className="w-full min-w-0 sm:w-[28rem]"
            aria-label="Deploy to show"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                <BuildOption
                  build={item}
                  live={item.id === activeDeployment?.build_id}
                  deploymentEvent={deploymentEvent}
                />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <StatusLabel tone={status.tone} className="text-xs">
            {status.label}
          </StatusLabel>
          <span aria-hidden="true">·</span>
          <time dateTime={build.created_at} title={new Date(build.created_at).toLocaleString()}>
            {timeAgo(build.created_at)}
          </time>
        </p>
      </div>
      <div className={VIEWER_HEIGHT}>
        <LogViewer key={build.id} buildId={build.id} outcome={logOutcome(build, deploymentEvent)} />
      </div>
    </Panel>
  );
}

function BuildOption({
  build,
  live,
  deploymentEvent,
}: {
  build: BuildWithDeployment;
  live: boolean;
  deploymentEvent: DeploymentEvent | null;
}) {
  const status = buildStatus(build, deploymentEvent);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <StatusDot tone={status.tone} pulse={status.busy} />
      <span className="truncate">{commitTitle(build.commit_message) ?? 'Manual deploy'}</span>
      <span className="shrink-0 font-mono text-xs text-muted-foreground">
        {build.commit_sha?.slice(0, 7) ?? build.id.slice(0, 7)}
      </span>
      {live && (
        <span className="shrink-0 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
          Production
        </span>
      )}
    </span>
  );
}
