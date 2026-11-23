import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { EpicColor, EpicIconId } from '../src/lib/epic-look'
import { epicsFrom, type Epic } from '../src/lib/feature-ui/epics'
import { listItem } from '../test/fixtures'

/**
 * Sample data for the epics-hold-their-own-work design pages: one project's
 * epic chats and every feature they cut, in motion, parked, shipped and
 * archived, at the human's real size (about 90 epics, 245 shipped, a handful
 * of drafts, 5 archived). Both pages read the same project: the sidebar
 * (epics-hold-work) through the real `epicsFrom`, the All features page
 * (all-features) straight from the list.
 */

export const now = Date.now()
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

let n = 0

function feature(title: string, chatId: string | null, over: Partial<FeatureListItem> = {}): FeatureListItem {
  n += 1
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return {
    ...listItem({ id: `feat_${n}`, slug, lastActivityAt: now - n * 9 * MIN, ...over }),
    branch: `feature/${slug}`,
    title,
    chatId,
    ...over,
  } as FeatureListItem
}

function chat(
  title: string,
  color: EpicColor,
  icon: EpicIconId | undefined,
  createdAgo: number,
  lastAgo: number,
  state: ThreadEntry['state'] = 'idle',
  why?: string,
): ThreadEntry {
  n += 1
  return {
    id: `chat_${n}`,
    title,
    role: 'project',
    state,
    createdAt: now - createdAgo,
    updatedAt: now - lastAgo,
    runtime: 'claude-code',
    epicNamed: true,
    need: why ? { why, since: now - 20 * MIN, threadId: `chat_${n}`, by: 'agent' } : null,
    color,
    ...(icon ? { icon } : {}),
  }
}

const tickets = (total: number, done: number) => ({ total, pending: total - done, burning: 0, done, failed: 0, cancelled: 0 })

const is = {
  needs: (why: string): Partial<FeatureListItem> => ({ need: { why, since: now - 20 * MIN, threadId: 'lead', by: 'agent' } }),
  lead: (): Partial<FeatureListItem> => ({ liveSession: { status: 'live', awaitingInput: false }, working: true }),
  workers: (k: number, total = 6, done = 2): Partial<FeatureListItem> => ({ workersWorking: k, ticketCounts: tickets(total, done), working: true }),
  idle: (): Partial<FeatureListItem> => ({}),
  upNext: (): Partial<FeatureListItem> => ({ status: 'draft', upNext: true }),
  parked: (ago: number): Partial<FeatureListItem> => ({ status: 'draft', lastActivityAt: now - ago }),
  blocked: (ago: number, after: string): Partial<FeatureListItem> => ({
    status: 'draft',
    lastActivityAt: now - ago,
    dependsOn: [{ featureId: 'feat_dep', slug: after, title: after, status: 'active', upNext: false, satisfied: false }],
  }),
  shipped: (ago: number): Partial<FeatureListItem> => ({ status: 'shipped', lastActivityAt: now - ago }),
  archived: (ago: number): Partial<FeatureListItem> => ({ status: 'archived', lastActivityAt: now - ago }),
}

const SHIPPED_TITLES = [
  'Project rail',
  'Status words tell the truth',
  'Sidebar shows only active chats',
  'Command palette jumps',
  'Owner control in the header',
  'Hand-back button',
  'A restart wakes the chats it cut off',
  'Review package on one page',
  'Drive workers land on their own',
  'Glossary page',
  'Notes from the phone',
  'Epic colours and icons',
]

/** One project: its epic chats and everything they cut. */
export interface Project {
  chats: ThreadEntry[]
  features: FeatureListItem[]
}

export function project(): Project {
  n = 0
  // The busy ones: a card each.
  const status = chat('Agent Status Display', 'rose', 'bot', 20 * HOUR, 12 * MIN, 'waiting', 'Which header chip reads better?')
  const handoff = chat('Worker Handoff Visibility', 'teal', 'workflow', 5 * HOUR, 1 * MIN, 'working')
  const sidebar = chat('Sidebar Cut', 'violet', 'layout', 2 * DAY, 40 * MIN, 'working')
  // At rest: slim rows.
  const tour = chat('Onboarding Tour', 'blue', 'compass', 40 * MIN, 25 * MIN)
  const billing = chat('Billing Export', 'amber', 'credit-card', 2 * DAY, 1 * DAY)
  const rail = chat('Epic Rail Polish', 'green', 'palette', 9 * HOUR, 2 * HOUR)
  const flow = chat('Runcastle Orchestrator Flow', 'rose', undefined, 4 * DAY, 3 * DAY)
  // Epics the sidebar does not list: All 90 epics.
  const old = Array.from({ length: 6 }, (_, i) =>
    chat(['Phone Notifications', 'Design Mode', 'Review Worker', 'Scenario Runner', 'Docs Pages', 'Install Flow'][i]!, 'blue', 'rocket', (30 + i) * DAY, (20 + i) * DAY),
  )

  const features: FeatureListItem[] = [
    // Agent Status Display: one needs you, one working; two parked, one blocked.
    feature('Status chip in the header', status.id, is.needs('Design to approve')),
    feature('Idle timer on rows', status.id, is.workers(1, 4, 1)),
    feature('Status in the phone list', status.id, is.parked(3 * DAY)),
    feature('Quiet hours for status pings', status.id, is.blocked(6 * DAY, 'status-chip-in-the-header')),
    // Worker Handoff Visibility: working, up next, and nine parked ideas.
    feature('Handoff notes in the chat', handoff.id, is.lead()),
    feature('Worker timeline', handoff.id, is.workers(2, 7, 3)),
    feature('Handoff badge on the card', handoff.id, is.upNext()),
    ...[
      'Hand back with a screenshot',
      'Worker cost on the card',
      'Retry a failed worker',
      'Pause a worker',
      'Worker diff preview',
      'Name workers by job',
      'Worker logs download',
      'Hand back to another epic',
      'Worker heartbeat',
    ].map((t, i) => feature(t, handoff.id, is.parked((i + 1) * 7 * HOUR))),
    // Sidebar Cut: two working, nothing parked.
    feature('Epics hold their own work', sidebar.id, is.lead()),
    feature('Close and delete epics', sidebar.id, is.idle()),
    // At rest: Billing Export has two parked drafts; Epic Rail Polish one.
    feature('Export as CSV', billing.id, is.parked(1 * DAY)),
    feature('Invoice PDF branding', billing.id, is.parked(9 * DAY)),
    feature('Rail tile badges', rail.id, is.parked(4 * HOUR)),
    // Drafts with no epic: only on All features.
    feature('Keyboard map', null, is.parked(2 * DAY)),
    feature('Dark terminal palette', null, is.parked(16 * DAY)),
    // Archived.
    ...['PayPal checkout', 'Violet theme', 'Slack bridge', 'Inline diffs v1', 'Voice notes'].map((t, i) =>
      feature(t, i % 2 === 0 ? billing.id : null, is.archived((i + 2) * 6 * DAY)),
    ),
  ]
  // 245 shipped, spread over the epics, newest first.
  const homes = [handoff, handoff, status, billing, billing, billing, rail, rail, rail, flow, ...old, null]
  for (let i = 0; i < 245; i++) {
    const home = homes[i % homes.length]!
    features.push(feature(SHIPPED_TITLES[i] ?? `Shipped feature ${i + 1}`, home?.id ?? null, is.shipped(i < 3 ? (i + 1) * 3 * HOUR : (i + 1) * 14 * HOUR)))
  }
  return { chats: [status, handoff, sidebar, tour, billing, rail, flow, ...old], features }
}

/** The sidebar's epics, as the real sidebar derives them: the listed chats are the first seven. */
export function sidebarEpics(p: Project): { epics: Epic[]; other: FeatureListItem[] } {
  const listed = new Set(p.chats.slice(0, 7).map((t) => t.id))
  return epicsFrom(p.chats, p.features, (t) => listed.has(t.id))
}

/** "All N epics": the human's real count. */
export const TOTAL_EPICS = 90
