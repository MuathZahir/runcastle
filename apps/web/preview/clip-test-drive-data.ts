import type { ReviewPackage, ScenarioEntry, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'

/**
 * The test drive clip's sample (clip-test-drive.tsx): pixelpond, a made-up app
 * that makes pictures and charges a credit for each. Its feature "Buy credits
 * when you run out" was built and its review is running as the clip opens. The
 * review finishes, the lead shows its package (the review's own recording and
 * pictures, and three scenarios to drive), and the human drives "0 credits
 * left". Every name, file and line here is made up.
 *
 * To retime the clip, edit {@link TIMELINE} and {@link DRIVE_STEPS} only.
 */

const now = Date.now()
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const PROJECT_NAME = 'pixelpond'
export const REPO_PATH = '/home/you/code/pixelpond'

export const CREDITS = { id: 'feat_credits', slug: 'buy-credits-when-you-run-out', title: 'Buy credits when you run out' }
export const BRANCH = `feature/${CREDITS.slug}`
/** The feature's lead chat: the thread the clip plays in. */
export const LEAD = 'credits_main'

/** The made-up app the drive opens: a page of this preview server, so it loads. */
export const APP_URL = `${location.origin}/preview/clip-test-drive-app.html`

// ---------------------------------------------------------------------------
// The scenarios: ready-made states of pixelpond the drive can land on.

const scenario = (file: string, name: string): ScenarioEntry => ({ file: `.runcastle/scenarios/credits/${file}`, name, group: 'Credits', own: true, hasCall: false })

export const ZERO = scenario('zero-credits.ts', '0 credits left')
export const DECLINED = scenario('card-declined.ts', 'Card declined')
export const FIRST = scenario('first-purchase.ts', 'First purchase')
export const SCENARIOS: ScenarioEntry[] = [ZERO, DECLINED, FIRST]

/** What the scenario prints while it sets pixelpond up, line by line. */
export const SEED_OUTPUT = [
  `$ bun ${ZERO.file}`,
  'creating user ana@example.com … ok',
  'confirming email … ok',
  'setting credits to 0 … ok',
  'signing in … ok',
]

// ---------------------------------------------------------------------------
// The review package.

/** A made-up screenshot of pixelpond, at a desktop's proportions. */
function picture(body: string, credits: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 1440 900" font-family="system-ui, sans-serif">
<rect width="1440" height="900" fill="#f6f7f9"/>
<rect width="1440" height="84" fill="#fff"/><rect y="84" width="1440" height="2" fill="#e3e6ea"/>
<circle cx="72" cy="42" r="16" fill="#3b5bdb"/><text x="100" y="52" fill="#1f2328" font-size="28" font-weight="700">pixelpond</text>
<rect x="1150" y="22" width="250" height="40" rx="20" fill="#eef1fb"/><text x="1275" y="49" fill="#3b5bdb" font-size="20" font-weight="600" text-anchor="middle">${credits}</text>
${body}
</svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

const BUY = picture(
  `<rect x="420" y="170" width="600" height="560" rx="20" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<text x="720" y="250" fill="#1f2328" font-size="40" font-weight="700" text-anchor="middle">You're out of credits</text>
<text x="720" y="296" fill="#6e7781" font-size="22" text-anchor="middle">Buy more to keep making pictures.</text>
<rect x="470" y="340" width="500" height="80" rx="12" fill="#fff" stroke="#3b5bdb" stroke-width="3"/><text x="500" y="390" fill="#1f2328" font-size="24">100 credits</text><text x="940" y="390" fill="#1f2328" font-size="24" text-anchor="end">$5</text>
<rect x="470" y="436" width="500" height="80" rx="12" fill="#fff" stroke="#c9ced4" stroke-width="2"/><text x="500" y="486" fill="#1f2328" font-size="24">500 credits</text><text x="940" y="486" fill="#1f2328" font-size="24" text-anchor="end">$20</text>
<rect x="470" y="580" width="500" height="76" rx="12" fill="#3b5bdb"/><text x="720" y="628" fill="#fff" font-size="26" font-weight="600" text-anchor="middle">Buy 100 credits</text>`,
  '0 credits',
)
const DECLINE = picture(
  `<rect x="420" y="170" width="600" height="560" rx="20" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<text x="720" y="250" fill="#1f2328" font-size="40" font-weight="700" text-anchor="middle">You're out of credits</text>
<rect x="470" y="300" width="500" height="80" rx="12" fill="#fff" stroke="#3b5bdb" stroke-width="3"/><text x="500" y="350" fill="#1f2328" font-size="24">100 credits</text><text x="940" y="350" fill="#1f2328" font-size="24" text-anchor="end">$5</text>
<rect x="470" y="420" width="500" height="90" rx="12" fill="#fdecec"/><text x="500" y="458" fill="#c92a2a" font-size="22" font-weight="600">Your card was declined.</text><text x="500" y="490" fill="#c92a2a" font-size="20">Nothing was charged. Try another card.</text>
<rect x="470" y="580" width="500" height="76" rx="12" fill="#3b5bdb"/><text x="720" y="628" fill="#fff" font-size="26" font-weight="600" text-anchor="middle">Try again</text>`,
  '0 credits',
)
const BOUGHT = picture(
  `<rect x="420" y="220" width="600" height="420" rx="20" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<circle cx="720" cy="330" r="48" fill="#e6f4ea"/><path d="M696 330 l16 16 l32 -34" stroke="#2f9e44" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<text x="720" y="440" fill="#1f2328" font-size="40" font-weight="700" text-anchor="middle">100 credits added</text>
<rect x="520" y="510" width="400" height="76" rx="12" fill="#3b5bdb"/><text x="720" y="558" fill="#fff" font-size="26" font-weight="600" text-anchor="middle">Make a picture</text>`,
  '100 credits',
)
const RECEIPT = picture(
  `<rect x="420" y="170" width="600" height="560" rx="20" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<text x="470" y="250" fill="#1f2328" font-size="36" font-weight="700">Receipt</text>
<text x="470" y="320" fill="#6e7781" font-size="22">100 credits</text><text x="970" y="320" fill="#1f2328" font-size="22" text-anchor="end">$5.00</text>
<rect x="470" y="350" width="500" height="2" fill="#e3e6ea"/>
<text x="470" y="400" fill="#1f2328" font-size="24" font-weight="700">Total</text><text x="970" y="400" fill="#1f2328" font-size="24" font-weight="700" text-anchor="end">$5.00</text>
<text x="470" y="470" fill="#6e7781" font-size="20">Sent to ana@example.com</text>`,
  '100 credits',
)

let shotN = 0
const shot = (caption: string, src: string) => ({ id: `shot_${++shotN}`, src, caption })

export const PACKAGE: ReviewPackage = {
  ticketId: 'worker_review',
  featureId: CREDITS.id,
  seq: null,
  round: null,
  passKind: 'review',
  verdict: 'Verified on a test drive: all three credit states work. Checks 2 of 2 passed. No defects found.',
  account:
    'At 0 credits, Generate opens the Buy credits screen. A declined card says so and charges nothing. A first purchase adds the credits and sends a receipt. Both checks (unit tests, typecheck) passed on this build.',
  commitsSince: 0,
  hasWalkthrough: true,
  groups: [
    {
      id: 'g1',
      name: ZERO.name,
      file: ZERO.file,
      check: 'Press Generate: the Buy credits screen opens.',
      shots: [shot('At 0 credits, the Buy credits screen', BUY)],
      calls: [],
    },
    {
      id: 'g2',
      name: DECLINED.name,
      file: DECLINED.file,
      check: 'Buy with the test card: it says the card was declined.',
      shots: [shot('A declined card, and nothing charged', DECLINE)],
      calls: [],
    },
    {
      id: 'g3',
      name: FIRST.name,
      file: FIRST.file,
      check: 'Buy 100 credits: the counter shows them at once.',
      shots: [shot('100 credits added', BOUGHT), shot('The receipt', RECEIPT)],
      calls: [],
    },
  ],
  findings: [],
  empty: null,
}

/** The review's recording, as the review route lists it. Never played in the clip: the card shows its tile. */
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
  videoUrl: `${APP_URL}#walkthrough.webm`,
  gateRun: null,
}

// ---------------------------------------------------------------------------
// The timeline.

type Call = Extract<ThreadEventBody, { type: 'tool' }>['call']

const tool = (kind: Call['kind'], title: string, over: Partial<Call> = {}): ThreadEventBody => ({
  type: 'tool',
  call: { id: '', kind, title, status: 'completed', ...over },
})
const say = (text: string): ThreadEventBody => ({ type: 'agent_text', messageId: '', text })

/** One line of the clip's timeline: what the lead logs, `at` milliseconds after `window.__clip.start()`. */
export interface Beat {
  at: number
  event: ThreadEventBody
  /** From this line on, the feature reads "Ready to test". */
  ready?: true
}

/** The lead's closing words; the clip waits for them before it moves on. */
export const CLOSING_LINE = 'The review drove all three states and found nothing wrong. Pick one and try it yourself.'

/**
 * The clip, in time order: the review finishes, the lead shows its package,
 * the feature turns Ready to test, and the lead says what to try.
 */
export const TIMELINE: Beat[] = [
  { at: 600, event: { type: 'prompt', id: 'p_review', source: 'runcastle', text: 'The review finished: verified on a test drive, no defects.' } },
  { at: 700, event: { type: 'turn_started' } },
  { at: 1500, event: tool('other', 'show_review_package') },
  { at: 2100, event: { type: 'review_package', ticketId: PACKAGE.ticketId, featureId: CREDITS.id }, ready: true },
  { at: 2900, event: say(CLOSING_LINE) },
  { at: 3300, event: { type: 'turn_ended', reason: 'end_turn' } },
]

/** After "Drive this": how long the drive spends starting the app, then setting the scenario up. */
export const DRIVE_STEPS = { starting: 1400, seedLine: 450 }

// ---------------------------------------------------------------------------
// The chat before the clip starts: the ask, the build, and the review under way.

const MODEL = { id: 'claude-opus-5-5', label: 'Opus 5.5' }

/** The log as the page opens, each body with how long before the clip's start it happened. */
export const OPENING: Array<[number, ThreadEventBody]> = [
  [40 * MIN, { type: 'model', model: MODEL.id, label: MODEL.label }],
  [40 * MIN, { type: 'process', state: 'running' }],
  [40 * MIN, { type: 'prompt', id: 'p_1', text: 'When someone runs out of credits, show them a screen to buy more.', source: 'human' }],
  [40 * MIN, { type: 'turn_started' }],
  [39 * MIN, { type: 'tool', call: { id: 'c_0a', kind: 'read', title: 'Read src/credits/balance.ts', status: 'completed' } }],
  [37 * MIN, { type: 'tool', call: { id: 'c_0b', kind: 'edit', title: 'Edit src/credits/BuyCredits.tsx', status: 'completed', diff: { path: 'src/credits/BuyCredits.tsx', lines: Array.from({ length: 64 }, (_, i) => ({ op: '+' as const, text: `new ${i}` })) } } }],
  [33 * MIN, { type: 'tool', call: { id: 'c_0c', kind: 'edit', title: 'Edit .runcastle/scenarios/credits/zero-credits.ts', status: 'completed', diff: { path: ZERO.file, lines: Array.from({ length: 22 }, (_, i) => ({ op: '+' as const, text: `new ${i}` })) } } }],
  [30 * MIN, { type: 'tool', call: { id: 'c_0d', kind: 'execute', title: 'Run bun test', status: 'completed' } }],
  [6 * MIN, { type: 'agent_text', messageId: 'm_0', text: "It's built, with three ready-made states to test it in. A review is test-driving each one now." }],
  [6 * MIN, { type: 'turn_ended', reason: 'end_turn' }],
]

export const MODELS = { runtime: 'claude-code', models: [MODEL], current: MODEL.id }

// ---------------------------------------------------------------------------
// The sidebar: the project's other features, in mixed states.

type Need = NonNullable<FeatureListItem['need']>

const need = (why: string, threadId: string, ago: number): Need => ({ why, since: now - ago, threadId, by: 'agent' })

function f(id: string, title: string, over: Partial<FeatureListItem>, ago: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return { ...listItem({ id, slug, lastActivityAt: now - ago, ...over }), title, branch: `feature/${slug}`, ...over } as FeatureListItem
}

/** The need "Ready to test" reads from: the lead declared ready on its first scenario. */
export const readyNeed = (since: number): Need => ({ why: `Ready to test · ${ZERO.name}`, since, threadId: LEAD, by: 'agent', seen: true } as Need)

/** Every feature of pixelpond, Buy credits with `credits` over its defaults. */
export function features(credits: Partial<FeatureListItem>): FeatureListItem[] {
  return [
    f(CREDITS.id, CREDITS.title, { working: true, ...credits }, 1 * MIN),
    f('feat_styles', 'Style presets', { working: true, workerProgress: { counted: 3, landed: 1 } }, 4 * MIN),
    f('feat_share', 'Share a picture by link', { need: need('Public links, or signed-in only?', 'share_main', 12 * MIN) }, 12 * MIN),
    f('feat_upscale', 'Upscale to 4K', {}, 50 * MIN),
    f('feat_teams', 'Team workspaces', { status: 'draft' }, 2 * DAY),
    ...['Sign in with Google', 'Picture history', 'Dark mode'].map((t, i) => f(`feat_s${i}`, t, { status: 'shipped' }, (4 + i * 3) * DAY)),
  ]
}

export function creditsFull(row: FeatureListItem): RouterOutputs['feature']['get'] {
  return {
    feature: { ...row, oneLiner: 'A screen to buy credits when you run out.', createdAt: now - 3 * HOUR },
    tickets: [],
    sessions: [],
    runs: [],
    docs: [{ relPath: 'brief.md', title: 'Brief', updatedAt: now - 40 * MIN }],
    preview: null,
    dependsOn: [],
    blocks: [],
    upNextProblem: null,
    working: row.working,
    need: row.need,
    limitUntil: null,
  } as unknown as RouterOutputs['feature']['get']
}

/** The feature's one chat: its lead. */
export function leadChat(state: ThreadEntry['state'], waits: Need | null, updatedAt: number): ThreadEntry {
  return { id: LEAD, title: CREDITS.title, role: 'main', state, createdAt: now - 3 * HOUR, updatedAt, runtime: 'claude-code', need: waits }
}
