import type { ReviewPackage, ScenarioEntry, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'

/**
 * The test drive clip's sample (clip-test-drive.tsx): pagekiln, a made-up
 * writing app with a $12 a month Pro plan. Its feature "Update the card when a
 * renewal fails" was built and its review is running as the clip opens. The
 * review finishes, the lead shows its package (the review's own recording and
 * pictures, and three billing scenarios to drive), and the human drives
 * "Renewal declined". Every name, file and line here is made up, the payment
 * provider included: it has no name.
 *
 * To retime the clip, edit {@link TIMELINE} and {@link DRIVE_STEPS} only.
 */

const now = Date.now()
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const PROJECT_NAME = 'pagekiln'
export const REPO_PATH = '/home/you/code/pagekiln'

export const FEATURE = { id: 'feat_renewal', slug: 'update-the-card-when-a-renewal-fails', title: 'Update the card when a renewal fails' }
export const BRANCH = `feature/${FEATURE.slug}`
/** The feature's lead chat: the thread the clip plays in. */
export const LEAD = 'renewal_main'

/** The made-up app the drive opens: a page of this preview server, so it loads. */
export const APP_URL = `${location.origin}/preview/clip-renewal-app.html`

// ---------------------------------------------------------------------------
// The scenarios: ready-made states of pagekiln the drive can land on.

const scenario = (file: string, name: string): ScenarioEntry => ({ file: `.runcastle/scenarios/billing/${file}`, name, group: 'Billing', own: true, hasCall: false })

/** The one the clip drives. */
export const DECLINED = scenario('renewal-declined.ts', 'Renewal declined')
export const EXPIRING = scenario('card-expires-soon.ts', 'Card expires next week')
export const CANCELLED = scenario('cancelled-active.ts', 'Cancelled, active till month end')
export const SCENARIOS: ScenarioEntry[] = [DECLINED, EXPIRING, CANCELLED]

/** What the scenario prints while it sets pagekiln up, line by line. */
export const SEED_OUTPUT = [
  `$ bun ${DECLINED.file}`,
  'creating user ana@example.com … ok',
  'subscribing to Pro (test mode) … ok',
  'switching to a card that fails … ok',
  'advancing the test clock to Apr 3 … ok',
  'waiting for the renewal notice … received',
  'signing in … ok',
]

// ---------------------------------------------------------------------------
// The review package.

/** A made-up screenshot of pagekiln, at a desktop's proportions. */
function picture(body: string, badge: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 1440 900" font-family="system-ui, sans-serif">
<rect width="1440" height="900" fill="#faf8f6"/>
<rect width="1440" height="84" fill="#fff"/><rect y="84" width="1440" height="2" fill="#ece6e1"/>
<rect x="56" y="26" width="32" height="32" rx="8" fill="#d9480f"/><text x="104" y="52" fill="#1f2328" font-size="28" font-weight="700">pagekiln</text>
<rect x="1250" y="22" width="90" height="40" rx="20" fill="#fff0e8"/><text x="1295" y="49" fill="#d9480f" font-size="20" font-weight="700" text-anchor="middle">${badge}</text>
<circle cx="1376" cy="42" r="20" fill="#e9ecef"/><text x="1376" y="49" fill="#495057" font-size="18" font-weight="600" text-anchor="middle">A</text>
${body}
</svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

const FAILED = picture(
  `<rect x="420" y="190" width="600" height="440" rx="20" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<circle cx="720" cy="280" r="40" fill="#fdecec"/><text x="720" y="294" fill="#c92a2a" font-size="40" font-weight="700" text-anchor="middle">!</text>
<text x="720" y="380" fill="#1f2328" font-size="36" font-weight="700" text-anchor="middle">Your payment didn't go through</text>
<text x="720" y="424" fill="#6e7781" font-size="22" text-anchor="middle">We couldn't renew Pro on Apr 3. Pro stays on while you fix it.</text>
<rect x="520" y="500" width="400" height="76" rx="12" fill="#d9480f"/><text x="720" y="548" fill="#fff" font-size="26" font-weight="600" text-anchor="middle">Update card</text>`,
  'Pro',
)
const BANNER = picture(
  `<rect x="0" y="86" width="1440" height="64" fill="#fff4e6"/>
<text x="56" y="126" fill="#8a4b08" font-size="22">Your card ending 4444 expires next week.</text>
<rect x="1200" y="98" width="180" height="40" rx="8" fill="#d9480f"/><text x="1290" y="125" fill="#fff" font-size="20" font-weight="600" text-anchor="middle">Update card</text>
<rect x="320" y="210" width="800" height="560" rx="16" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<rect x="380" y="270" width="420" height="28" rx="6" fill="#e9ecef"/><rect x="380" y="330" width="680" height="16" rx="6" fill="#f1f3f5"/><rect x="380" y="366" width="640" height="16" rx="6" fill="#f1f3f5"/><rect x="380" y="402" width="660" height="16" rx="6" fill="#f1f3f5"/><rect x="380" y="438" width="420" height="16" rx="6" fill="#f1f3f5"/>`,
  'Pro',
)
const FIXED = picture(
  `<rect x="420" y="220" width="600" height="420" rx="20" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<circle cx="720" cy="330" r="48" fill="#e6f4ea"/><path d="M696 330 l16 16 l32 -34" stroke="#2f9e44" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<text x="720" y="440" fill="#1f2328" font-size="38" font-weight="700" text-anchor="middle">Card updated</text>
<text x="720" y="486" fill="#6e7781" font-size="22" text-anchor="middle">Pro renews on May 3 with the card ending 1881.</text>`,
  'Pro',
)
const ENDING = picture(
  `<rect x="420" y="190" width="600" height="440" rx="20" fill="#fff" stroke="#e3e6ea" stroke-width="2"/>
<text x="470" y="270" fill="#1f2328" font-size="36" font-weight="700">Your plan</text>
<text x="470" y="330" fill="#6e7781" font-size="22">Pro · cancelled</text>
<text x="470" y="376" fill="#1f2328" font-size="26" font-weight="600">Active till Apr 30</text>
<rect x="470" y="420" width="500" height="2" fill="#e3e6ea"/>
<rect x="470" y="480" width="500" height="76" rx="12" fill="#d9480f"/><text x="720" y="528" fill="#fff" font-size="26" font-weight="600" text-anchor="middle">Resume Pro</text>`,
  'Pro',
)

let shotN = 0
const shot = (caption: string, src: string) => ({ id: `shot_${++shotN}`, src, caption })

export const PACKAGE: ReviewPackage = {
  ticketId: 'worker_review',
  featureId: FEATURE.id,
  seq: null,
  round: null,
  passKind: 'review',
  verdict: 'Verified on a test drive: all three billing states work. Checks 2 of 2 passed. No defects found.',
  account:
    'After a failed renewal, opening pagekiln asks for a new card and Pro stays on meanwhile. A card that expires next week gets a banner, and Update card fixes it. A cancelled plan shows its end date and a Resume button. Both checks (unit tests, typecheck) passed on this build.',
  commitsSince: 0,
  hasWalkthrough: true,
  groups: [
    {
      id: 'g1',
      name: DECLINED.name,
      file: DECLINED.file,
      check: 'Open the app: it asks you to update your card, and Pro stays on.',
      shots: [shot('After a failed renewal, the Update card screen', FAILED)],
      calls: [],
    },
    {
      id: 'g2',
      name: EXPIRING.name,
      file: EXPIRING.file,
      check: 'A banner warns a week before; Update card fixes it.',
      shots: [shot('The banner a week before', BANNER), shot('The card updated', FIXED)],
      calls: [],
    },
    {
      id: 'g3',
      name: CANCELLED.name,
      file: CANCELLED.file,
      check: 'Pro shows the end date and a Resume button.',
      shots: [shot('A cancelled plan, active till month end', ENDING)],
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
export const CLOSING_LINE = 'The review drove all three billing states and found nothing wrong. Pick one and try it yourself.'

/**
 * The clip, in time order: the review finishes, the lead shows its package,
 * the feature turns Ready to test, and the lead says what to try.
 */
export const TIMELINE: Beat[] = [
  { at: 600, event: { type: 'prompt', id: 'p_review', source: 'runcastle', text: 'The review finished: verified on a test drive, no defects.' } },
  { at: 700, event: { type: 'turn_started' } },
  { at: 1500, event: tool('other', 'show_review_package') },
  { at: 2100, event: { type: 'review_package', ticketId: PACKAGE.ticketId, featureId: FEATURE.id }, ready: true },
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
  [40 * MIN, { type: 'prompt', id: 'p_1', text: 'When a renewal payment fails, ask the user to update their card.', source: 'human' }],
  [40 * MIN, { type: 'turn_started' }],
  [39 * MIN, { type: 'tool', call: { id: 'c_0a', kind: 'read', title: 'Read src/billing/renewals.ts', status: 'completed' } }],
  [37 * MIN, { type: 'tool', call: { id: 'c_0b', kind: 'edit', title: 'Edit src/billing/UpdateCard.tsx', status: 'completed', diff: { path: 'src/billing/UpdateCard.tsx', lines: Array.from({ length: 64 }, (_, i) => ({ op: '+' as const, text: `new ${i}` })) } } }],
  [33 * MIN, { type: 'tool', call: { id: 'c_0c', kind: 'edit', title: `Edit ${DECLINED.file}`, status: 'completed', diff: { path: DECLINED.file, lines: Array.from({ length: 22 }, (_, i) => ({ op: '+' as const, text: `new ${i}` })) } } }],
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
export const readyNeed = (since: number): Need => ({ why: `Ready to test · ${DECLINED.name}`, since, threadId: LEAD, by: 'agent', seen: true } as Need)

/** Every feature of pagekiln, the renewal feature with `over` over its defaults. */
export function features(over: Partial<FeatureListItem>): FeatureListItem[] {
  return [
    f(FEATURE.id, FEATURE.title, { working: true, ...over }, 1 * MIN),
    f('feat_pdf', 'Export to PDF', { working: true, workerProgress: { counted: 3, landed: 1 } }, 4 * MIN),
    f('feat_shared', 'Shared drafts', { need: need('Can people with the link edit, or only read?', 'shared_main', 12 * MIN) }, 12 * MIN),
    f('feat_goals', 'Word count goals', {}, 50 * MIN),
    f('feat_teams', 'Team plans', { status: 'draft' }, 2 * DAY),
    ...['Sign in with Google', 'Draft history', 'Dark mode'].map((t, i) => f(`feat_s${i}`, t, { status: 'shipped' }, (4 + i * 3) * DAY)),
  ]
}

export function featureFull(row: FeatureListItem): RouterOutputs['feature']['get'] {
  return {
    feature: { ...row, oneLiner: 'Ask for a new card when a renewal payment fails.', createdAt: now - 3 * HOUR },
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
  return { id: LEAD, title: FEATURE.title, role: 'main', state, createdAt: now - 3 * HOUR, updatedAt, runtime: 'claude-code', need: waits }
}
