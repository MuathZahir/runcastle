import type { PushedQuestion, ThreadEventBody } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'

/**
 * The questions clip's sample (clip-questions.tsx): inkwell, a small notes
 * app, whose feature "Notes export to PDF" has its agent at work. The agent
 * pushes three questions while it keeps working; the human answers each in
 * the questions sheet; the agent finishes. Every name, file and line here is
 * made up. The question wording is the questions-waiting scenario's
 * (.runcastle/scenarios/chat/questions-waiting.ts).
 *
 * To retime the clip, edit {@link TIMELINE} only.
 */

const now = Date.now()
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const PROJECT_NAME = 'inkwell'
export const REPO_PATH = '/home/you/code/inkwell'

export const PDF = { id: 'feat_pdf', slug: 'notes-export-to-pdf', title: 'Notes export to PDF' }
/** The feature's lead chat: the thread the clip plays in. */
export const LEAD = 'pdf_main'

// ---------------------------------------------------------------------------
// The three questions.

export const Q_LONG: PushedQuestion = {
  id: 'q_long',
  title: 'Very long notes',
  question: 'What should happen when a note is over 200 pages?',
  context:
    'A few notes are pasted logs. The longest is about 900 pages and takes 40 seconds to render. ' +
    'Refusing keeps the server safe, and a message tells the writer to split the note.',
  pick: { answer: 'Refuse over 200 pages' },
}

export const Q_SIZE: PushedQuestion = {
  id: 'q_size',
  title: 'Page size',
  question: 'Which page size should the PDF use?',
  context: 'Most of your readers are in Europe, but the team writing notes is in the US.',
  pick: { answer: 'Follow the browser locale' },
  options: [
    { label: 'Follow the browser locale', description: 'A4 in most of the world, Letter in the US' },
    { label: 'Always A4' },
    { label: 'Always Letter' },
  ],
}

export const Q_NAME: PushedQuestion = {
  id: 'q_name',
  title: 'File name',
  question: 'What should the exported file be called?',
  context: 'People find a file again by its title.',
  pick: { answer: "The note's title" },
}

export const QUESTIONS = [Q_LONG, Q_SIZE, Q_NAME]

// ---------------------------------------------------------------------------
// The timeline.

type Call = Extract<ThreadEventBody, { type: 'tool' }>['call']

const tool = (kind: 'read' | 'search' | 'edit' | 'execute', title: string, over: Partial<Call> = {}): ThreadEventBody => ({
  type: 'tool',
  call: { id: '', kind, title, status: 'completed', ...over },
})
/** An edit whose diff adds `added` lines and removes `removed`, so its row shows the count. */
const edit = (path: string, added: number, removed: number): ThreadEventBody =>
  tool('edit', `Edit ${path}`, {
    diff: {
      path,
      lines: [
        ...Array.from({ length: removed }, (_, i) => ({ op: '-' as const, text: `old ${i}` })),
        ...Array.from({ length: added }, (_, i) => ({ op: '+' as const, text: `new ${i}` })),
      ],
    },
  })
/** A command that starts (its row spins); {@link ran} finishes it. */
const run = (id: string, command: string): ThreadEventBody => tool('execute', `Run ${command}`, { id, status: 'in_progress' })
const ran = (id: string): ThreadEventBody => ({ type: 'tool', call: { id, status: 'completed' } })
const say = (text: string): ThreadEventBody => ({ type: 'agent_text', messageId: '', text })
const ask = (q: PushedQuestion): ThreadEventBody => ({ type: 'question_pushed', ...q })

/**
 * One line of the clip's timeline: what the agent logs, and when.
 *
 * `at` is milliseconds after `window.__clip.start()` (`from: 'start'`, the
 * default), or after the human answers the last open question
 * (`from: 'answers'`). Once the answers rows begin, every start row that has
 * not fired yet is dropped (a command still running finishes first), so the
 * agent's work stops where its finish begins. A question arrives at its time
 * whether or not the ones before it were answered. Ids left empty are filled
 * in as the rows fire; a `run` and its `ran` share theirs.
 */
export interface Beat {
  at: number
  from?: 'start' | 'answers'
  event: ThreadEventBody
}

/** What the clip types as its own answer to the third question (the closing line matches it). */
export const TYPED_ANSWER = 'Its title and the date'

/**
 * The clip, in time order. Expected rhythm for a clip script: answer the first
 * question around 5s, the second around 10s, the third around 15s. Work rows
 * run on to 34s, so a slow answer never leaves the agent idle.
 */
export const TIMELINE: Beat[] = [
  { at: 500, event: say('Notes already render to HTML on the server, so the PDF can print that same page.') },
  { at: 1300, event: edit('src/server/export.ts', 24, 2) },
  { at: 2000, event: run('c_r1', 'bun test src/server/render.test.ts') },
  { at: 2600, event: ask(Q_LONG) },
  { at: 3000, event: ran('c_r1') },
  { at: 3700, event: say('Rendering works. Next, a route that sends the PDF.') },
  { at: 4400, event: tool('read', 'Read src/server/routes.ts') },
  { at: 5000, event: tool('search', 'Search for "download" in src') },
  { at: 5700, event: edit('src/server/routes.ts', 18, 1) },
  { at: 6400, event: run('c_r2', 'bun test src/server') },
  { at: 7300, event: ran('c_r2') },
  { at: 7800, event: ask(Q_SIZE) },
  { at: 9100, event: tool('read', 'Read src/app/print.css') },
  { at: 9800, event: edit('src/app/print.css', 31, 4) },
  { at: 10600, event: run('c_r3', 'bun run build') },
  { at: 11600, event: ran('c_r3') },
  { at: 12200, event: ask(Q_NAME) },
  { at: 12800, event: say("The build is clean. Adding Export to the note's menu.") },
  { at: 13500, event: tool('read', 'Read src/app/NoteMenu.tsx') },
  { at: 14200, event: edit('src/app/NoteMenu.tsx', 12, 1) },
  { at: 15000, event: run('c_r4', 'bun test src/app') },
  { at: 16600, event: ran('c_r4') },
  { at: 17400, event: edit('src/app/NoteMenu.test.tsx', 26, 3) },
  { at: 18400, event: run('c_r5', 'bun test src/app/NoteMenu.test.tsx') },
  { at: 20000, event: ran('c_r5') },
  { at: 21000, event: say('Checking the fonts embed in every PDF.') },
  { at: 22000, event: tool('read', 'Read src/server/fonts.ts') },
  { at: 24000, event: edit('src/server/fonts.ts', 9, 2) },
  { at: 27000, event: run('c_r6', 'bun run typecheck') },
  { at: 30000, event: ran('c_r6') },
  { at: 34000, event: tool('read', 'Read src/server/export.test.ts') },

  // After the last answer: a little more work, the closing line, the turn's end.
  { from: 'answers', at: 500, event: edit('src/server/export.ts', 9, 3) },
  { from: 'answers', at: 1200, event: run('c_f1', 'bun test src/server/export.test.ts') },
  { from: 'answers', at: 2300, event: ran('c_f1') },
  { from: 'answers', at: 2600, event: run('c_f2', 'bun run typecheck') },
  { from: 'answers', at: 3500, event: ran('c_f2') },
  {
    from: 'answers',
    at: 4000,
    event: say(
      'PDF export is in, and its tests pass. Long notes are refused, pages are A4, and files take the title and date.',
    ),
  },
  { from: 'answers', at: 4100, event: { type: 'turn_ended', reason: 'end_turn' } },
]

// ---------------------------------------------------------------------------
// The chat before the clip starts: the human's ask, and the turn under way.

const MODEL = { id: 'claude-opus-5-5', label: 'Opus 5.5' }

/** The log as the page opens, each body with how long before the clip's start it happened. */
export const OPENING: Array<[number, ThreadEventBody]> = [
  [95 * SEC, { type: 'model', model: MODEL.id, label: MODEL.label }],
  [95 * SEC, { type: 'process', state: 'running' }],
  [94 * SEC, { type: 'prompt', id: 'p_1', text: 'Notes should export to PDF. Work out what we need and ask me what you need to know.', source: 'human' }],
  [93 * SEC, { type: 'turn_started' }],
  [88 * SEC, { type: 'agent_text', messageId: 'm_0', text: "I'll read how notes render today, and push questions as they come up. I keep working while you answer." }],
  [80 * SEC, { type: 'tool', call: { id: 'c_0a', kind: 'read', title: 'Read docs/features/notes-export-to-pdf/brief.md', status: 'completed' } }],
  [72 * SEC, { type: 'tool', call: { id: 'c_0b', kind: 'read', title: 'Read src/server/export.ts', status: 'completed' } }],
]

export const MODELS = { runtime: 'claude-code', models: [MODEL], current: MODEL.id }

// ---------------------------------------------------------------------------
// The sidebar: the project's other features, in mixed states.

type Need = NonNullable<FeatureListItem['need']>
export type ListedWorker = RouterOutputs['worker']['list'][number]

const need = (why: string, threadId: string, ago: number): Need => ({ why, since: now - ago, threadId, by: 'agent' })

function f(id: string, title: string, over: Partial<FeatureListItem>, ago: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return { ...listItem({ id, slug, lastActivityAt: now - ago, ...over }), title, branch: `feature/${slug}`, ...over } as FeatureListItem
}

export const SHARED = { id: 'feat_shared', slug: 'shared-notebooks', title: 'Shared notebooks' }

/** Every feature of inkwell, Notes export to PDF with `pdf` over its defaults. */
export function features(pdf: Partial<FeatureListItem>): FeatureListItem[] {
  return [
    f(SHARED.id, SHARED.title, { working: true, workerProgress: { counted: 4, landed: 1 } }, 3 * MIN),
    f('feat_sync', 'Offline sync', { need: need('Keep both edits, or the newest?', 'sync_main', 14 * MIN) }, 14 * MIN),
    f(PDF.id, PDF.title, { working: true, ...pdf }, 1 * MIN),
    f('feat_tags', 'Tag suggestions', { working: true }, 6 * MIN),
    f('feat_search', 'Search inside attachments', {}, 50 * MIN),
    f('feat_dark', 'Dark mode for the editor', { status: 'draft' }, 2 * DAY),
    ...['Markdown shortcuts', 'Pinned notes', 'Note history'].map((t, i) => f(`feat_s${i}`, t, { status: 'shipped' }, (4 + i * 3) * DAY)),
  ]
}

export function pdfFull(row: FeatureListItem): RouterOutputs['feature']['get'] {
  return {
    feature: { ...row, oneLiner: 'Export a note as a PDF, from the note’s menu.', createdAt: now - 3 * HOUR },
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

function worker(id: string, label: string, purpose: string, model: string, born: number): ListedWorker {
  return {
    id,
    featureId: SHARED.id,
    projectId: 'proj_1',
    label,
    purpose,
    kind: 'on-its-own',
    goal: purpose,
    doneWhen: '',
    status: 'working',
    startedBy: 'lead',
    model,
    runtime: model.startsWith('gpt') ? 'codex' : 'claude-code',
    branch: `feature/${SHARED.slug}--${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    featureBranch: `feature/${SHARED.slug}`,
    failure: null,
    createdAt: now - born,
    updatedAt: now - 2 * MIN,
    need: null,
    turnRunning: true,
    heldBy: null,
    previewPath: null,
  } as unknown as ListedWorker
}

/** Shared notebooks' two workers, at work. */
export const WORKERS: ListedWorker[] = [
  worker('worker_invites', 'Invites', 'Invite by link, and the members list', 'claude-sonnet-5-5', 40 * MIN),
  worker('worker_cursors', 'Live cursors', 'Who is editing, and where', 'gpt-6-sol', 32 * MIN),
]

/** The feature's one chat: its lead. */
export function leadChat(state: ThreadEntry['state'], waits: Need | null, updatedAt: number): ThreadEntry {
  return { id: LEAD, title: 'Notes export to PDF', role: 'main', state, createdAt: now - 3 * HOUR, updatedAt, runtime: 'claude-code', need: waits }
}
