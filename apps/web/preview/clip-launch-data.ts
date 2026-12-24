import type { DesignEntry, Involvement, PushedQuestion, ReviewPackage, ScenarioEntry, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'
import { MODELS, PROJECT_NAME, REPO_PATH } from './clip-renewal-data'

/**
 * The launch film's sample (clip-launch.tsx): pagekiln, the made-up writing
 * app of the demo clips, getting team plans in one morning. You ask once; it
 * becomes three features, each with how much it will involve you; one asks its
 * questions while it works; the Seats page is shaped, built, reviewed,
 * test-driven and merged. Every name, file and line here is made up.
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
export const SCENES = ['say', 'levels', 'ask', 'design', 'review', 'drive', 'merge', 'merged'] as const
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
export const PIECES = [CHARGE, SEATS, INVITE]
/** How much each one involves you, as the agent sets it: the harder the piece, the more it asks. You then set the invites to "Nothing". */
export const LEVELS: Record<string, Involvement> = { [CHARGE.id]: 'everything', [SEATS.id]: 'designsAndResult', [INVITE.id]: 'resultOnly' }

/** The feature a scene stands in, or null where it stands in the epic's chat. */
export const FEATURE_OF: Record<Scene, Piece | null> = {
  say: null,
  levels: null,
  ask: CHARGE,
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
  /** The open design draws its new version with this line, as the dev server's hot update does. */
  hotUpdate?: boolean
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
// Answer while it works: the billing lead asks, and keeps working under you.

const ask = (id: string, title: string, question: string, context: string, options: string[]): PushedQuestion => ({
  id,
  title,
  question,
  context,
  pick: { answer: options[0]! },
  options: options.map((label) => ({ label })),
})
export const Q_FULL = ask('q_full', 'No seats left', 'What happens when every seat is taken?', 'Someone will hit this in their first week. Blocking them loses the sale.', ['Let them buy more', 'Turn the invite down', 'Put them on a waiting list'])
const Q_WHO = ask('q_who', 'Who buys seats', 'Who can buy more seats?', 'Each seat adds $12 a month to the bill.', ['Only the owner', 'Owner and admins', 'Anyone on the team'])
const Q_LEAVES = ask('q_leaves', 'An empty seat', 'Someone leaves mid-month. What about their seat?', 'You let teams buy more seats, so some will empty out again.', ['Keep it free for the next person', 'Refund the days left', 'Remove it right away'])
export const QUESTIONS = [Q_FULL, Q_WHO, Q_LEAVES]
/** Your answer to one question brings up the next: `at` counts from that answer. */
export const FOLLOW_UPS: Array<Beat & { after: string }> = [{ after: Q_FULL.id, at: 1500, event: { type: 'question_pushed', ...Q_LEAVES } }]

export const ASK_OPENING: Opening = [
  ...started(16 * MIN, 'charge', 'Charge a team for each seat it uses.'),
  [15 * MIN, read('docs/features/charge-per-seat/brief.md')],
  [14 * MIN, read('src/billing/plans.ts')],
  [12 * MIN, say('Each seat goes on one monthly bill. Starting with the price.')],
  [9 * MIN, edit('src/billing/seat-price.ts', 42)],
  [6 * MIN, ran('bun test src/billing')],
]
/** The work that never stops: it runs on above the open questions, a line about every second. */
const WORK: ThreadEventBody[] = [
  read('src/billing/invoice.ts'),
  edit('src/billing/invoice.ts', 31),
  ran('bun test src/billing'),
  edit('src/billing/monthly-bill.ts', 58),
  ran('bun run typecheck'),
  say('The monthly bill adds up. Now the day someone joins.'),
  edit('src/billing/part-month.ts', 47),
  ran('bun test src/billing'),
  edit('src/billing/buy-seats.ts', 64),
  ran('bun test src/billing'),
  read('src/team/members.ts'),
  edit('src/team/members.ts', 19),
  ran('bun run typecheck'),
]
export const ASK_TIMELINE: Beat[] = [
  { at: 450, event: { type: 'question_pushed', ...Q_FULL } },
  { at: 1000, event: { type: 'question_pushed', ...Q_WHO } },
  ...WORK.map((event, i) => ({ at: 250 + i * 1000, event })),
]

// ---------------------------------------------------------------------------
// Shape it first: the Seats page, shown before it is built.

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
  [12 * MIN, say('Drawing the page in your app first, before any of it is real.')],
  [6 * MIN, edit('src/settings/SeatsPage.design.tsx', 96)],
]
/** The design lands in the chat; the film then opens it. */
export const DESIGN_TIMELINE: Beat[] = [
  { at: 150, event: { type: 'design_shown', designId: 'dsn_seats', featureId: SEATS.id } },
  { at: 350, event: say('Here is the Seats page, before I build it.\n\nI left the layout open: try both in its Tweaks menu.') },
  { at: 500, event: { type: 'turn_ended', reason: 'end_turn' } },
]
/** What you ask for once you have seen the team full, and what the agent does about it: `at` counts from your message. */
export const CHANGE_ASK = 'That warning is too easy to miss. Make it red, with a Buy seats button.'
export const CHANGE_TIMELINE: Beat[] = [
  { at: 150, event: { type: 'turn_started' } },
  { at: 500, event: read('src/settings/SeatsPage.design.tsx') },
  { at: 1150, event: edit('src/settings/SeatsPage.design.tsx', 14), hotUpdate: true },
  { at: 1950, event: say('Done. It is red now, and it sells the seat.') },
  { at: 2100, event: { type: 'turn_ended', reason: 'end_turn' } },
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
const scenario = (slug: string, name: string, order: number, check: string) => ({
  file: `.runcastle/scenarios/seats/${slug}.ts`,
  name,
  group: 'Seats',
  own: true,
  hasCall: false,
  /** The lead handed it to you when it said ready, with the one thing to check there. */
  handed: { order, check },
})
export const FULL = scenario('every-seat-taken', 'Every seat taken', 0, 'Inviting offers to buy more.')
export const ONE_LEFT = scenario('one-seat-left', 'One seat left', 1, 'The next invite takes the last seat.')
export const DECLINED = scenario('card-declined', 'Card declined', 2, 'No seat is added, and it says why.')
export const SCENARIOS = [FULL, ONE_LEFT, DECLINED] satisfies ScenarioEntry[]
/** Where a scenario's landing opens pagekiln. */
export const entryUrl = (file: string) => `${APP_URL}/settings/seats?scenario=${/([\w-]+)\.ts$/.exec(file)![1]}`
export const seedOutput = (file: string) => [`$ bun ${file}`, 'creating the team Inkwell … ok', 'filling its seats … ok', 'signing in as the owner … ok']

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
      check: FULL.handed.check,
      shots: [shot('full', 'Every seat taken'), shot('bought', 'One more seat bought')],
      calls: [],
    },
    { id: 'g2', name: ONE_LEFT.name, file: ONE_LEFT.file, check: ONE_LEFT.handed.check, shots: [shot('one-left', 'One seat left')], calls: [] },
    { id: 'g3', name: DECLINED.name, file: DECLINED.file, check: DECLINED.handed.check, shots: [shot('declined', 'Card declined')], calls: [] },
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
/** The review's own recording, which launch/film.mjs films first: how many pictures a second, and how long the player says it is. */
export const RECORDING = { fps: 20, seconds: 31, speed: 1.5 }
export const REVIEW_LINE = 'The review used every part of it and found nothing wrong. Your turn.'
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
  // The line sits above the package, so it comes first: the package then stays where the film clicks it.
  { at: 300, event: say(REVIEW_LINE) },
  { at: 500, event: { type: 'review_package', ticketId: PACKAGE.ticketId, featureId: SEATS.id } },
  { at: 600, event: { type: 'turn_ended', reason: 'end_turn' } },
]
/** The same chat once that timeline has played, for the scenes after it. */
export const REVIEWED_OPENING: Opening = [...REVIEW_OPENING, ...REVIEW_TIMELINE.map((b): [number, ThreadEventBody] => [11 * MIN, b.event])]

/** After "Drive": how long the drive spends starting the app, then setting the scenario up. */
export const DRIVE_STEPS = { starting: 300, seedLine: 170 }

// ---------------------------------------------------------------------------
// Merge.

const merged = (p: Piece, by: 'you' | 'runcastle'): ThreadEventBody => ({
  type: 'prompt',
  id: `p_merged_${p.id}`,
  source: 'runcastle',
  text: `[runcastle] ${p.title} merged into ${EPIC_BRANCH}.`,
  display: { news: [{ featureId: p.id, title: p.title, events: [{ tone: 'done', words: `Merged by ${by}` }] }] },
})
/** The epic's chat once the plan is in, `ago` before the scene. */
const planned = (ago: number): Opening => [
  [ago, { type: 'model', model: MODEL.id, label: MODEL.label }],
  [ago, { type: 'process', state: 'running' }],
  [ago, { type: 'prompt', id: 'p_ask', text: ASK, source: 'human' }],
  [ago, { type: 'turn_started' }],
  ...PIECES.map((p): [number, ThreadEventBody] => [ago, { type: 'feature_acted', featureId: p.id, title: p.title, action: 'created' }]),
  [ago, say(PLAN_REPLY)],
  [ago, { type: 'turn_ended', reason: 'end_turn' }],
]
/** The end of the morning: the invites merged themselves an hour ago, and you just merged the billing. */
export const MERGED_OPENING: Opening = [...planned(168 * MIN), [64 * MIN, merged(INVITE, 'runcastle')], [1 * MIN, merged(CHARGE, 'you')]]
/** The merge you just made lands. */
export const MERGED_TIMELINE: Beat[] = [{ at: 550, event: merged(SEATS, 'you') }]

export const OPENING_OF: Record<Scene, Opening> = {
  say: [],
  levels: planned(1 * MIN),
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
  const all = { chatId: EPIC, baseBranch: EPIC_BRANCH, working: true, involvement: LEVELS[p.id], liveSession: { status: 'live', awaitingInput: false }, createdAt, ...over } as Partial<FeatureListItem>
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
