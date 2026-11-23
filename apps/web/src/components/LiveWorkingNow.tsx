import { trpc } from '../trpc'
import { useLivePoll } from '../lib/live'
import { WorkingNow, type WorkingEntry, type WorkingRole } from './WorkingNow'

/** One agent as `thread.working` sends it (packages/server/src/threads/read.ts). */
export interface ServerWorkingAgent {
  threadId: string
  role: WorkingRole
  name: string
  featureId: string | null
  featureSlug: string | null
  featureTitle: string | null
  projectId: string
  projectName: string
  since: number
}

/** An agent at work, with the slug its feature's page opens by from another project. */
export type LiveWorkingEntry = WorkingEntry & { featureSlug: string | null }

/** The server's agent as the props-only {@link WorkingNow} draws it. */
export function toWorkingEntry(a: ServerWorkingAgent): LiveWorkingEntry {
  return {
    id: a.threadId,
    role: a.role,
    name: a.name,
    featureId: a.featureId,
    featureSlug: a.featureSlug,
    featureTitle: a.featureTitle,
    projectId: a.projectId,
    projectName: a.projectName,
    since: a.since,
  }
}

/**
 * The sidebar foot's line of who is working
 * (no-worker-limit-and-the-foot-shows-everyone-working decision 2):
 * `thread.working`, machine-wide, drawn by {@link WorkingNow}. A turn starting
 * or ending, and any thread's log growing, refetch it; the poll is only the
 * stream-down fallback.
 */
export function LiveWorkingNow({
  projectId,
  onOpen,
}: {
  /** The open project: the others' rows name theirs. */
  projectId: string
  onOpen: (entry: LiveWorkingEntry) => void
}) {
  const q = trpc.thread.working.useQuery(undefined, { refetchInterval: useLivePoll() })
  if (!q.data) return null
  return (
    <WorkingNow agents={q.data.map(toWorkingEntry)} currentProjectId={projectId} onOpen={(e) => onOpen(e as LiveWorkingEntry)} />
  )
}
