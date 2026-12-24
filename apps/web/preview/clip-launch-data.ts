import type { DesignEntry, PushedQuestion, ReviewPackage, ScenarioEntry, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'
import { MODELS, PROJECT_NAME, REPO_PATH } from './clip-renewal-data'

/**
 * The launch film's sample (clip-launch.tsx): pagekiln, the made-up writing
 * app of the demo clips, getting team plans in one morning. You ask once; it
 * becomes three features; one asks what happens when every seat is taken; the
 * Seats page is shown, built, reviewed, test-driven and merged. Every name,
 * file and line here is made up.
 *
 * To retime a scene, edit its timeline here and its run in
 * scripts/social-studio/launch/film.mjs.
 */

const now = Date.now()
const SEC = 1000
const MIN = 60 * SEC
const DAY = 24 * 60 * MIN

export { MODELS, PROJECT_NAME, REPO_PATH }

/** The film's scenes that show the app, in order. */
export const SCENES = ['say', 'ask', 'design', 'review', 'drive', 'merge', 'merged'] as const
export type Scene = (typeof SCENES)[number]

export const EPIC = 'chat_team'
export const EPIC_TITLE = 'Team plans'
export const EPIC_BRANCH = 'epic/team-plans'

/** What you ask, word for word the opening's own request. */
export const ASK = 'Add team plans: invite people, and pay per seat.'

export interface Piece {
  id: string
  slug: string
  title: string
  lead: string
}
const piece = (key: string, title: string): Piece => ({
  id: `feat_${key}`,
  slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  title,
  lead: `${key}_main`,
})
export const INVITE = piece('invite', 'Invite people by email')
export const SEATS = piece('seats', 'Seats page')
export const CHARGE = piece('charge', 'Charge per seat')
export const PIECES = [INVITE, SEATS, CHARGE]

/** The feature a scene stands in, or null where it stands in the epic's chat. */
export const FEATURE_OF: Record<Scene, Piece | null> = {
  say: null,
  ask: INVITE,
  design: SEATS,
  review: SEATS,
  drive: SEATS,
  merge: SEATS,
  merged: null,
}

// ---------------------------------------------------------------------------
// Lines of a chat.

/** One line of a chat, `at` milliseconds after the moment that starts its timeline. */
export interface Beat {
  at: number
  event: ThreadEventBody
  /** From this line on, this feature exists. */
  made?: string
}

/** A chat as its scene opens, each body with how long before the scene it happened. */
export type Opening = Array<[ago: number, body: ThreadEventBody]>

type Call = Extract<ThreadEventBody, { type: 'tool' }>['call']
const tool = (kind: Call['kind'], title: string, over: Partial<Call> = {}): ThreadEventBody => ({
  type: 'tool',
  call: { id: '', kind, title, status: 'completed', ...over },
})
const read = (path: string) => tool('read', `Read ${path}`)
const ran = (command: string) => tool('execute', `Run ${command}`)
const edit = (path: string, added: number): ThreadEventBody =>
  tool('edit', `Edit ${path}`, { diff: { path, lines: Array.from({ length: added }, (_, i) => ({ op: '+' as const, text: `new ${i}` })) } })
const say = (text: string): ThreadEventBody => ({ type: 'agent_text', messageId: '', text })

const MODEL = MODELS.models[0]!
/** How every feature's chat starts: the epic hands the lead its piece. */
const started = (ago: number, id: string, text: string): Opening => [
  [ago, { type: 'model', model: MODEL.id, label: MODEL.label }],
  [ago, { type: 'process', state: 'running' }],
  [ago, { type: 'prompt', id: `p_${id}`, source: 'runcastle', text, display: { orchestrator: [{ text }] } }],
  [ago, { type: 'turn_started' }],
]

// ---------------------------------------------------------------------------
// Say it once: the epic's turn after you ask.

export const PLAN_REPLY = 'Three features in **Team plans**. An agent is on each one.'
export const PLAN_TIMELINE: Beat[] = [
  { at: 250, event: { type: 'turn_started' } },
  ...PIECES.map((p, i) => ({
    at: 900 + i * 650,
    event: { type: 'feature_acted', featureId: p.id, title: p.title, action: 'created' } as ThreadEventBody,
    made: p.id,
  })),
  { at: 3000, event: say(PLAN_REPLY) },
  { at: 3300, event: { type: 'turn_ended', reason: 'end_turn' } },
]

// ---------------------------------------------------------------------------
// Answer, and it goes on: the invites' lead asks, and keeps working.

export const QUESTION: PushedQuestion = {
  id: 'q_full',
  title: 'No seats left',
  question: 'What happens when every seat is taken?',
  context: 'Someone will hit this in their first week. Blocking them loses the sale.',
  pick: { answer: 'Let them buy more' },
  options: [{ label: 'Let them buy more' }, { label: 'Turn the invite down' }, { label: 'Put them on a waiting list' }],
}
export const ASK_OPENING: Opening = [
  ...started(16 * MIN, 'invite', 'Let a team invite people by email.'),
  [15 * MIN, read('docs/features/invite-people-by-email/brief.md')],
  [14 * MIN, read('src/team/members.ts')],
  [12 * MIN, say('Invites need a link that expires, and a seat to land in. Starting with the link.')],
  [9 * MIN, edit('src/team/invite-link.ts', 42)],
  [6 * MIN, ran('bun test src/team')],
]
/** The work that never stops: it runs on under the open question and after the answer. */
export const ASK_TIMELINE: Beat[] = [
  { at: 200, event: read('src/team/invite.ts') },
  { at: 900, event: { type: 'question_pushed', ...QUESTION } },
  { at: 1700, event: edit('src/team/invite.ts', 31) },
  { at: 2700, event: ran('bun test src/team') },
  { at: 3700, event: edit('src/team/InviteForm.tsx', 58) },
  { at: 4700, event: ran('bun run typecheck') },
]
/** After your answer, `at` from the answer. */
export const ANSWERED_TIMELINE: Beat[] = [
  { at: 450, event: say('Then a full team gets a **Buy seats** button. Adding it now.') },
  { at: 1150, event: edit('src/team/seat-limit.ts', 24) },
  { at: 1950, event: ran('bun test src/team') },
  { at: 2750, event: edit('src/team/InviteForm.tsx', 17) },
  { at: 3550, event: ran('bun run typecheck') },
]

// ---------------------------------------------------------------------------
// See it first: the Seats page, shown before it is built.

/** The design pass-through's port, answered by launch/film.mjs with clip-launch-seats.html. */
export const PASS_PORT = 4629
export const DESIGN_PATH = '/settings/seats'
export const design = (state: 'waiting' | 'approved', isNew: boolean, report: DesignEntry['report']): DesignEntry => ({
  id: 'dsn_seats',
  title: 'Seats page',
  path: DESIGN_PATH,
  state,
  ...(state === 'approved' ? { approvedBy: 'human' as const } : {}),
  isNew,
  shownAt: now - 1 * MIN,
  report,
})
export const DESIGN_OPENING: Opening = [
  ...started(37 * MIN, 'seats', 'Build the Seats page: who is on the team, and how many seats are used.'),
  [36 * MIN, read('docs/features/seats-page/brief.md')],
  [30 * MIN, read('src/settings/SettingsLayout.tsx')],
  [12 * MIN, say('First, what a team sees: who has a seat, and what a full team looks like.')],
  [6 * MIN, edit('src/settings/SeatsPage.design.tsx', 96)],
]
/** The design lands in the chat; the film then opens it. */
export const DESIGN_TIMELINE: Beat[] = [
  { at: 150, event: { type: 'design_shown', designId: 'dsn_seats', featureId: SEATS.id } },
  { at: 350, event: say('Before I build, here is the Seats page.\n\nApprove it and I start building, or tell me what to change.') },
  { at: 500, event: { type: 'turn_ended', reason: 'end_turn' } },
]
export const APPROVED_TIMELINE: Beat[] = [
  { at: 700, event: { type: 'turn_started' } },
  { at: 900, event: say('Approved. Building it now.') },
  { at: 1500, event: edit('src/settings/seats-api.ts', 36) },
]

// ---------------------------------------------------------------------------
// It tests itself: the review's package.

/** pagekiln, running on the branch: launch/film.mjs answers this address with clip-launch-seats.html. */
export const APP_URL = 'http://localhost:3000'
const scenario = (file: string, name: string): ScenarioEntry => ({ file: `.runcastle/scenarios/seats/${file}`, name, group: 'Seats', own: true, hasCall: false })
export const FULL = scenario('every-seat-taken.ts', 'Every seat taken')
export const ONE_LEFT = scenario('one-seat-left.ts', 'One seat left')
export const SCENARIOS: ScenarioEntry[] = [FULL, ONE_LEFT]
export const SEED_OUTPUT = [`$ bun ${FULL.file}`, 'creating the team Inkwell … ok', 'filling 5 of 5 seats … ok', 'signing in as the owner … ok']

/** The review's pictures: screenshots of the Seats page the film takes as it sets up (launch/film.mjs answers these addresses). */
const shot = (id: string, caption: string) => ({ id, src: `/launch-shots/${id}.png`, caption })
export const PACKAGE: ReviewPackage = {
  ticketId: 'worker_review',
  featureId: SEATS.id,
  seq: null,
  round: null,
  passKind: 'review',
  verdict: 'Verified on a test drive: a full team is asked to buy more seats, and buying one opens invites again.',
  account: 'The Seats page shows who is on the team and how many seats are used.',
  commitsSince: 0,
  hasWalkthrough: true,
  groups: [
    {
      id: 'g1',
      name: FULL.name,
      file: FULL.file,
      check: 'Inviting asks you to buy more.',
      shots: [shot('full', 'Every seat taken'), shot('bought', 'One more seat bought')],
      calls: [],
    },
    { id: 'g2', name: ONE_LEFT.name, file: ONE_LEFT.file, check: 'Invite still works.', shots: [shot('one-left', 'One seat left')], calls: [] },
  ],
  findings: [],
  empty: null,
}
export const WALKTHROUGH = {
  ticketId: PACKAGE.ticketId,
  seq: null,
  passKind: 'review',
  reviewMode: 'drive',
  reviewVerdict: 'verified',
  reviewVerdictReason: null,
  reviewedCommit: 'c81f4a2',
  completedAt: now,
  landedSince: 0,
  hasVideo: true,
  videoUrl: '/launch-shots/walkthrough.webm',
  gateRun: null,
}
export const REVIEW_LINE = 'It filled every seat and found nothing wrong. Try it yourself.'
export const REVIEW_OPENING: Opening = [
  ...started(136 * MIN, 'seats', 'Build the Seats page: who is on the team, and how many seats are used.'),
  [90 * MIN, edit('src/settings/seats-api.ts', 36)],
  [60 * MIN, edit('src/settings/SeatsPage.tsx', 118)],
  [40 * MIN, edit('src/settings/BuySeats.tsx', 64)],
  [20 * MIN, ran('bun test')],
  [12 * MIN, say("It's built. A review is using it now, the way a customer would.")],
  [12 * MIN, { type: 'turn_ended', reason: 'end_turn' }],
]
export const REVIEW_TIMELINE: Beat[] = [
  { at: 100, event: { type: 'prompt', id: 'p_review', source: 'runcastle', text: 'The review finished: verified on a test drive, no defects.' } },
  { at: 200, event: { type: 'turn_started' } },
  { at: 900, event: { type: 'review_package', ticketId: PACKAGE.ticketId, featureId: SEATS.id } },
  { at: 1700, event: say(REVIEW_LINE) },
  { at: 2000, event: { type: 'turn_ended', reason: 'end_turn' } },
]
/** The same chat once that timeline has played, for the scenes after it. */
export const REVIEWED_OPENING: Opening = [...REVIEW_OPENING, ...REVIEW_TIMELINE.map((b): [number, ThreadEventBody] => [11 * MIN, b.event])]

/** After "Drive": how long the drive spends starting the app, then setting the scenario up. */
export const DRIVE_STEPS = { starting: 350, seedLine: 260 }

// ---------------------------------------------------------------------------
// Merge.

const merged = (p: Piece): ThreadEventBody => ({
  type: 'prompt',
  id: `p_merged_${p.id}`,
  source: 'runcastle',
  text: `[runcastle] ${p.title} merged into ${EPIC_BRANCH}.`,
  display: { news: [{ featureId: p.id, title: p.title, events: [{ tone: 'done', words: 'Merged by you' }] }] },
})
/** The epic's chat at the end of the morning: the other two are in already. */
export const MERGED_OPENING: Opening = [
  [168 * MIN, { type: 'model', model: MODEL.id, label: MODEL.label }],
  [168 * MIN, { type: 'process', state: 'running' }],
  [168 * MIN, { type: 'prompt', id: 'p_ask', text: ASK, source: 'human' }],
  [168 * MIN, { type: 'turn_started' }],
  ...PIECES.map((p): [number, ThreadEventBody] => [168 * MIN, { type: 'feature_acted', featureId: p.id, title: p.title, action: 'created' }]),
  [168 * MIN, say(PLAN_REPLY)],
  [168 * MIN, { type: 'turn_ended', reason: 'end_turn' }],
  [64 * MIN, merged(INVITE)],
  [31 * MIN, merged(CHARGE)],
]
/** The merge you just made lands. */
export const MERGED_TIMELINE: Beat[] = [{ at: 550, event: merged(SEATS) }]

export const OPENING_OF: Record<Scene, Opening> = {
  say: [],
  ask: ASK_OPENING,
  design: DESIGN_OPENING,
  review: REVIEW_OPENING,
  drive: REVIEWED_OPENING,
  merge: REVIEWED_OPENING,
  merged: MERGED_OPENING,
}

// ---------------------------------------------------------------------------
// The lists the app reads.

export type Need = NonNullable<FeatureListItem['need']>
export const designNeed = (): Need => ({ why: 'Approve the Seats page design, or tell me what to change.', since: now - 1 * MIN, threadId: SEATS.lead, by: 'agent' })
export const readyNeed = (since: number): Need => ({ why: `Ready to test · ${FULL.name}`, since, threadId: SEATS.lead, by: 'agent', seen: true }) as Need

export function row(p: Piece, over: Partial<FeatureListItem>, createdAt = now - 160 * MIN): FeatureListItem {
  const all = { chatId: EPIC, baseBranch: EPIC_BRANCH, working: true, liveSession: { status: 'live', awaitingInput: false }, createdAt, ...over } as Partial<FeatureListItem>
  return { ...listItem({ id: p.id, slug: p.slug, lastActivityAt: now, ...all }), title: p.title, branch: `feature/${p.slug}`, ...all } as FeatureListItem
}
/** What pagekiln shipped before. */
export const SHIPPED = ['Sign in with Google', 'Draft history', 'Dark mode'].map((title, i) =>
  row({ id: `feat_s${i}`, slug: `s${i}`, title, lead: `s${i}_main` }, { chatId: null, status: 'shipped', working: false, lastActivityAt: now - (4 + i * 3) * DAY }),
)

export function featureFull(f: FeatureListItem): RouterOutputs['feature']['get'] {
  return {
    feature: { ...f, oneLiner: f.title, createdAt: now - 160 * MIN },
    tickets: [],
    sessions: [],
    runs: [],
    docs: [{ relPath: 'brief.md', title: 'Brief', updatedAt: now - 160 * MIN }],
    preview: null,
    dependsOn: [],
    blocks: [],
    upNextProblem: null,
    working: f.working,
    need: f.need,
    limitUntil: null,
  } as unknown as RouterOutputs['feature']['get']
}

export const leadChat = (p: Piece, state: ThreadEntry['state'], need: Need | null, updatedAt: number): ThreadEntry => ({
  id: p.lead,
  title: p.title,
  role: 'main',
  state,
  createdAt: now - 160 * MIN,
  updatedAt,
  runtime: 'claude-code',
  need,
})

/** The chat you ask in: a New chat until its first feature, then "Team plans". */
export const epicChat = (named: boolean, state: ThreadEntry['state'], offMain: number): ThreadEntry => ({
  id: EPIC,
  title: named ? EPIC_TITLE : 'New chat',
  role: 'project',
  state,
  createdAt: now,
  updatedAt: now,
  lastHumanAt: now,
  runtime: 'claude-code',
  need: null,
  ...(named ? { epicNamed: true, color: 'amber' as const, icon: 'users' as const, epicBranch: EPIC_BRANCH, featuresOffMain: offMain } : {}),
})
