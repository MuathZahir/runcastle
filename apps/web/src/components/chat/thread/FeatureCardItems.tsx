import { createContext, useContext } from 'react'
import { isDriveWorkerKind, type Need, type PromptDisplay, type WorkerRow } from '@runcastle/core'
import type { ThreadItem } from '../../../lib/chat-thread'
import { FeatureHandbackCard, HandbackCard, WorkerFailedCard, type HandbackOutcome } from '../../workers/WorkerParts'
import type { FeatureListItem } from '../../../lib/api'
import { relTimeAgo } from '../../../lib/format'
import { shownWorkerStatus, WORKER_STALLED_WHY } from '../../../lib/workers'
import { FeaturesCard, NewsBlock, OrchestratorMessage, RuncastleNote, SteeredNote } from './FeatureCards'
import { ThreadReviewPackage } from '../../review/ThreadReviewPackage'
import { WorkersStartedCard } from '../../workers/WorkersStartedCard'
import { involvementOpen, type InvolvementSaver } from '../../involvement/InvolvementControls'

/**
 * What the feature rows in a chat read and open
 * (orchestrator-actions-show-as-cards decisions 3, 14): the project's feature
 * list the sidebar reads, for each row's live state, and the sidebar's own way
 * of opening a feature. The project shell provides it, so the Orchestrator's
 * column, a feature's chat and the phone all share it. A chat outside a shell
 * (a scenario chat) has none, and its rows neither show a live state nor open.
 */
export interface FeatureLinks {
  features: readonly FeatureListItem[]
  /** Open a feature, on one of its views when named (a design card opens its Design). */
  openFeature: (featureId: string, view?: 'details' | 'design') => void
  /**
   * Saves a created row's "Involve me in" pick (how-involved-am-i decision 3);
   * without it the features card shows no picker.
   */
  involvement?: Pick<InvolvementSaver, 'set' | 'pendingFor'>
}

export const FeatureLinksContext = createContext<FeatureLinks | null>(null)

/** The live feature a row names, or null when there is no list or it no longer holds it. */
function useLiveFeature(): { find: (featureId: string) => FeatureListItem | null; open: (featureId: string) => void; linked: boolean } {
  const links = useContext(FeatureLinksContext)
  return {
    linked: links !== null,
    find: (featureId) => links?.features.find((f) => f.id === featureId) ?? null,
    open: (featureId) => links?.openFeature(featureId),
  }
}

/**
 * What a worker's handback and failure cards in the lead's chat read and open
 * (interactive-workers decisions 4, 16, 21): the feature's workers, for what the
 * lead did with each handback, and the page's way of bringing a worker's chat to
 * the front. The feature's chat column provides it; without it the cards still
 * draw, with no outcome line and a link that does nothing.
 */
export interface WorkerLinks {
  workers: readonly (WorkerRow & { need?: Need | null; turnRunning?: boolean; limitUntil?: number | null })[]
  openWorker: (workerId: string) => void
}

export const WorkerLinksContext = createContext<WorkerLinks | null>(null)

/**
 * The epic a feature's chat belongs to, by name: the orchestrator's messages
 * there are signed with it rather than the generic "Epic". The feature's chat
 * column provides it; null signs "Epic".
 */
export const OrchestratorNameContext = createContext<string | null>(null)

type HandbackDisplay = Extract<PromptDisplay, { handback: unknown }>['handback']

/**
 * What the lead did with a handback, read off its worker's row. The row holds
 * only the latest handback's outcome, so an earlier handback of the same worker
 * (its summary is no longer the row's) shows none rather than a later one's.
 */
export function handbackOutcome(handback: Pick<HandbackDisplay, 'summary' | 'kind'>, row: WorkerRow | undefined): HandbackOutcome | undefined {
  // A drive worker's commits are already on the driven branch: nothing lands, nothing is sent back (drive-chats-become-workers decision 3).
  if (!row || isDriveWorkerKind(handback.kind) || row.handbackSummary !== handback.summary) return undefined
  switch (row.outcome) {
    case 'landed':
      return { kind: 'landed', into: row.featureBranch }
    case 'sent-back':
      return { kind: 'sent-back', note: row.outcomeNote ?? '' }
    case 'dropped':
      return { kind: 'dropped' }
    default:
      return undefined
  }
}

/** A worker's handback, as the approved card with the lead's outcome beneath it. */
function HandbackItem({ handback }: { handback: HandbackDisplay }) {
  const links = useContext(WorkerLinksContext)
  const outcome = handbackOutcome(handback, links?.workers.find((w) => w.id === handback.workerId))
  return (
    <HandbackCard
      handback={{
        workerId: handback.threadId,
        workerLabel: handback.label,
        kind: handback.kind === 'unassigned' ? null : handback.kind,
        summary: handback.summary,
        commits: handback.commits.length,
        files: handback.files.map((path) => ({ path })),
        ...(handback.branch ? { branch: handback.branch } : {}),
        ...(outcome ? { outcome } : {}),
      }}
      onOpenWorker={(id) => links?.openWorker(id)}
    />
  )
}

/** A worker that failed, as the approved one-line notice. */
function WorkerFailedItem({ failed }: { failed: Extract<PromptDisplay, { workerFailed: unknown }>['workerFailed'] }) {
  const links = useContext(WorkerLinksContext)
  return (
    <WorkerFailedCard
      workerId={failed.workerId}
      workerLabel={failed.label}
      reason={failed.failure}
      onOpenWorker={(id) => links?.openWorker(id)}
    />
  )
}

/** A worker that stalled (a-worker-never-shows-working-with-nothing-running decision 6): the failed notice's line, in amber. */
function WorkerStalledItem({ stalled }: { stalled: Extract<PromptDisplay, { workerStalled: unknown }>['workerStalled'] }) {
  const links = useContext(WorkerLinksContext)
  return (
    <WorkerFailedCard
      workerId={stalled.workerId}
      workerLabel={stalled.label}
      reason={WORKER_STALLED_WHY}
      stalled
      onOpenWorker={(id) => links?.openWorker(id)}
    />
  )
}

/**
 * A turn's features card, its rows read against the live feature list. Each
 * created row carries the feature's "Involve me in" picker, its level read
 * from that list; a feature that is gone, shipped or archived takes none.
 */
export function FeaturesCardItem({ rows }: { rows: Extract<ThreadItem, { kind: 'features_card' }>['rows'] }) {
  const { find, open, linked } = useLiveFeature()
  const save = useContext(FeatureLinksContext)?.involvement
  const live = rows.map((row) => ({ ...row, feature: find(row.featureId) }))
  return (
    <FeaturesCard
      rows={live}
      onOpen={open}
      linked={linked}
      {...(save
        ? {
            involvement: {
              levelOf: ({ feature }) =>
                feature && involvementOpen(feature) ? (save.pendingFor(feature.id) ?? feature.involvement) : null,
              onChange: (featureId, level) => save.set(featureId, level, find(featureId)?.title),
            },
          }
        : {})}
    />
  )
}

/**
 * The workers a lead's turn started (calmer-worker-chats decisions 6, 12), each
 * row's status read live from the feature's workers and opening its chat the
 * way a handback's "Open its chat" does. Outside the feature's chat column (no
 * worker list) the rows show no status and do not open.
 */
export function WorkersCardItem({ rows }: { rows: Extract<ThreadItem, { kind: 'workers_card' }>['rows'] }) {
  const links = useContext(WorkerLinksContext)
  return (
    <WorkersStartedCard
      rows={rows.flatMap(({ kind, ...row }) => {
        // A lead never starts an unassigned worker (that is the human's "+").
        if (kind === 'unassigned') return []
        const live = links?.workers.find((w) => w.id === row.workerId)
        const status = live ? shownWorkerStatus(live) : undefined
        return [{ ...row, kind, ...(status ? { status } : {}) }]
      })}
      {...(links ? { onOpenWorker: links.openWorker } : {})}
    />
  )
}

/**
 * Runcastle's own line to the agent, drawn from what the human reads of it:
 * news as a block of feature rows, a kickoff as one plain line, the
 * Orchestrator's messages in full. `agentText` is the line as the agent got it.
 */
export function RuncastleDisplay({
  display,
  agentText,
  at,
  steered,
  older,
}: {
  display: NonNullable<Extract<ThreadItem, { kind: 'user' }>['display']>
  agentText: string
  /** When the line arrived, for the news block's "6m ago". */
  at?: number
  /** It went into the agent's running turn: only an epic's message does (epic-messages-reach-a-busy-agent-at-once decision 4). */
  steered?: boolean
  /** A review package posted again further down: this copy is one line (ready-hands-you-what-to-test decision 6). */
  older?: boolean
}) {
  const { find, open, linked } = useLiveFeature()
  const from = useContext(OrchestratorNameContext)
  if ('news' in display) {
    return (
      <NewsBlock
        rows={display.news.map((row) => ({ ...row, feature: find(row.featureId) }))}
        agentText={agentText}
        onOpen={open}
        linked={linked}
        {...(at !== undefined ? { when: relTimeAgo(at) } : {})}
      />
    )
  }
  if ('summary' in display) return <RuncastleNote summary={display.summary} agentText={agentText} />
  if ('handback' in display) return <HandbackItem handback={display.handback} />
  if ('workerFailed' in display) return <WorkerFailedItem failed={display.workerFailed} />
  if ('workerStalled' in display) return <WorkerStalledItem stalled={display.workerStalled} />
  // A Review worker's handback is its Review Package card (burns-become-workers decision 4).
  if ('reviewPackage' in display) return <ThreadReviewPackage ticketId={display.reviewPackage.workerId} {...(older ? { older: true } : {})} />
  if ('featureHandback' in display) {
    const h = display.featureHandback
    return <FeatureHandbackCard featureId={h.featureId} title={find(h.featureId)?.title ?? h.title} state={h.state} summary={h.summary} onOpenFeature={() => open(h.featureId)} />
  }
  // An answer to a pushed question is no message: the fold shows its own line instead.
  if ('question' in display) return null
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {display.orchestrator.map((message, i) => (
        <OrchestratorMessage key={i} text={message.text} {...(from ? { from } : {})} />
      ))}
      {steered && <SteeredNote />}
    </div>
  )
}
