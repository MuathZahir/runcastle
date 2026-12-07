import type { ProjectNote, RoutePiece, RouteResult, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'
import { CREDITS, PROJECT_NAME, ZERO, features as testDriveFeatures } from './clip-test-drive-data'

/**
 * The notes clip's sample (clip-notes.tsx). It continues the test drive clip:
 * pixelpond's "Buy credits when you run out" has landed, and you are driving
 * it on its Buy credits screen, where the $20 price wraps. You jot that with a
 * screenshot, then triage it with the two notes already open; the agent sends
 * two to the "Credits" epic and makes the third a quick feature. Every name,
 * file and line here is made up.
 *
 * To retime the clip, edit {@link TRIAGE_TIMELINE} and {@link AFTER_ROUTE} only.
 */

const now = Date.now()
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const PROJECT_ID = 'proj_1'

/** The epic Buy credits belongs to: where two of the notes go. */
export const CREDITS_EPIC = 'chat_credits'
/** The epic the other features of pixelpond belong to. */
const STUDIO_EPIC = 'chat_studio'
/** The New chat triage opens. */
export const TRIAGE = 'chat_triage'

/** The scenario the drive is landed on: 0 credits, with the $20 price wrapping (clip-test-drive-app.html). */
export const LANDED_SCENARIO = 'price-wraps'

// ---------------------------------------------------------------------------
// The picture: a made-up screenshot of pixelpond's Buy credits screen, the $20 wrapping.

const SHOT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600" font-family="system-ui, sans-serif">
<rect width="960" height="600" fill="#f6f7f9"/>
<rect width="960" height="56" fill="#fff"/><rect y="56" width="960" height="1.5" fill="#e3e6ea"/>
<circle cx="40" cy="28" r="10" fill="#3b5bdb"/><text x="58" y="35" fill="#1f2328" font-size="18" font-weight="700">pixelpond</text>
<rect x="770" y="16" width="86" height="24" rx="12" fill="#fdecec"/><text x="813" y="33" fill="#c92a2a" font-size="13" font-weight="600" text-anchor="middle">0 credits</text>
<rect x="270" y="90" width="420" height="440" rx="14" fill="#fff" stroke="#e3e6ea" stroke-width="1.5"/>
<text x="480" y="146" fill="#1f2328" font-size="24" font-weight="700" text-anchor="middle">You're out of credits</text>
<text x="480" y="176" fill="#6e7781" font-size="15" text-anchor="middle">Buy more to keep making pictures.</text>
<rect x="296" y="204" width="368" height="64" rx="10" fill="#f5f7ff" stroke="#3b5bdb" stroke-width="2"/><text x="314" y="234" fill="#1f2328" font-size="15">100 credits</text><text x="314" y="254" fill="#6e7781" font-size="12">about 100 pictures</text><text x="646" y="241" fill="#1f2328" font-size="15" font-weight="700" text-anchor="end">$5</text>
<rect x="296" y="280" width="368" height="64" rx="10" fill="#fff" stroke="#d0d7de" stroke-width="1.5"/><text x="314" y="310" fill="#1f2328" font-size="15">500 credits</text><text x="314" y="330" fill="#6e7781" font-size="12">about 500 pictures</text><text x="646" y="306" fill="#1f2328" font-size="15" font-weight="700" text-anchor="end">$2</text><text x="646" y="326" fill="#1f2328" font-size="15" font-weight="700" text-anchor="end">0</text>
<rect x="296" y="362" width="368" height="48" rx="8" fill="#3b5bdb"/><text x="480" y="392" fill="#fff" font-size="16" font-weight="600" text-anchor="middle">Buy 100 credits</text>
</svg>`

/** The screenshot as an image address: what the note shows once it is saved. */
export const SHOT_URL = `data:image/svg+xml;utf8,${encodeURIComponent(SHOT_SVG)}`

/** The screenshot as the PNG file a paste carries. */
export async function shotPng(): Promise<File> {
  const img = new Image()
  img.src = SHOT_URL
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 600
  canvas.getContext('2d')!.drawImage(img, 0, 0)
  const blob = await new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('no png'))), 'image/png'))
  return new File([blob], 'screenshot.png', { type: 'image/png' })
}

// ---------------------------------------------------------------------------
// The notes.

/** What the clip types into "Jot a note". */
export const JOTTED = 'The $20 price wraps onto two lines'

const note = (id: string, text: string, ago: number, extra: Partial<ProjectNote> = {}): ProjectNote => ({
  id,
  projectId: PROJECT_ID,
  text,
  status: 'open',
  createdAt: now - ago,
  updatedAt: now - ago,
  ...extra,
})

/** The two notes already open as the clip starts. */
export const EARLIER_NOTES: ProjectNote[] = [
  note('note_button', 'The Buy button should say the price too: "Buy 100 credits · $5"', 25 * MIN),
  note('note_forgot', 'Sign in page has no "Forgot password?" link', 2 * HOUR),
]

/** The note the clip jots, as `projectNotes.add` makes it. */
export const jotted = (text: string, at: number): ProjectNote => ({
  id: 'note_wrap',
  projectId: PROJECT_ID,
  text,
  status: 'open',
  createdAt: at,
  updatedAt: at,
})

// ---------------------------------------------------------------------------
// The triage chat: its routing card.

export const FORGOT_FEATURE = { id: 'feat_forgot', title: 'Add a Forgot password link' }

const piece = (p: Partial<RoutePiece> & Pick<RoutePiece, 'id' | 'title' | 'words' | 'home'>): RoutePiece => ({
  why: '',
  brief: p.words,
  oneLiner: p.title,
  epicName: p.title,
  ...p,
})

export const PIECES: RoutePiece[] = [
  piece({
    id: 'wrap',
    title: 'Keep the $20 price on one line',
    why: 'Credits is building the Buy credits screen.',
    words: JOTTED,
    home: { kind: 'epic', chatId: CREDITS_EPIC },
    noteIds: ['note_wrap'],
  }),
  piece({
    id: 'button',
    title: 'Show the price on the Buy button',
    why: 'Also the Buy credits screen, so Credits too.',
    words: EARLIER_NOTES[0]!.text,
    home: { kind: 'epic', chatId: CREDITS_EPIC },
    noteIds: ['note_button'],
  }),
  piece({
    id: 'forgot',
    title: FORGOT_FEATURE.title,
    why: 'One small change, and no open epic is about signing in.',
    words: EARLIER_NOTES[1]!.text,
    brief: 'Add a "Forgot password?" link under the password field on the sign in page. It opens the existing reset page.',
    oneLiner: 'A Forgot password link on the sign in page.',
    home: { kind: 'quick' },
    noteIds: ['note_forgot'],
  }),
]

export const ROUTING_ID = 'routing_notes'

/** What `thread.route` answers: two places, so the server lands on a fresh New screen. */
export const ROUTE_RESULT: RouteResult = {
  landing: { kind: 'new' },
  notes: true,
  routed: PIECES.map((p) => ({
    pieceId: p.id,
    title: p.title,
    home: p.home,
    ...(p.home.kind === 'epic' ? { chatId: p.home.chatId } : { featureId: FORGOT_FEATURE.id }),
  })),
}

/** Each note's outcome once routed, as the server words it. */
export const OUTCOMES: Record<string, { outcome: string; featureId?: string }> = {
  note_wrap: { outcome: 'sent to the epic "Credits"' },
  note_button: { outcome: 'sent to the epic "Credits"' },
  note_forgot: { outcome: `became the quick feature "${FORGOT_FEATURE.title}"`, featureId: FORGOT_FEATURE.id },
}

/** One line of the triage chat, `at` milliseconds after "Triage 3" was pressed. */
export interface Beat {
  at: number
  event: ThreadEventBody
}

export const TRIAGE_REPLY =
  'Two of these are about the Buy credits screen, so they go to **Credits**. The sign in link is one small change on its own: a quick feature.'

export const TRIAGE_TIMELINE: Beat[] = [
  {
    at: 0,
    event: {
      type: 'prompt',
      id: 'p_triage',
      source: 'runcastle',
      text: 'Triage the project’s 3 open notes: propose where each goes with one routing card.',
      display: { summary: 'Routing 3 open notes' },
    },
  },
  { at: 200, event: { type: 'turn_started' } },
  { at: 1500, event: { type: 'agent_text', messageId: 'm_triage', text: TRIAGE_REPLY } },
  { at: 2300, event: { type: 'routing_proposed', routingId: ROUTING_ID, notes: true, pieces: PIECES } },
  { at: 2500, event: { type: 'turn_ended', reason: 'end_turn' } },
]

/** After Route: how long until the Credits epic has cut its two new features from the notes. */
export const AFTER_ROUTE = { epicCuts: 1600 }

// ---------------------------------------------------------------------------
// The project's chats: two epics, and the triage chat while it routes.

function epic(id: string, title: string, color: ThreadEntry['color'], icon: ThreadEntry['icon'], ago: number): ThreadEntry {
  return {
    id,
    title,
    role: 'project',
    state: 'idle',
    createdAt: now - 2 * DAY,
    updatedAt: now - ago,
    runtime: 'claude-code',
    epicNamed: true,
    need: null,
    color,
    ...(icon ? { icon } : {}),
  }
}

export function epics(creditsWorking: boolean): ThreadEntry[] {
  return [
    { ...epic(CREDITS_EPIC, 'Credits', 'amber', 'credit-card', 2 * MIN), ...(creditsWorking ? { state: 'working' as const } : {}) },
    epic(STUDIO_EPIC, 'Picture Studio', 'teal', 'palette', 40 * MIN),
  ]
}

export function triageChat(state: ThreadEntry['state'], waiting: boolean, at: number): ThreadEntry {
  return {
    id: TRIAGE,
    title: '3 open notes',
    role: 'project',
    state,
    createdAt: at,
    updatedAt: at,
    runtime: 'claude-code',
    need: waiting ? { why: 'Where the work goes', since: at, threadId: TRIAGE, by: 'agent' } : null,
  }
}

// ---------------------------------------------------------------------------
// The features: the test drive clip's, in their epics, and what routing makes.

/** The need "Ready to test" reads from, seen: you are driving it. */
const ready = (): NonNullable<FeatureListItem['need']> =>
  ({ why: `Ready to test · ${ZERO.name}`, since: now - 4 * MIN, threadId: 'credits_main', by: 'agent', seen: true }) as NonNullable<FeatureListItem['need']>

function made(id: string, title: string, chatId: string | null, at: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return {
    ...listItem({ id, slug, lastActivityAt: at, working: true }),
    title,
    branch: `feature/${slug}`,
    chatId,
    createdAt: at,
    liveSession: { status: 'live', awaitingInput: false },
  } as FeatureListItem
}

/** Every feature of pixelpond: before routing, after it (the quick feature), and once Credits has cut its two. */
export function features(stage: 'before' | 'routed' | 'cut', routedAt = now): FeatureListItem[] {
  const home: Record<string, string> = {
    [CREDITS.id]: CREDITS_EPIC,
    feat_styles: STUDIO_EPIC,
    feat_upscale: STUDIO_EPIC,
    feat_share: STUDIO_EPIC,
  }
  const base = testDriveFeatures({ working: false, need: ready() }).map((f) => ({ ...f, chatId: home[f.id] ?? f.chatId ?? null }))
  if (stage === 'before') return base
  const quick = made(FORGOT_FEATURE.id, FORGOT_FEATURE.title, null, routedAt)
  if (stage === 'routed') return [quick, ...base]
  return [
    made('feat_wrap', 'Keep the $20 price on one line', CREDITS_EPIC, routedAt + 1),
    made('feat_button', 'Show the price on the Buy button', CREDITS_EPIC, routedAt + 2),
    quick,
    ...base,
  ]
}

export { PROJECT_NAME }
