import type { DesignEntry, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'

/**
 * The designs clip's sample (clip-designs.tsx): pagekiln, the made-up writing
 * app of the test drive clip, with its "Team plans" epic under way. "Seats
 * page" is set to "Designs and result", so its lead drew the Seats page as a
 * design and waits for the human before it builds. The human
 * opens it, walks its four states, asks for one change, and approves it.
 * Every name, file and line here is made up.
 *
 * To retime the clip, edit {@link CHANGE_TIMELINE} and {@link APPROVED_TIMELINE} only.
 */

const now = Date.now()
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const PROJECT_NAME = 'pagekiln'
export const REPO_PATH = '/home/you/code/pagekiln'

/** The epic the clip's feature belongs to. */
export const TEAM_EPIC = 'chat_team'

export const FEATURE = { id: 'feat_seats', slug: 'seats-page', title: 'Seats page' }
export const BRANCH = `feature/${FEATURE.slug}`
/** The feature's lead chat: the thread the clip plays in. */
export const LEAD = 'seats_main'

/**
 * The port the design frame loads from: the design pass-through, here the
 * small server the clip's prepare step starts (scripts/social-studio/clips/designs.mjs).
 */
export const PASS_PORT = 4627

// ---------------------------------------------------------------------------
// The design.

export const DESIGN_PATH = '/settings/seats'

/** The Seats page, as the server lists it: `state` waiting, then approved. */
export const design = (state: 'waiting' | 'approved', isNew: boolean, report: DesignEntry['report']): DesignEntry => ({
  id: 'dsn_seats',
  title: 'Seats page',
  path: DESIGN_PATH,
  state,
  ...(state === 'approved' ? { approvedBy: 'human' as const } : {}),
  isNew,
  shownAt: now - 4 * MIN,
  report,
})

// ---------------------------------------------------------------------------
// The lead's chat.

const MODEL = { id: 'claude-opus-5-5', label: 'Opus 5.5' }
export const MODELS = { runtime: 'claude-code', models: [MODEL], current: MODEL.id }

const tool = (id: string, kind: 'read' | 'edit' | 'execute' | 'other', title: string, lines = 0): ThreadEventBody => ({
  type: 'tool',
  call: {
    id,
    kind,
    title,
    status: 'completed',
    ...(lines ? { diff: { path: title.replace(/^Edit /, ''), lines: Array.from({ length: lines }, (_, i) => ({ op: '+' as const, text: `new ${i}` })) } } : {}),
  },
})

/** The lead's words beside its design card: the clip's step 2. */
export const SHOWN_LINE = 'Before I build, here is the Seats page. The switcher walks its four states.'

/** The log as the page opens, each body with how long before the clip's start it happened. */
export const OPENING: Array<[number, ThreadEventBody]> = [
  [26 * MIN, { type: 'model', model: MODEL.id, label: MODEL.label }],
  [26 * MIN, { type: 'process', state: 'running' }],
  [
    26 * MIN,
    {
      type: 'prompt',
      id: 'p_start',
      source: 'runcastle',
      text: 'Start on the feature "Seats page".',
      display: { orchestrator: [{ text: 'Build the Seats page: who is on the team, how many seats are used, and invites. Show the design first.' }] },
    },
  ],
  [26 * MIN, { type: 'turn_started' }],
  [25 * MIN, tool('c_1', 'read', 'Read docs/features/seats-page/brief.md')],
  [24 * MIN, tool('c_2', 'read', 'Read src/settings/SettingsLayout.tsx')],
  [20 * MIN, tool('c_3', 'edit', 'Edit src/settings/SeatsPage.tsx', 118)],
  [12 * MIN, tool('c_4', 'edit', 'Edit design/seats.html', 64)],
  [4 * MIN, tool('c_5', 'other', 'show_design Seats page')],
  [4 * MIN, { type: 'design_shown', designId: 'dsn_seats', featureId: FEATURE.id }],
  [4 * MIN, { type: 'agent_text', messageId: 'm_shown', text: `${SHOWN_LINE}\n\nApprove it and I start building, or tell me what to change.` }],
  [4 * MIN, { type: 'turn_ended', reason: 'end_turn' }],
]

/** One line of the lead's chat, `at` milliseconds after the moment that starts it. */
export interface Beat {
  at: number
  event: ThreadEventBody
  /** From this line on, the design page shows the change. */
  hotUpdate?: true
}

/** What the clip types: the change asked for. */
export const ASK = 'Make the limit warning red and add a Buy seats button.'

/** The lead's short answer to the change. */
export const CHANGED_LINE = 'Done: the limit warning is red now, with a Buy seats button. The page has it already.'

/**
 * After the human's message: the lead edits the page, the dev server updates it
 * in place, the lead answers. The edit lands only once the open design shows
 * its Seat limit reached state, so the change is seen as it happens; the lines
 * after it keep their spacing from there.
 */
export const CHANGE_TIMELINE: Beat[] = [
  { at: 300, event: { type: 'turn_started' } },
  { at: 1100, event: tool('', 'read', 'Read src/settings/SeatLimitNotice.tsx') },
  { at: 1900, event: tool('', 'edit', 'Edit src/settings/SeatLimitNotice.tsx', 14), hotUpdate: true },
  { at: 2700, event: { type: 'agent_text', messageId: '', text: CHANGED_LINE } },
  { at: 2900, event: { type: 'turn_ended', reason: 'end_turn' } },
]

/** The line the lead hears once the human approves the last design, as the server words it. */
export const APPROVED_PROMPT = `[runcastle] The human approved the 1 design in the Design tab: “Seats page” (${DESIGN_PATH}) (no Tweaks menu). Write those values into the code, delete its Tweaks menu, and commit it as "design: Seats page".`

/** After Approve: the lead hears it, commits the design and starts building (late enough for the card to be seen turning Approved first). */
export const APPROVED_TIMELINE: Beat[] = [
  { at: 3400, event: { type: 'prompt', id: 'p_approved', source: 'runcastle', text: APPROVED_PROMPT } },
  { at: 3500, event: { type: 'turn_started' } },
  { at: 4200, event: tool('', 'execute', 'Run git commit -m "design: Seats page"') },
  { at: 4900, event: { type: 'agent_text', messageId: '', text: 'Approved. Building the Seats page now, starting with the seat count and invites.' } },
  { at: 5400, event: tool('', 'edit', 'Edit src/settings/seats-api.ts', 36) },
]

// ---------------------------------------------------------------------------
// The sidebar: the Team plans epic under way, and pagekiln's other work.

type Need = NonNullable<FeatureListItem['need']>

/** The Seats page's wait: its design. */
export const designNeed = (): Need => ({ why: 'Approve the Seats page design, or tell me what to change.', since: now - 4 * MIN, threadId: LEAD, by: 'agent' })

function f(id: string, title: string, over: Partial<FeatureListItem>, ago: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return { ...listItem({ id, slug, lastActivityAt: now - ago, ...over }), title, branch: `feature/${slug}`, ...over } as FeatureListItem
}

/** Every feature of pagekiln, the Seats page with `over` over its defaults. */
export function features(over: Partial<FeatureListItem>): FeatureListItem[] {
  return [
    f(FEATURE.id, FEATURE.title, { chatId: TEAM_EPIC, involvement: 'designsAndResult', ...over }, 4 * MIN),
    f('feat_rename', 'Rename Workspace to Team', { chatId: TEAM_EPIC, involvement: 'nothing', status: 'shipped' }, 9 * MIN),
    f('feat_invite', 'Invite people by email', { chatId: TEAM_EPIC, involvement: 'resultOnly', working: true, workerProgress: { counted: 3, landed: 1 } }, 2 * MIN),
    f('feat_charge', 'Charge the team per seat', { chatId: TEAM_EPIC, involvement: 'everything', working: true }, 1 * MIN),
    f('feat_pdf', 'Export to PDF', { need: { why: 'Should page numbers start on the cover?', since: now - 30 * MIN, threadId: 'pdf_main', by: 'agent' } }, 30 * MIN),
    f('feat_goals', 'Word count goals', {}, 50 * MIN),
    ...['Update the card when a renewal fails', 'Sign in with Google', 'Dark mode'].map((t, i) => f(`feat_s${i}`, t, { status: 'shipped' }, (1 + i * 3) * DAY)),
  ]
}

/** The epic's chat, as the sidebar lists it. */
export const teamEpic = (): ThreadEntry => ({
  id: TEAM_EPIC,
  title: 'Team plans',
  role: 'project',
  state: 'idle',
  createdAt: now - 2 * DAY,
  updatedAt: now - 9 * MIN,
  runtime: 'claude-code',
  epicNamed: true,
  need: null,
  color: 'amber',
  icon: 'users',
})

export function featureFull(row: FeatureListItem): RouterOutputs['feature']['get'] {
  return {
    feature: { ...row, oneLiner: 'A Seats page in settings: who is on the team, and invites.', createdAt: now - 30 * MIN },
    tickets: [],
    sessions: [],
    runs: [],
    docs: [{ relPath: 'brief.md', title: 'Brief', updatedAt: now - 30 * MIN }],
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
  return { id: LEAD, title: FEATURE.title, role: 'main', state, createdAt: now - 30 * MIN, updatedAt, runtime: 'claude-code', need: waits }
}
