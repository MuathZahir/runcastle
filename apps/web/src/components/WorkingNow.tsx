import { useEffect, useState } from 'react'
import { cx, Spinner, StatusDot } from '../ui'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { FLOATING_ITEM, FLOATING_ITEM_DEFAULT, FLOATING_LABEL } from '../ui/floating'
import { relTime } from '../lib/format'
import { usePrefetchThreadProps } from '../lib/prefetch-feature'

/**
 * Who is working on this machine (no-worker-limit-and-the-foot-shows-everyone-working
 * decisions 2, 4–6): a quiet line in the sidebar's foot saying how many agents
 * have a turn running now, leads, orchestrator chats, workers and reviews
 * together, across every project. It opens the list, longest-running first;
 * a row opens that agent's chat. Hidden while nothing works. Props only: the
 * caller resolves the list.
 */

/** What an agent is, as its row's second line names it. */
export type WorkingRole = 'lead' | 'orchestrator' | 'worker' | 'review'

/** One agent with a turn running. */
export interface WorkingEntry {
  /** Its chat. */
  id: string
  role: WorkingRole
  /** The feature's title for a lead, the chat's name for the orchestrator, the label for a worker or review. */
  name: string
  /** Its feature; none for an orchestrator chat. */
  featureId?: string | null
  featureTitle?: string | null
  projectId: string
  projectName: string
  /** When its current turn started. */
  since: number
}

export interface WorkingNowProps {
  /** Turns running now, longest-running first. */
  agents: WorkingEntry[]
  /** The open project: other projects' rows name theirs. */
  currentProjectId?: string
  /** A row: that agent's chat. */
  onOpen: (entry: WorkingEntry) => void
  /** For tests and design pages: the clock the ages read. */
  now?: number
}

/** The line's words: "3 working". */
export function workingWords(count: number): string {
  return `${count} working`
}

const ROLE_WORD: Record<WorkingRole, string> = {
  lead: 'Lead',
  orchestrator: 'Orchestrator',
  worker: 'Worker',
  review: 'Review',
}

/**
 * A row's second line: what the agent is, the feature a worker or review
 * builds for, and the project when it is another one's — "Review · Coupons · Blog".
 */
export function workingWhere(e: WorkingEntry, currentProjectId: string | undefined): string {
  const feature = e.role === 'worker' || e.role === 'review' ? e.featureTitle : null
  return [ROLE_WORD[e.role], feature, e.projectId !== currentProjectId && e.projectName].filter(Boolean).join(' · ')
}

/** Hidden while nothing works (decision 6). */
export function WorkingNow({ agents, currentProjectId, onOpen, now: fixedNow }: WorkingNowProps) {
  const [open, setOpen] = useState(false)
  const now = useOpenClock(open && fixedNow === undefined) ?? fixedNow ?? Date.now()
  if (agents.length === 0) return null
  const words = workingWords(agents.length)
  const pick = (e: WorkingEntry) => {
    setOpen(false)
    onOpen(e)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-working-now
          aria-label={`${words}: show who`}
          className={cx(
            'flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-sm',
            'transition-colors duration-(--dur-1) ease-app hover:bg-fill data-[state=open]:bg-fill-strong',
          )}
        >
          <span className="inline-flex size-4 shrink-0 items-center justify-center">
            <StatusDot tone="live" />
          </span>
          <span className="min-w-0 truncate text-text-secondary">{words}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={6}
        className="w-80"
        aria-label="Agents working on this machine"
        tabIndex={-1}
        // The panel takes the focus, not its first row: a row lights only where the pointer or the keyboard goes.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).focus()
        }}
      >
        <div className={cx(FLOATING_LABEL, 'flex items-baseline gap-1.5')}>
          <span>Working</span>
          <span className="font-normal tabular-nums">{agents.length}</span>
        </div>
        {agents.map((e) => (
          <WorkingRow key={e.id} entry={e} currentProjectId={currentProjectId} now={now} onOpen={pick} />
        ))}
      </PopoverContent>
    </Popover>
  )
}

/**
 * The clock the open list's ages read: ticks each second while `running`, so a
 * quiet long turn's age keeps counting without a refetch. Undefined otherwise.
 */
function useOpenClock(running: boolean): number | undefined {
  const [tick, setTick] = useState<number | undefined>(undefined)
  useEffect(() => {
    if (!running) return setTick(undefined)
    setTick(Date.now())
    const id = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  return running ? tick : undefined
}

/** One agent: a spinner, its name and how long its turn has run, then what it is and where. */
function WorkingRow({
  entry: e,
  currentProjectId,
  now,
  onOpen,
}: {
  entry: WorkingEntry
  currentProjectId: string | undefined
  now: number
  onOpen: (e: WorkingEntry) => void
}) {
  const prefetch = usePrefetchThreadProps()
  return (
    <button
      type="button"
      onClick={() => onOpen(e)}
      {...prefetch(e.id)}
      title={`${e.name} — open its chat`}
      className={cx(FLOATING_ITEM, FLOATING_ITEM_DEFAULT, 'items-start py-1.5')}
    >
      <span className="inline-flex h-5 w-4 shrink-0 items-center justify-center">
        <Spinner size="sm" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate">{e.name}</span>
          <span className="shrink-0 text-xs text-text-tertiary tabular-nums" title={`Working for ${relTime(e.since, now)}`}>
            {relTime(e.since, now)}
          </span>
        </span>
        <span className="truncate text-xs text-text-tertiary">{workingWhere(e, currentProjectId)}</span>
      </span>
    </button>
  )
}
