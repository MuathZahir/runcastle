import { stuckReason, unstartedState, USAGE_LIMIT_WORDS, usageLimitWords, type Need, type UnstartedState } from '@runcastle/core'
import type { FeatureFull, FeatureListItem } from '../api'
import { relTime } from '../format'
import { blockerList, blockers, upNextHint } from './dependencies'

/**
 * Where an unstarted feature stands (decision 7 / spec "Derived states"); null
 * once started, and while a routed one's branch is being made: it reads as the
 * work in motion it is about to be (features-start-faster decision 1).
 */
const draftState = (f: FeatureListItem): UnstartedState | null => (f.starting ? null : unstartedState(f, f.dependsOn))

/**
 * What a feature needs from me: the server's `need` (needs-you-is-the-agent-s-
 * call decision 12), the agent's own line and the chat it waits in, so this
 * row, the status line and the pings never disagree. Only a started feature
 * needs anyone.
 */
export function needsMe(f: Pick<FeatureListItem, 'status' | 'need'>): Need | null {
  return f.status === 'active' ? standingNeed(f.need) : null
}

/**
 * A need as the sidebar shows it: none while its chat's turn runs, so a busy
 * chat reads Working and its dot comes back when the turn ends with the
 * question still open (dots-go-when-you-ve-seen-them decisions 4, 12).
 */
export function standingNeed(need: Need | null | undefined): Need | null {
  return need && !need.busy ? need : null
}

/** A need the human has not looked at yet: it still lights its epic, its project and the counts (decisions 1, 8, 11). */
export function unseenNeed(need: Need | null | undefined): boolean {
  return !!standingNeed(need) && !need!.seen
}

/**
 * When the usage limit lets the feature carry on, while that is what it waits
 * for: a started feature that needs nothing from the human and has no turn
 * running (a need and a running turn outrank the limit). Null otherwise, and
 * the row reads as it would have.
 */
export function limitHeldUntil(f: Pick<FeatureListItem, 'status' | 'need' | 'working' | 'limitUntil'>): number | null {
  if (f.status !== 'active' || needsMe(f) || f.working) return null
  return f.limitUntil ?? null
}

/**
 * A draft that should have started and did not: an up-next one that cannot
 * start by itself any more, or one whose start after Accept failed
 * (features-start-faster decision 2). Its problem is said on its own row in
 * red, never in Needs you and never pinged (decision 16).
 */
export function startProblem(f: FeatureListItem): string | null {
  if (f.startFailed) return `Couldn't start: ${f.startFailed}`
  return draftState(f) === 'stuck' ? (f.upNextProblem ?? stuckReason(f.dependsOn)) : null
}

/**
 * The feature's build progress as a share, 0..1: its done tickets (frozen
 * history) and landed build workers over every ticket not cancelled and every
 * build worker not dropped. 0 with neither.
 */
export function ticketShare(f: Pick<FeatureListItem, 'ticketCounts' | 'workerProgress'>): number {
  const { total, done, cancelled } = f.ticketCounts
  const counted = total - cancelled + f.workerProgress.counted
  return counted > 0 ? (done + f.workerProgress.landed) / counted : 0
}

/** The state a feature's `ProgressIcon` wears: draft ring, shipped check, else the pie. */
export function progressState(f: FeatureListItem): 'draft' | 'active' | 'shipped' {
  if (f.status === 'draft') return 'draft'
  if (f.status === 'shipped') return 'shipped'
  return 'active'
}

export type RowChipKind = 'needsMe' | 'working' | 'limit' | 'shipped' | 'draft' | 'age'

/** What fills a sidebar row's single status-chip slot. */
export interface RowChip {
  kind: RowChipKind
  /** The chip's visible text — `''` for the shipped chip, which is its ✓ alone. */
  text: string
  /** Hover sentence; for needs-me, the agent's line behind the generic label. */
  title: string
}

/**
 * The one thing a feature row's chip says (decisions §1). The slot holds exactly
 * one thing, so the candidates are ranked: something wants me > an agent is
 * working > the usage limit holds it > it shipped > nothing is happening, and
 * here is how long for.
 */
export function rowChip(f: FeatureListItem, now: number = Date.now()): RowChip {
  const nm = needsMe(f)
  if (nm) return { kind: 'needsMe', text: 'Needs you', title: nm.why }
  if (f.starting) return { kind: 'working', text: 'Starting…', title: 'making its branch and starting its agent' }
  if (f.status === 'active' && f.working) return { kind: 'working', text: 'Working', title: 'an agent is working' }
  const held = limitHeldUntil(f)
  if (held !== null) return { kind: 'limit', text: USAGE_LIMIT_WORDS, title: usageLimitWords(held, 'long', now) }
  if (f.status === 'shipped') return { kind: 'shipped', text: '', title: 'shipped' }
  // A parked idea's age is noise, not news (decision 9) — say what it IS instead:
  // Up next says what it starts after; a backlog row whether it could start
  // (waiting-is-not-backlog decision 7).
  const state = draftState(f)
  if (state) {
    const open = blockers(f.dependsOn)
    const named = (verb: string) => (open.length === 1 ? `${verb} ${open[0]!.slug}` : `${verb} ${open.length}`)
    const problem = startProblem(f)
    if (problem) return { kind: 'draft', text: problem, title: problem }
    if (state === 'upNext') return { kind: 'draft', text: named('After'), title: upNextHint(f.dependsOn) }
    if (state === 'blocked')
      return { kind: 'draft', text: named('Blocked by'), title: `blocked by ${blockerList(f.dependsOn)}` }
    if (state === 'readyToStart')
      return { kind: 'draft', text: 'Ready to start', title: 'everything it waited on shipped — click Start to cut its branch' }
    return { kind: 'draft', text: 'In the backlog', title: 'parked — click Start to cut its branch' }
  }
  const text = relTime(f.lastActivityAt, now)
  return { kind: 'age', text, title: `last activity ${text === 'now' ? 'just now' : `${text} ago`}` }
}

/** Stable sort by a rank, lowest first — ties keep their incoming order. */
function stableByRank(features: FeatureListItem[], rank: (f: FeatureListItem) => number): FeatureListItem[] {
  return [...features]
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
    .map((x) => x.f)
}

/**
 * Within the Backlog, the ones that could start now first, then the plain
 * parked ideas, then those still blocked (waiting-is-not-backlog decision 7).
 */
const BACKLOG_RANK: Partial<Record<UnstartedState, number>> = { readyToStart: 0, backlog: 1, blocked: 2 }
const draftRank = (f: FeatureListItem): number => {
  const state = draftState(f)
  return (state && BACKLOG_RANK[state]) ?? 0
}

/** Sidebar sort: needs-me first, then active, then Up next, then the backlog
 *  (ready, parked, blocked), then shipped (both dimmed). Stable within groups
 *  (the server returns newest-first). */
export function sortForSidebar(features: FeatureListItem[]): FeatureListItem[] {
  return stableByRank(features, (f) => {
    if (f.status === 'shipped') return 6
    if (needsMe(f)) return 0
    // Parked ideas sit below work in motion and above shipped history
    // (decision 9) — more alive than a merged branch, not in the pipeline.
    // Up next is between the two: wanted, but not moving yet.
    const state = draftState(f)
    if (state === 'upNext' || state === 'stuck' || f.startFailed) return 2
    if (state) return 3 + draftRank(f)
    return 1
  })
}

function latestRun(runs: FeatureFull['runs']): FeatureFull['runs'][number] | undefined {
  if (runs.length === 0) return undefined
  return [...runs].sort((a, b) => b.startedAt - a.startedAt)[0]
}

export { latestRun }

// ===========================================================================
// app-redesign derivations — pipeline-first shell (triage sidebar, workspace
// pipeline stepper, guided next-step bar). Pure functions over wire data.
// ===========================================================================

export type TriageKey =
  | 'needsYou'
  | 'working'
  | 'idle'
  | 'upNext'
  | 'drafts'
  | 'shipped'
  | 'archived'

export interface TriageGroup {
  key: TriageKey
  label: string
  features: FeatureListItem[]
}

/**
 * Which triage lane a feature belongs to. Order of checks matters — the first
 * match wins. Archived wins over everything: an archived feature carries no
 * needs-me / working state, it only sits in the archived lane.
 *
 * A started feature reads Needs you, else Working, else Idle
 * (needs-you-is-the-agent-s-call decisions 15, 18).
 */
export function triageOf(f: FeatureListItem): TriageKey {
  if (f.status === 'archived') return 'archived'
  if (f.status === 'shipped') return 'shipped'
  // Its own band (decision 9): a parked draft carries no working state, so it
  // never interleaves with things in motion. Up next has a band of its own,
  // a stuck one included: its problem is a fact about the queue, not a
  // question (needs-you decision 16).
  // A draft whose start failed stays there too, so it is not lost behind the
  // backlog's fold (features-start-faster decision 2).
  if (f.starting) return 'working'
  const state = draftState(f)
  if (state === 'upNext' || state === 'stuck' || (state && f.startFailed)) return 'upNext'
  if (state) return 'drafts'
  if (needsMe(f)) return 'needsYou'
  if (f.working) return 'working'
  return 'idle'
}

/**
 * Group features into the sidebar's triage lanes (app-redesign). Preserves the
 * incoming order within each lane (the server returns newest-first) — except
 * that the Backlog sorts ready-to-start first and blocked last. Up next sits
 * after the lanes of work in motion and before Backlog, placed by meaning
 * (waiting-is-not-backlog decision 16). Empty lanes
 * are omitted; lanes are returned in display order. Archived features are
 * excluded from the default view (decision #8) — pass `showArchived` to surface
 * them in a trailing Archived lane.
 */
export function triage(
  features: FeatureListItem[],
  opts: { showArchived?: boolean } = {},
): TriageGroup[] {
  const buckets: Record<TriageKey, FeatureListItem[]> = {
    needsYou: [],
    working: [],
    idle: [],
    upNext: [],
    drafts: [],
    shipped: [],
    archived: [],
  }
  for (const f of features) buckets[triageOf(f)].push(f)
  buckets.drafts = stableByRank(buckets.drafts, draftRank)

  const order: { key: TriageKey; label: string }[] = [
    { key: 'needsYou', label: 'Needs you' },
    { key: 'working', label: 'Working' },
    { key: 'idle', label: 'Idle' },
    { key: 'upNext', label: 'Up next' },
    { key: 'drafts', label: 'Backlog' },
    { key: 'shipped', label: 'Shipped' },
  ]
  if (opts.showArchived) order.push({ key: 'archived', label: 'Archived' })
  return order
    .map(({ key, label }) => ({ key, label, features: buckets[key] }))
    .filter((g) => g.features.length > 0)
}

/** The sidebar's features: what waits on the human, and the lanes under it. */
export interface SidebarLanes {
  /** Exactly the Needs you lane's features — what waits on the human. */
  inbox: FeatureListItem[]
  /** Every other non-empty lane, in {@link triage}'s order. */
  lanes: TriageGroup[]
}

/**
 * Split the triage into what needs the human, first in the sidebar, and the
 * lanes the sidebar draws under it (stopped rows, Working, the shelves). The
 * first is the Needs you lane lifted out; the rest is {@link triage} unchanged.
 */
export function sidebarLanes(
  features: FeatureListItem[],
  opts: { showArchived?: boolean } = {},
): SidebarLanes {
  const groups = triage(features, opts)
  return {
    inbox: groups.find((g) => g.key === 'needsYou')?.features ?? [],
    lanes: groups.filter((g) => g.key !== 'needsYou'),
  }
}

/**
 * The lanes a project can land you in (decision 4), in the rail's own order.
 * Up next, Drafts, Shipped and Archived are deliberately absent: entering a project used
 * to open `list.data[0]` — newest-created, lane-blind — which is how a parked
 * draft or a shipped feature's retrospective became the first thing you saw
 * (findings F10.4).
 */
const LANDING_LANES: readonly TriageKey[] = ['needsYou', 'working', 'idle']

/**
 * The feature to land on when entering a project with nothing stored, or `null`
 * for the project home — which is where a project with only drafts, shipped and
 * archived features lands, because none of those is work in motion.
 *
 * The rail already answers "what should I look at": this reads the same triage
 * order over the same list, so the workspace opens on the row the eye lands on.
 * A stored selection still wins over this, and a URL naming a feature wins over
 * both — both of those are decided by the caller.
 */
export function landingFeature(features: FeatureListItem[]): FeatureListItem | null {
  for (const lane of LANDING_LANES) {
    const first = features.find((f) => triageOf(f) === lane)
    if (first) return first
  }
  return null
}

// --- pipeline (sidebar mini-map + workspace stepper) -----------------------
