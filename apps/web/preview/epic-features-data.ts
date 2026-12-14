import type { ProjectNote } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'

/**
 * Sample data for the epic page's Features panel
 * (docs/features/an-epic-s-page-lists-its-features): one project of five epics,
 * from a busy one with a long shipped list to one with nothing yet.
 */

const now = Date.now()
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

let n = 0
function feature(title: string, chatId: string, ago: number, over: Partial<FeatureListItem> = {}): FeatureListItem {
  n += 1
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return {
    ...listItem({ id: `feat_${n}`, slug }),
    branch: `feature/${slug}`,
    title,
    chatId,
    lastActivityAt: now - ago,
    ...over,
  } as FeatureListItem
}

function epic(id: string, title: string, over: Partial<ThreadEntry>): ThreadEntry {
  return {
    id,
    title,
    role: 'project',
    state: 'idle',
    createdAt: now - 21 * DAY,
    updatedAt: now - 12 * MIN,
    runtime: 'claude-code',
    epicNamed: true,
    need: null,
    ...over,
  }
}

const BUSY = 'epic_exports'
const DONE = 'epic_onboarding'
const IDEAS = 'epic_print'
const EMPTY = 'epic_new'
const OLD = 'epic_themes'

export const EPICS = { busy: BUSY, completed: DONE, parked: IDEAS, empty: EMPTY, archivedOnly: OLD }

export const chats: ThreadEntry[] = [
  epic(BUSY, 'Exports people can share', { color: 'teal', icon: 'workflow', epicBranch: 'epic/exports', featuresOffMain: 3 }),
  epic(IDEAS, 'Print and paper', { color: 'amber', updatedAt: now - 3 * DAY, createdAt: now - 9 * DAY }),
  epic(EMPTY, 'Faster first load', { color: 'rose', icon: 'rocket', updatedAt: now - 4 * MIN, createdAt: now - 6 * MIN }),
  epic(OLD, 'Seasonal themes', { color: 'green', icon: 'palette', updatedAt: now - 8 * DAY }),
  epic(DONE, 'A calmer first day', { color: 'violet', icon: 'compass', updatedAt: now - 30 * DAY, createdAt: now - 60 * DAY, closedAt: now - 30 * DAY }),
]

const draft = (over: Partial<FeatureListItem> = {}): Partial<FeatureListItem> => ({ status: 'draft', ...over })
const shipped = (title: string, i: number, chatId: string, from: number) =>
  feature(title, chatId, from + i * 31 * HOUR, { status: 'shipped' })
const dep = (title: string, over: object = {}) => ({
  featureId: 'feat_1',
  slug: title.toLowerCase().replace(/ /g, '-'),
  title,
  status: 'active' as const,
  upNext: false,
  satisfied: false,
  ...over,
})

export const features: FeatureListItem[] = [
  feature('Pick the columns you export', BUSY, 14 * MIN, {
    need: { why: 'Design to approve', since: now - 14 * MIN, threadId: 'lead', by: 'agent' },
  }),
  feature('Share an export by link', BUSY, 40 * MIN, {
    need: { why: 'Ready to test', since: now - 40 * MIN, threadId: 'lead', by: 'agent' },
  }),
  feature('Exports run in the background', BUSY, 1 * MIN, { working: true }),
  feature('Keep the filters in a saved export', BUSY, 5 * HOUR),
  // Held by the usage limit: still in progress, a still pause for its mark.
  feature('Bigger exports, split in parts', BUSY, 2 * HOUR, { limitUntil: now + 2 * HOUR }),
  feature('Email an export on a schedule', BUSY, 6 * HOUR, draft({ upNext: true, dependsOn: [dep('background-exports')] })),
  feature('Export a chart as a picture', BUSY, 2 * DAY, draft()),
  feature('A download history people can search and clear by themselves', BUSY, 3 * DAY, draft()),
  feature('Password on a shared link', BUSY, 4 * DAY, draft({ dependsOn: [dep('share-by-link')] })),
  ...[
    'Export to a spreadsheet',
    'Dates follow your own format',
    'Totals at the foot of the table',
    'Export only what you selected',
    'Clear words when an export fails',
    'Large exports no longer time out',
    'Remember the last format',
    'Accents survive the trip to Excel',
    'One export button everywhere',
    'File names say what is inside',
    'Skip the hidden columns',
    'Export from the phone',
    'A progress line while it runs',
    'Numbers stay numbers',
    'Copy a table to the clipboard',
    'Cancel a running export',
    'Plain text export',
    'Export the archive too',
    'Rows keep their order',
    'Try again without starting over',
    'Say how big the file will be',
    'First version of exports',
  ].map((t, i) => shipped(t, i, BUSY, 3 * HOUR)),
  feature('Export to PayPal', BUSY, 12 * DAY, { status: 'archived' }),
  feature('Fax an export', BUSY, 15 * DAY, { status: 'archived' }),

  feature('A print layout for long tables', IDEAS, 3 * DAY, draft()),
  feature('Page numbers', IDEAS, 4 * DAY, draft()),
  feature('Labels on sticky paper', IDEAS, 6 * DAY, draft()),

  feature('Winter colours', OLD, 8 * DAY, { status: 'archived' }),

  ...['A sample project to play with', 'One question at a time', 'Skip the tour', 'Invite a teammate later', 'Welcome mail'].map((t, i) =>
    shipped(t, i, DONE, 31 * DAY),
  ),
]

/** The busy epic's chat: the talk the panel saves you from reading through. */
export const chatLog = [
  { i: 0, at: now - 50 * MIN, type: 'prompt', id: 'p1', text: 'People want to send an export to someone without an account. What would that take?', source: 'human' },
  { i: 1, at: now - 50 * MIN, type: 'turn_started' },
  {
    i: 2,
    at: now - 47 * MIN,
    type: 'agent_text',
    messageId: 'm1',
    text: 'A link that opens the file, and stops working after a week. I cut it as its own feature, **Share an export by link**, and it is ready for you to try.\n\nA password on the link is a separate, smaller piece. I parked it until the link itself ships, since most people will not need one.',
  },
  { i: 3, at: now - 46 * MIN, type: 'turn_ended', reason: 'end_turn' },
  { i: 4, at: now - 14 * MIN, type: 'prompt', id: 'p2', text: 'Good. And choosing the columns?', source: 'human' },
  { i: 5, at: now - 14 * MIN, type: 'turn_started' },
  {
    i: 6,
    at: now - 12 * MIN,
    type: 'agent_text',
    messageId: 'm2',
    text: 'Its design is waiting for you. It keeps the columns you picked last time, so the second export is one click.',
  },
  { i: 7, at: now - 12 * MIN, type: 'turn_ended', reason: 'end_turn' },
]

/** Two open notes, so the panel has its Notes tab beside Features. */
export const notes = [
  { id: 'n1', projectId: 'proj_1', text: 'The export button jumps when the menu opens', status: 'open', createdAt: now - 20 * MIN, updatedAt: now - 20 * MIN },
  { id: 'n2', projectId: 'proj_1', text: 'Would love a way to pin an export I keep using', status: 'open', createdAt: now - 3 * HOUR, updatedAt: now - 3 * HOUR },
] as unknown as ProjectNote[]
