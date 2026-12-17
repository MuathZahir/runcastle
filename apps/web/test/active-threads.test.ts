import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { epicCrumb } from '../src/components/SidebarEpics'
import { HoldMark, SidebarThreadList } from '../src/components/SidebarParts'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { Crumbs } from '../src/ui/page'
import {
  featureEpic,
  originFeatures,
  orchestratorLanding,
  threadIsActive,
  WRITTEN_KEEPS_LISTED_MS,
} from '../src/lib/sidebar-threads'
import { listItem } from './fixtures'

const now = 1_000_000_000_000
const DAY = 86_400_000

const thread = (id: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id,
  title: id,
  role: 'project',
  state: 'idle',
  createdAt: now - 10 * DAY,
  updatedAt: now - 10 * DAY,
  runtime: 'claude-code',
  need: null,
  ...over,
})

/** A feature cut by chat `chatId` (its origin, its epic). */
const cut = (title: string, chatId: string, over: Partial<FeatureListItem> = {}): FeatureListItem =>
  ({ ...listItem(), id: title, title, chatId, status: 'active', ...over }) as FeatureListItem
const held = cut

/** A thread that is no epic (a feature's lead chat): today's rule still lists it. */
const other = (id: string, over: Partial<ThreadEntry> = {}): ThreadEntry => thread(id, { role: 'main', ...over })

const active = (t: ThreadEntry, features: FeatureListItem[] = [], current: string | null = null) =>
  threadIsActive(t, { current, features, now })

describe('which threads the Orchestrator lists', () => {
  it('lists an open epic until it is completed or archived, however long it sat idle', () => {
    expect(active(thread('a'))).toBe(true)
    expect(active(thread('a', { lastHumanAt: now - 30 * DAY }))).toBe(true)
    expect(active(thread('a', { closedAt: now - DAY }))).toBe(false)
    expect(active(thread('a', { archivedAt: now - DAY }))).toBe(false)
  })

  it('lists a thread working or asking', () => {
    expect(active(other('a', { state: 'working' }))).toBe(true)
    expect(active(other('a', { state: 'waiting' }))).toBe(true)
  })

  it('lists the thread in front', () => {
    expect(active(other('a'), [], 'a')).toBe(true)
  })

  it('lists a completed epic only while you are in it (a-backlog-you-can-see decision 7)', () => {
    const done = thread('a', { closedAt: now - DAY, lastHumanAt: now - 1 })
    expect(active(done)).toBe(false)
    expect(active(done, [], 'a')).toBe(true)
    expect(active(thread('a', { closedAt: now - DAY, archivedAt: now }), [], 'a')).toBe(false)
  })

  it('lists a thread the human wrote in, for 24 hours', () => {
    expect(active(other('a', { lastHumanAt: now - WRITTEN_KEEPS_LISTED_MS + 1 }))).toBe(true)
    expect(active(other('a', { lastHumanAt: now - WRITTEN_KEEPS_LISTED_MS }))).toBe(false)
  })

  it('lists a thread with words typed and not sent (leaving a new chat must not lose it)', () => {
    const drafted = (id: string) => id === 'a'
    expect(active(other('a'))).toBe(false)
    expect(threadIsActive(other('a'), { current: null, features: [], now, drafted })).toBe(true)
    expect(threadIsActive(other('b'), { current: null, features: [], now, drafted })).toBe(false)
  })

  it('lists a chat that cut a feature in flight or up next, by origin', () => {
    expect(active(other('a'), [cut('f', 'a')])).toBe(true)
    expect(active(other('a'), [cut('f', 'a', { status: 'draft', upNext: true })])).toBe(true)
  })

  it('keeps an epic listed while the human runs a feature it cut (decision 16)', () => {
    expect(active(thread('a'), [cut('f', 'a')])).toBe(true)
    expect(originFeatures('a', [cut('f', 'a')]).map((f) => f.id)).toEqual(['f'])
  })

  it('counts a feature for the epic it belongs to only', () => {
    expect(active(other('a'), [cut('f', 'b')])).toBe(false)
    expect(active(other('b'), [cut('f', 'b')])).toBe(true)
  })

  it('does not count backlog, shipped or archived features, or another chat\'s', () => {
    const features = [
      cut('backlog', 'a', { status: 'draft', upNext: false }),
      cut('shipped', 'a', { status: 'shipped' }),
      cut('archived', 'a', { status: 'archived' }),
      cut('theirs', 'b'),
    ]
    expect(originFeatures('a', features)).toEqual([])
    expect(active(other('a'), features)).toBe(false)
  })

  it('does not list an idle thread nobody wrote in', () => {
    expect(active(other('a'))).toBe(false)
  })
})

describe('arriving at the Orchestrator', () => {
  it('opens the active chat that moved last', () => {
    const threads = [
      thread('old', { state: 'working', updatedAt: now - DAY }),
      thread('new', { state: 'working', updatedAt: now - 1 }),
      thread('done', { closedAt: now - DAY, updatedAt: now }),
    ]
    expect(orchestratorLanding(threads, [], now)).toEqual({ kind: 'chat', threadId: 'new' })
  })

  it('opens an idle open epic: an open epic always counts', () => {
    const threads = [thread('older', { updatedAt: now - 2 * DAY }), thread('newer', { updatedAt: now - DAY })]
    expect(orchestratorLanding(threads, [], now)).toEqual({ kind: 'chat', threadId: 'newer' })
  })

  it('goes to the Conversations page when every epic is completed or archived', () => {
    const threads = [thread('a', { closedAt: now - DAY }), thread('b', { archivedAt: now - DAY })]
    expect(orchestratorLanding(threads, [], now)).toEqual({ kind: 'conversations' })
  })

  it('has nowhere to go in a project with no chats', () => {
    expect(orchestratorLanding([], [], now)).toEqual({ kind: 'none' })
  })

  it('never picks an old drive chat', () => {
    const threads = [
      thread('s', { role: 'old-drive-chat', state: 'working', updatedAt: now }),
      thread('a', { closedAt: now - DAY }),
    ]
    expect(orchestratorLanding(threads, [], now)).toEqual({ kind: 'conversations' })
  })
})

describe('the epic a feature names (decision 15)', () => {
  const threads = [thread('a', { title: 'Payment System' }), thread('w', { role: 'worker' })]
  const open = vi.fn()

  it('is its origin chat, whoever holds it', () => {
    expect(featureEpic({ chatId: 'a' }, threads)?.id).toBe('a')
  })

  it('is nothing with no origin chat, one the list lacks, or a chat that is not an epic', () => {
    expect(featureEpic({ chatId: null }, threads)).toBeNull()
    expect(featureEpic({}, threads)).toBeNull()
    expect(featureEpic({ chatId: 'gone' }, threads)).toBeNull()
    expect(featureEpic({ chatId: 'w' }, threads)).toBeNull()
  })

  it('leads the header with the epic glyph and name, and stays after ship', () => {
    const shipped = cut('f', 'a', { status: 'shipped' })
    const crumb = epicCrumb(shipped, threads, open)
    expect(crumb).not.toBeNull()
    const html = renderToStaticMarkup(createElement(Crumbs, { items: [crumb!, { label: 'f' }] }))
    expect(html).toContain('Payment System')
    expect(html).not.toContain('Orchestrator')
    ;(crumb!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('a')
  })

  it('gives a feature with no epic no crumb', () => {
    expect(epicCrumb(listItem({ chatId: null }), threads, open)).toBeNull()
  })
})

describe('the rows', () => {
  const list = (props: Partial<Parameters<typeof SidebarThreadList>[0]>) =>
    renderToStaticMarkup(
      createElement(SidebarThreadList, {
        threads: [thread('a', { updatedAt: now - 3 * DAY }), thread('b', { updatedAt: now - 3 * DAY })],
        current: null,
        onOpen: () => {},
        actionsFor: () => [],
        more: () => {},
        ...props,
      }),
    )

  it('lists what keep says, and counts every thread in the way to the rest', () => {
    const html = list({ keep: (t) => t.id === 'a', markFor: () => null })
    expect(html).toContain('title="a"')
    expect(html).not.toContain('title="b"')
    expect(html).toContain('All 2 chats')
  })

  it('shows no age on a row marked null, and a ring per feature on a holder', () => {
    const noAge = list({ keep: () => true, markFor: () => null })
    expect(noAge).not.toMatch(/[0-9]+d</)
    const features = [held('one', 'a')]
    const rings = list({ keep: () => true, markFor: () => createElement(HoldMark, { features }) })
    expect(rings).toContain('Holds 1 feature')
    expect(rings).not.toMatch(/[0-9]+d</)
  })

  it('stops at three rings, then counts the rest', () => {
    const features = ['one', 'two', 'three', 'four', 'five'].map((t) => held(t, 'a'))
    const html = renderToStaticMarkup(createElement(HoldMark, { features }))
    expect(html).toContain('Holds 5 features')
    expect(html).toContain('+2')
  })

  it('leaves a list with no mark as it was: five rows, ages and all', () => {
    const threads = Array.from({ length: 7 }, (_, i) => thread(`t${i}`, { updatedAt: now - 3 * DAY }))
    const html = list({ threads, more: undefined })
    expect(html).toContain('Show 2 more')
    expect(html).toMatch(/[0-9]+d</)
  })
})

/** needs-you-is-the-agent-s-call decisions 3, 6: a chat row reads its own need, in its agent's line. */
describe('a chat that needs you', () => {
  it('shows Needs you · <why> under the title, with the amber dot the only mark of the question', () => {
    const asking = thread('a', { need: { why: 'Which retry policy?', since: now, threadId: 'a', by: 'agent' } })
    const html = renderToStaticMarkup(
      createElement(SidebarThreadList, {
        threads: [asking, thread('b')],
        current: null,
        onOpen: () => {},
        actionsFor: () => [],
        keep: () => true,
      }),
    )
    expect(html).toContain('>Needs you · Which retry policy?<')
    expect(html).toContain('title="a — Needs you · Which retry policy?"')
    expect(html.match(/aria-label="Needs you"/g)).toHaveLength(1)
    expect(html).toContain('title="b"')
  })

  it('keeps a chat that needs you listed', () => {
    const asking = other('a', { need: { why: 'Which?', since: now, threadId: 'a', by: 'agent' } })
    expect(threadIsActive(asking, { current: null, features: [], now })).toBe(true)
  })
})
