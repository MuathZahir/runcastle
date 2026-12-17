import type { Involvement, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'
import { MODELS, PROJECT_NAME, REPO_PATH } from './clip-renewal-data'

/**
 * The Involve me in clip's sample (clip-involve-me-in.tsx): pagekiln again, the
 * made-up writing app of the test drive clip. You ask the orchestrator on the
 * project's home to plan team plans; it makes the epic "Team plans" with four
 * features, each at the level it picked. You change one, set the whole epic to
 * Nothing, and the night runs sped up: three are reviewed and merged by
 * runcastle one after another, and the fourth stops on the live payment key.
 * Every name, file and line here is made up.
 *
 * To retime the clip, edit {@link PLAN_TIMELINE} and {@link NIGHT} only.
 */

const now = Date.now()
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const PROJECT_ID = 'proj_1'
export { MODELS, PROJECT_NAME, REPO_PATH }

/** The chat you type into: a New chat on the home, then the epic "Team plans". */
export const EPIC = 'chat_team'
export const EPIC_TITLE = 'Team plans'
export const EPIC_BRANCH = 'epic/team-plans'

/** What you ask. */
export const ASK = 'Plan team plans: seats, invites, a bill per seat, and rename Workspace to Team.'

/** The four features the orchestrator cuts, in the order it makes them, each at the level it picked. */
export const PLANNED: Array<{ id: string; title: string; level: Involvement }> = [
  { id: 'feat_rename', title: 'Rename Workspace to Team', level: 'nothing' },
  { id: 'feat_invite', title: 'Invite people by email', level: 'resultOnly' },
  { id: 'feat_seats', title: 'Seats page', level: 'designsAndResult' },
  { id: 'feat_charge', title: 'Charge the team per seat', level: 'everything' },
]
export const CHARGE = PLANNED[3]!

/** What "Charge the team per seat" stops on in the morning. */
export const CHARGE_WHY = 'Add the live payment key to go on.'

// ---------------------------------------------------------------------------
// The orchestrator's turn after you ask.

/** One line of the epic chat, `at` milliseconds after the message was sent. */
export interface Beat {
  at: number
  event: ThreadEventBody
  /** From this line on, the feature `made` exists (working, at its level) and the chat is the epic. */
  made?: string
}

export const PLAN_REPLY =
  'Four features in **Team plans**. The rename is small, so it never stops you. The bill per seat touches money, so it asks you about everything.'

export const PLAN_TIMELINE: Beat[] = [
  { at: 300, event: { type: 'turn_started' } },
  ...PLANNED.map((p, i) => ({
    at: 1300 + i * 550,
    event: { type: 'feature_acted', featureId: p.id, title: p.title, action: 'created' } as ThreadEventBody,
    made: p.id,
  })),
  { at: 3700, event: { type: 'agent_text', messageId: '', text: PLAN_REPLY } },
  { at: 4000, event: { type: 'turn_ended', reason: 'end_turn' } },
]

/**
 * The night, sped up, from the moment the epic was set to Nothing: each of the
 * first three gets its review, then runcastle merges it into the epic's
 * branch; the bill per seat stops on the live key.
 */
export type NightStep =
  | { at: number; featureId: string; to: 'review' }
  | { at: number; featureId: string; to: 'merged'; hoursAgo: number }
  | { at: number; featureId: string; to: 'needs' }

export const NIGHT: NightStep[] = [
  { at: 1400, featureId: 'feat_rename', to: 'review' },
  { at: 2900, featureId: 'feat_rename', to: 'merged', hoursAgo: 7 },
  { at: 3600, featureId: 'feat_invite', to: 'review' },
  { at: 5100, featureId: 'feat_invite', to: 'merged', hoursAgo: 5 },
  { at: 5800, featureId: 'feat_seats', to: 'review' },
  { at: 7300, featureId: 'feat_seats', to: 'merged', hoursAgo: 3 },
  { at: 8000, featureId: CHARGE.id, to: 'needs' },
]

// ---------------------------------------------------------------------------
// The project's other work: two epics, a few features in motion, three shipped.

const WRITING = 'chat_writing'
const SHARING = 'chat_sharing'

function epic(id: string, title: string, color: ThreadEntry['color'], icon: ThreadEntry['icon'], ago: number): ThreadEntry {
  return {
    id,
    title,
    role: 'project',
    state: 'idle',
    createdAt: now - 3 * DAY,
    updatedAt: now - ago,
    runtime: 'claude-code',
    epicNamed: true,
    need: null,
    color,
    ...(icon ? { icon } : {}),
    epicBranch: `epic/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  }
}

export const OTHER_EPICS: ThreadEntry[] = [
  epic(WRITING, 'Writing tools', 'teal', 'book', 20 * MIN),
  epic(SHARING, 'Sharing', 'violet', 'users', 2 * HOUR),
]

/** The epic you ask in: a New chat until its first feature, then "Team plans". */
export function teamEpic(named: boolean, state: ThreadEntry['state'], at: number, offMain: number): ThreadEntry {
  return {
    id: EPIC,
    title: named ? EPIC_TITLE : 'New chat',
    role: 'project',
    state,
    createdAt: at,
    updatedAt: now + (state === 'working' ? 1 : 0),
    lastHumanAt: at,
    runtime: 'claude-code',
    need: null,
    ...(named ? { epicNamed: true, color: 'amber' as const, icon: 'users' as const, epicBranch: EPIC_BRANCH, featuresOffMain: offMain } : {}),
  }
}

function f(id: string, title: string, over: Partial<FeatureListItem>, ago: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return { ...listItem({ id, slug, lastActivityAt: now - ago, ...over }), title, branch: `feature/${slug}`, ...over } as FeatureListItem
}

export const OTHER_FEATURES: FeatureListItem[] = [
  f('feat_pdf', 'Export to PDF', { working: true, chatId: WRITING, workerProgress: { counted: 3, landed: 1 } }, 4 * MIN),
  f('feat_goals', 'Word count goals', { chatId: WRITING }, 50 * MIN),
  f('feat_shared', 'Shared drafts', { working: true, chatId: SHARING }, 12 * MIN),
  ...['Sign in with Google', 'Draft history', 'Dark mode'].map((t, i) =>
    f(`feat_s${i}`, t, { status: 'shipped', chatId: i === 1 ? WRITING : null }, (4 + i * 3) * DAY),
  ),
]

/** Where one of the four stands: being built, under review, merged, or stopped on you. */
export type Stage = 'working' | 'review' | 'merged' | 'needs'

/** One of the four planned features, at `stage` and `level`. */
export function planned(id: string, stage: Stage, level: Involvement, madeAt: number): FeatureListItem {
  const p = PLANNED.find((x) => x.id === id)!
  return f(
    id,
    p.title,
    {
      chatId: EPIC,
      baseBranch: EPIC_BRANCH,
      involvement: level,
      createdAt: madeAt,
      status: stage === 'merged' ? 'shipped' : 'active',
      working: stage === 'working' || stage === 'review',
      need: stage === 'needs' ? { why: CHARGE_WHY, since: Date.now(), threadId: `${id}_main`, by: 'agent' } : null,
      liveSession: { status: 'live', awaitingInput: stage === 'needs' },
    } as Partial<FeatureListItem>,
    0,
  )
}

/** A feature's Review worker, live while it reviews. */
export function reviewWorker(featureId: string, at: number): unknown {
  const p = PLANNED.find((x) => x.id === featureId)!
  const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  return {
    id: `worker_review_${featureId}`,
    featureId,
    projectId: PROJECT_ID,
    label: 'Review',
    purpose: 'Review the feature against its brief',
    kind: 'review',
    goal: 'Review the feature against its brief',
    doneWhen: '',
    status: 'working',
    startedBy: 'lead',
    model: 'claude-opus-5-5',
    runtime: 'claude-code',
    branch: `feature/${slug}`,
    featureBranch: `feature/${slug}`,
    failure: null,
    createdAt: at,
    updatedAt: at,
    need: null,
    turnRunning: true,
    heldBy: null,
    previewPath: null,
  }
}
