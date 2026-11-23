import type { Need } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { WorkingEntry } from '../src/components/WorkingNow'
import { listItem } from '../test/fixtures'

/**
 * Sample data for /preview/working-now.html
 * (docs/features/no-worker-limit-and-the-foot-shows-everyone-working,
 * decisions 2, 4–7): the open project's features and live workers as the real
 * `Sidebar` reads them, and every agent with a turn running on the machine —
 * leads, orchestrator chats, workers and reviews, this project's and
 * another's — as the foot's `WorkingNow` takes them, longest-running first.
 */

export type ListedWorker = RouterOutputs['worker']['listLive'][number]

const now = Date.now()
const SEC = 1000
const MIN = 60_000
const HOUR = 60 * MIN

/** The open project, and another on the same machine whose agents also work. */
export const HERE = { id: 'proj_1', name: 'shopfront' }
const LEDGER = { id: 'proj_2', name: 'ledger-api' }

let n = 0
const id = (prefix: string) => `${prefix}_${++n}`

function feature(title: string, over: Partial<FeatureListItem> = {}): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return {
    ...listItem({ id: id('feat'), slug, lastActivityAt: now - (n % 7) * 5 * MIN - 2 * MIN }),
    branch: `feature/${slug}`,
    title,
    ...over,
  } as FeatureListItem
}

const tickets = (total: number, done: number) => ({ total, pending: total - done, burning: 0, done, failed: 0, cancelled: 0 })

type Shown = 'working' | 'idle' | 'needs-you' | 'held'

/** A worker as `worker.listLive` serves it. */
function worker(
  f: FeatureListItem,
  label: string,
  shown: Shown,
  { ago = 3 * MIN, born = 30 * MIN, kind = 'with-you', held }: { ago?: number; born?: number; kind?: string; held?: string } = {},
): ListedWorker {
  const wid = id('sess')
  const status = shown === 'held' ? 'queued' : shown === 'idle' ? 'working' : shown
  return {
    id: wid,
    featureId: f.id,
    projectId: f.projectId,
    label,
    purpose: `${label} for ${f.title.toLowerCase()}`,
    kind,
    status,
    startedBy: 'lead',
    model: 'claude-opus-5-5',
    branch: `${f.branch}--${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    failure: null,
    createdAt: now - born,
    updatedAt: now - ago,
    need: shown === 'needs-you' ? ({ why: 'pick the badge colour', since: now - ago, threadId: wid, by: 'agent' } satisfies Need) : null,
    turnRunning: shown === 'working',
    heldBy: shown === 'held' ? (held ?? null) : null,
    previewPath: null,
    passPort: 4514,
  } as unknown as ListedWorker
}

function epic(title: string, color: ThreadEntry['color'], icon: ThreadEntry['icon']): ThreadEntry {
  return {
    id: id('chat'),
    title,
    role: 'project',
    state: 'idle',
    createdAt: now - 9 * HOUR,
    updatedAt: now - 40 * MIN,
    runtime: 'claude-code',
    epicNamed: true,
    need: null,
    color,
    icon,
  } as ThreadEntry
}

export interface Sample {
  features: FeatureListItem[]
  chats: ThreadEntry[]
  /** This project's live workers, as `worker.listLive` serves them. */
  workers: ListedWorker[]
  /** Every agent working on the machine, as the foot's `WorkingNow` takes them. */
  agents: WorkingEntry[]
  /** The open feature and its lead's chat: its card holds its worker rows. */
  open: { feature: FeatureListItem; lead: ThreadEntry }
}

/** The project: one epic, and two features of no epic whose workers sit under them. */
function project() {
  const search = epic('Search that works', 'teal', 'compass')
  const filters = feature('Search filters', { chatId: search.id, ticketCounts: tickets(5, 1) })
  const coupons = feature('Checkout coupons', { ticketCounts: tickets(6, 2) })
  const darkMode = feature('Dark mode', { ticketCounts: tickets(4, 3) })
  const backlog = ['Gift cards', 'Invite a teammate'].map((t) => feature(t, { status: 'draft' }))
  const shipped = ['Cart drawer', 'Project rail', 'Address autocomplete'].map((t, i) =>
    feature(t, { status: 'shipped', lastActivityAt: now - (i + 1) * 5 * HOUR }),
  )
  const ledger = { exports: feature('CSV export', { projectId: LEDGER.id }), keys: feature('API keys', { projectId: LEDGER.id }) }
  return { search, filters, coupons, darkMode, backlog, shipped, ledger }
}

type P = ReturnType<typeof project>

const featuresOf = (p: P) => [p.filters, p.coupons, p.darkMode, ...p.backlog, ...p.shipped]

/** Checkout coupons is open, its lead's chat in front. */
const openOf = (p: P): Sample['open'] => ({
  feature: p.coupons,
  lead: {
    id: 'thread_lead',
    title: 'Checkout coupons',
    role: 'main',
    state: 'idle',
    createdAt: now - 24 * HOUR,
    updatedAt: now - 2 * MIN,
    runtime: 'claude-code',
    need: null,
  } as ThreadEntry,
})

const where = (f: FeatureListItem) => (f.projectId === LEDGER.id ? LEDGER : HERE)

/** A feature's lead, working. */
const lead = (f: FeatureListItem, since: number): WorkingEntry => ({
  id: id('chat'),
  role: 'lead',
  name: f.title,
  featureId: f.id,
  featureTitle: f.title,
  projectId: where(f).id,
  projectName: where(f).name,
  since,
})

/** A worker or review, working. */
const busy = (w: ListedWorker, f: FeatureListItem, since: number): WorkingEntry => ({
  id: w.id,
  role: w.kind === 'review' ? 'review' : 'worker',
  name: w.label,
  featureId: f.id,
  featureTitle: f.title,
  projectId: where(f).id,
  projectName: where(f).name,
  since,
})

/** An orchestrator or epic chat, working. */
const orchestrator = (name: string, at: { id: string; name: string }, since: number): WorkingEntry => ({
  id: id('chat'),
  role: 'orchestrator',
  name,
  featureId: null,
  featureTitle: null,
  projectId: at.id,
  projectName: at.name,
  since,
})

/** Workers with no turn running (decision 4): one asks you, one idles between turns. */
function resting(p: P) {
  return [
    worker(p.coupons, 'Badge design', 'needs-you', { ago: 2 * MIN, born: 50 * MIN }),
    worker(p.filters, 'Facet chips', 'idle', { ago: 9 * MIN, born: 25 * MIN }),
  ]
}

const byAge = (agents: WorkingEntry[]) => [...agents].sort((a, b) => a.since - b.since)

/** No turn runs anywhere: no line in the foot, though Badge design asks and Facet chips idles. */
function noneState(): Sample {
  const p = project()
  return { features: featuresOf(p), chats: [p.search], open: openOf(p), workers: resting(p), agents: [] }
}

/** Two leads at work here, and nothing else: "2 working". */
function leadsState(): Sample {
  const p = project()
  p.coupons.working = true
  p.darkMode.working = true
  return {
    features: featuresOf(p),
    chats: [p.search],
    open: openOf(p),
    workers: resting(p),
    agents: byAge([lead(p.coupons, now - 4 * MIN), lead(p.darkMode, now - 40 * SEC)]),
  }
}

/** A busy machine: leads, a worker, a review and an orchestrator, here and in ledger-api — "6 working". */
function busyState(): Sample {
  const p = project()
  const api = worker(p.coupons, 'Coupon API', 'working', { ago: 20 * SEC, born: 12 * MIN, kind: 'on-its-own' })
  const review = worker(p.ledger.keys, 'Review', 'working', { ago: 30 * SEC, born: 3 * MIN, kind: 'review' })
  p.coupons.working = true
  p.darkMode.working = true
  return {
    features: featuresOf(p),
    chats: [{ ...p.search, state: 'working' } as ThreadEntry],
    open: openOf(p),
    workers: [...resting(p), api],
    agents: byAge([
      lead(p.ledger.exports, now - 26 * MIN),
      busy(api, p.coupons, now - 12 * MIN),
      lead(p.coupons, now - 7 * MIN),
      busy(review, p.ledger.keys, now - 3 * MIN),
      orchestrator('Search that works', HERE, now - 90 * SEC),
      lead(p.darkMode, now - 20 * SEC),
    ]),
  }
}

const HOLD = 'usage limit until 14:00'

/** Theme toggle is held by its account's usage limit: its row says "held", and the foot leaves it out. */
function heldState(): Sample {
  const p = project()
  const api = worker(p.coupons, 'Coupon API', 'working', { ago: 20 * SEC, born: 12 * MIN, kind: 'on-its-own' })
  const toggle = worker(p.darkMode, 'Theme toggle', 'held', { ago: 26 * MIN, born: 26 * MIN, held: HOLD })
  p.coupons.working = true
  return {
    features: featuresOf(p),
    chats: [p.search],
    open: openOf(p),
    workers: [...resting(p), api, toggle],
    agents: byAge([busy(api, p.coupons, now - 12 * MIN), lead(p.coupons, now - 2 * MIN)]),
  }
}

export type StateKey = 'none' | 'leads' | 'busy' | 'open' | 'held'

const RAW_STATES: { key: StateKey; label: string; hint: string; make: () => Sample }[] = [
  {
    key: 'none',
    label: 'Nothing working',
    hint: 'No turn runs anywhere: no line in the foot. Badge design asks you and Facet chips idles; neither counts (decisions 4, 6).',
    make: noneState,
  },
  { key: 'leads', label: 'Leads only', hint: 'Two leads at work and no workers: "2 working". The old line said nothing here.', make: leadsState },
  {
    key: 'busy',
    label: 'Busy machine',
    hint: 'Leads, a worker, a review and an epic chat, here and in ledger-api: "6 working", with no limit.',
    make: busyState,
  },
  {
    key: 'open',
    label: 'List open',
    hint: 'The foot line clicked: longest-running first, each with how long its turn has run and what it is; another project’s rows name it. A row opens its chat.',
    make: busyState,
  },
  {
    key: 'held',
    label: 'Held worker',
    hint: 'Theme toggle waits on its account’s usage limit: its own row says "held", and the foot counts only the two at work (decision 7).',
    make: heldState,
  },
]

/** Each state numbers its ids from 1, so a state built twice (StrictMode) renders the same ids. */
export const STATES = RAW_STATES.map((s) => ({
  ...s,
  make: () => {
    n = 0
    return s.make()
  },
}))
