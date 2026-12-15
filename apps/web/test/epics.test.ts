import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { needCount } from '../src/components/SidebarEpicFeatures'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import {
  backlogEpics,
  epicNameOf,
  epicsFrom,
  isNewChat,
  isRouting,
  orderEpicList,
  orderLone,
  shelfFeatureWords,
  type Epic,
} from '../src/lib/feature-ui/epics'
import { listItem, need } from './fixtures'

/**
 * The sidebar as a list of epics (docs/features/orchestrator-chats-become-epics):
 * membership by origin chat, Other features, yellow first, the nested words,
 * and the list drawn as static markup (tier 1).
 */

const chat = (id: string, title: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id,
  title,
  role: 'project',
  state: 'idle',
  createdAt: 0,
  updatedAt: 0,
  runtime: 'claude-code',
  need: null,
  ...over,
})

/** A feature cut by `chatId`. */
const feature = (id: string, chatId: string | null, over: Partial<FeatureListItem> = {}): FeatureListItem =>
  ({ ...listItem({ id }), title: id, chatId, ...over }) as FeatureListItem

const asking = (why: string) => need(why)
const everyone = () => true

describe('membership (decisions 6, 7)', () => {
  const pay = chat('pay', 'Payment System', { createdAt: 2 })
  const ship = chat('ship', 'Shipping', { createdAt: 1 })

  it('nests a feature under the chat it came from, whoever runs it', () => {
    const features = [
      feature('mine', 'pay'),
      feature('taken', 'pay'),
    ]
    const { epics, other } = epicsFrom([pay, ship], features, everyone)
    expect(epics.find((e) => e.chat.id === 'pay')?.features.map((x) => x.feature.id)).toEqual(['mine', 'taken'])
    expect(epics.find((e) => e.chat.id === 'ship')?.features).toEqual([])
    expect(other).toEqual([])
  })

  it('sends a feature with no origin chat, or one not listed, to Other features', () => {
    const features = [feature('loose', null), feature('lost', 'gone'), feature('quiet', 'ship')]
    const { epics, other } = epicsFrom([pay, ship], features, (t) => t.id === 'pay')
    expect(epics.map((e) => e.chat.id)).toEqual(['pay'])
    expect(other.map((f) => f.id)).toEqual(['loose', 'lost', 'quiet'])
  })

  it('makes only orchestrator chats epics', () => {
    const { epics } = epicsFrom([pay, chat('w', 'A worker', { role: 'worker' })], [], everyone)
    expect(epics.map((e) => e.chat.id)).toEqual(['pay'])
  })

  it('leaves parked, shipped and archived features out of an epic’s work in motion (decision 9)', () => {
    const features = [
      feature('parked', 'pay', { status: 'draft', upNext: false }),
      feature('next', 'pay', { status: 'draft', upNext: true }),
      feature('done', 'pay', { status: 'shipped' }),
      feature('gone', null, { status: 'archived' }),
    ]
    const { epics, other } = epicsFrom([pay], features, everyone)
    expect(epics[0]!.features.map((x) => x.feature.id)).toEqual(['next'])
    expect(other).toEqual([])
  })

  // epics-hold-their-own-work decisions 3, 9: an epic holds its parked drafts;
  // a draft of no epic shows only on the All features page.
  it('holds each epic’s parked drafts in `parked`, newest moved first, and no loose draft in Other features', () => {
    const features = [
      feature('old idea', 'pay', { status: 'draft', upNext: false, lastActivityAt: 1 }),
      feature('new idea', 'pay', { status: 'draft', upNext: false, lastActivityAt: 5 }),
      feature('next', 'pay', { status: 'draft', upNext: true }),
      feature('their idea', 'ship', { status: 'draft', upNext: false }),
      feature('loose idea', null, { status: 'draft', upNext: false }),
      feature('unlisted idea', 'quiet', { status: 'draft', upNext: false }),
      feature('loose and moving', null),
    ]
    const { epics, other } = epicsFrom([pay, ship], features, everyone)
    const of = (id: string) => epics.find((e) => e.chat.id === id)!
    expect(of('pay').parked?.map((f) => f.id)).toEqual(['new idea', 'old idea'])
    expect(of('pay').features.map((x) => x.feature.id)).toEqual(['next'])
    expect(of('ship').parked?.map((f) => f.id)).toEqual(['their idea'])
    expect(other.map((f) => f.id)).toEqual(['loose and moving'])
  })

  it('counts what each epic shipped from the list the shelves read (epics-that-look-alive decision 4)', () => {
    const features = [
      feature('done', 'pay', { status: 'shipped' }),
      feature('done too', 'pay', { status: 'shipped' }),
      feature('elsewhere', 'ship', { status: 'shipped' }),
      feature('loose', null, { status: 'shipped' }),
      feature('moving', 'pay'),
      feature('gone', 'pay', { status: 'archived' }),
    ]
    const { epics } = epicsFrom([pay, ship], features, everyone)
    expect(epics.map((e) => [e.chat.id, e.shipped])).toEqual([
      ['pay', 2],
      ['ship', 1],
    ])
  })

  it("takes each epic's colour and icon from its chat, none while unset", () => {
    const { epics } = epicsFrom([{ ...pay, color: 'rose', icon: 'rocket' }, ship], [], everyone)
    expect(epics.map((e) => [e.color, e.icon])).toEqual([
      ['rose', 'rocket'],
      [null, null],
    ])
  })
})

describe('the order (decision 8)', () => {
  const quiet = chat('quiet', 'Quiet', { createdAt: 3 })
  const asks = chat('asks', 'Asks', { createdAt: 1, need: need('Which provider?', { threadId: 'asks' }) })
  const needs = chat('needs', 'Needs', { createdAt: 2 })

  it('puts epics with something yellow first, the rest newest started first', () => {
    const features = [feature('wants', 'needs', { need: asking('Which retry policy?') })]
    const { epics } = epicsFrom([quiet, asks, needs], features, everyone)
    const groups = orderEpicList(epics)
    expect(groups.map((g) => g.epic.chat.id)).toEqual(['needs', 'asks', 'quiet'])
  })

  it('puts epics in motion above idle ones, even when the idle one is newer', () => {
    const working = chat('working', 'Working', { createdAt: 1, state: 'working' })
    const groups = orderEpicList(epicsFrom([quiet, working], [], everyone).epics)
    expect(groups.map((g) => g.epic.chat.id)).toEqual(['working', 'quiet'])
  })

  it('keeps features with no epic out of the epics, in their own order: needs you first (new-work-finds-its-own-home decision 7)', () => {
    const loose = [feature('calm', null), feature('loud', null, { need: asking('Which retry policy?') })]
    const { epics, other } = epicsFrom([quiet, asks], loose, everyone)
    expect(orderEpicList(epics).map((g) => g.epic.chat.id)).toEqual(['asks', 'quiet'])
    expect(orderLone(other).map((f) => f.id)).toEqual(['loud', 'calm'])
  })

  it('puts the features that need you first inside an epic', () => {
    const features = [feature('calm', 'quiet'), feature('wants', 'quiet', { need: asking('Which retry policy?') })]
    const [group] = orderEpicList(epicsFrom([quiet], features, everyone).epics)
    expect(group?.kind === 'epic' && group.epic.features.map((x) => x.feature.id)).toEqual(['wants', 'calm'])
  })
})

describe('the shelves name their epic (decision 21)', () => {
  const chats = [chat('pay', 'Payment System')]
  it('reads the epic quietly, or nothing with no epic', () => {
    const shipped = feature('s', 'pay', { status: 'shipped' })
    expect(epicNameOf(shipped, chats)).toBe('Payment System')
    expect(shelfFeatureWords(shipped, 'Shipped', epicNameOf(shipped, chats))).toBe('Payment System')
    const loose = feature('l', null, { status: 'draft' })
    expect(shelfFeatureWords(loose, 'Ready to start', epicNameOf(loose, chats))).toBe('Ready to start')
  })
})

describe('the epic a parked feature is filed under (a-backlog-you-can-see decision 1)', () => {
  const named = chat('dark', 'Dark Mode', { title: 'Dark Mode' })
  const chats = [chat('pay', 'Payment System'), named, chat('asked', 'New chat'), chat('lead', 'Lead', { role: 'main' })]
  const of = backlogEpics(chats, [feature('a', 'pay'), feature('b', 'dark')])
  const filed = (chatId: string | null, startedInThreadId: string | null = null) => of({ chatId, startedInThreadId })?.id ?? null

  it('is the one it belongs to, else the one it came from', () => {
    expect(filed('pay', 'dark')).toBe('pay')
    expect(filed(null, 'dark')).toBe('dark')
    expect(filed(null)).toBeNull()
  })

  it('is none for a chat that is no epic, or one the list does not hold', () => {
    expect(filed(null, 'asked')).toBeNull()
    expect(filed(null, 'lead')).toBeNull()
    expect(filed(null, 'gone')).toBeNull()
    expect(filed('gone', 'dark')).toBeNull()
  })
})

describe('the list (SidebarEpics, static markup)', () => {
  const render = (epics: Epic[], lone: FeatureListItem[] = [], total = epics.length) =>
    renderToStaticMarkup(
      createElement(SidebarEpics, {
        epics,
        lone,
        total,
        currentChat: null,
        currentFeature: null,
        onOpenEpic: () => {},
        onSelectFeature: () => {},
        onAllEpics: () => {},
      }),
    )
  const pay = chat('pay', 'Payment System', { need: need('Which provider first?', { threadId: 'pay' }) })
  const ship = chat('ship', 'Shipping')

  it('heads the list with "Epics", the door to every epic, and has no "All N epics" row (a-calmer-sidebar-again)', () => {
    const html = render(epicsFrom([pay, ship], [], everyone).epics, [], 7)
    expect(html).toContain('title="All 7 epics"')
    expect(html).toMatch(/<h2[^>]*><button[^>]*>Epics</)
    expect(html).not.toContain('>All 7 epics<')
    expect(html).not.toContain('Orchestrator')
  })

  it('tops the list with New, the Ask box, which steps out while New is open and holds its unsent words (new-work-finds-its-own-home decision 9)', () => {
    const box = (open: boolean, newDraft = '') =>
      renderToStaticMarkup(
        createElement(SidebarEpics, {
          epics: epicsFrom([pay], [], everyone).epics,
          total: 1,
          currentChat: null,
          currentFeature: null,
          onOpenEpic: () => {},
          onSelectFeature: () => {},
          onAllEpics: () => {},
          onNewEpic: () => {},
          newEpicOpen: open,
          newDraft,
        }),
      )
    const closed = box(false)
    expect(closed).toContain('aria-label="New: What are we building?"')
    expect(closed).not.toContain('New epic')
    expect(closed.indexOf('What are we building?')).toBeLessThan(closed.indexOf('Payment System'))
    expect(closed).not.toContain('It finds its own home')
    expect(box(true)).not.toContain('data-ask-new')
    expect(box(true)).not.toContain('<button type="button" aria-label="New:')
    const held = box(false, 'Make the export faster\nand smaller')
    expect(held).toContain('Make the export faster')
    expect(held).toContain('Not sent yet')
    expect(render(epicsFrom([pay], [], everyone).epics)).not.toContain('What are we building?')
  })

  it("paints each epic in its colour and icon, an idle one as the same card with what it shipped (new-work-finds-its-own-home decision 7)", () => {
    const idle = chat('idle', 'Old Work', { color: 'rust', icon: 'wrench', updatedAt: Date.now() - 2 * 3600_000 })
    const features = [feature('done', 'idle', { status: 'shipped' }), feature('also', 'idle', { status: 'shipped' })]
    const html = render(epicsFrom([pay, idle], features, everyone).epics)
    expect(html).toContain('--color-epic-rust')
    expect(html).toContain('lucide-wrench')
    expect(html).toContain('2 shipped')
    // The asking epic, with no colour or icon yet: blue, and the default chat bubble.
    expect(html).toContain('--color-epic-blue')
    expect(html).toMatch(/lucide-message-square/)
  })

  it('marks an epic whose chat needs you with a question in its head, its agent’s line on hover (a-calmer-sidebar decision 10)', () => {
    const html = render(epicsFrom([pay], [], everyone).epics)
    expect(html).toContain('title="Payment System — Needs you · Which provider first?"')
    expect(html).toContain('aria-label="Asks you"')
    expect(html).not.toContain('bg-warning')
  })

  it('grays the epic’s dot once its chat is seen, and shows none while its turn runs (dots-go-when-you-ve-seen-them)', () => {
    const seen = chat('pay', 'Payment System', { need: need('Which provider first?', { threadId: 'pay', seen: true }) })
    expect(render(epicsFrom([pay], [], everyone).epics)).not.toContain('Asks you · seen')
    expect(render(epicsFrom([seen], [], everyone).epics)).toContain('aria-label="Asks you · seen"')
    const busy = chat('pay', 'Payment System', { state: 'working', need: need('Which provider first?', { threadId: 'pay', busy: true }) })
    const html = render(epicsFrom([busy], [], everyone).epics)
    expect(html).not.toContain('Asks you')
    expect(html).toContain('Working')
  })

  it('counts only the features whose need the human has not opened (decision 8)', () => {
    const asks = (id: string, over = {}) => feature(id, 'pay', { need: need('Which?', { threadId: id, ...over }) })
    const [epic] = epicsFrom([chat('pay', 'Payment System')], [asks('a'), asks('b', { seen: true }), asks('c', { busy: true })], everyone).epics
    expect(needCount(epic!.features)).toBe(1)
  })

  it('reads a chat that only works or waits on a guess as no need: no amber, no "Asking"', () => {
    const html = render(epicsFrom([chat('w', 'Working epic', { state: 'working' })], [], everyone).epics)
    expect(html).toContain('Working')
    expect(html).not.toContain('bg-warning')
    expect(html).not.toContain('Asking')
  })

  it('folds the features that don’t need you into one line, with no owner prefix, then Quick features under an Epics heading (new-work-finds-its-own-home decision 7)', () => {
    const features = [
      feature('Retry policy', 'pay'),
      feature('Labels', 'pay', { working: true }),
      feature('Loose', null),
    ]
    const { epics, other } = epicsFrom([pay, ship], features, everyone)
    const html = render(epics, other)
    expect(html).toContain('role="group" aria-label="Payment System"')
    // The tray's work token: a mark and a bare count, the hover with the words (a-calmer-sidebar-again).
    expect(html).toContain('aria-label="Payment System: 1 working · 1 idle"')
    expect(html).not.toContain('>1 working<')
    expect(html).not.toContain('>Retry policy<')
    expect(html).not.toContain('Yours ·')
    expect(html).not.toContain('With Shipping')
    expect(html).not.toContain('Other features')
    expect(html).toMatch(/>Epics<svg[^>]*>.*?<\/svg><\/button><\/h2>/)
    expect(html).toContain('>Quick features</h2>')
    expect(html).toContain('>Loose<')
    expect(html.indexOf('>Epics<')).toBeLessThan(html.indexOf('Payment System'))
    expect(html.indexOf('Payment System')).toBeLessThan(html.indexOf('Quick features'))
  })
})


describe('a New chat still routing (new-work-finds-its-own-home decision 14)', () => {
  const named = chat('pay', 'Payment System', { epicNamed: true })
  const renamed = chat('mine', 'Mine', { humanNamed: true })
  const fresh = chat('new', 'CSV export for invoices', { state: 'waiting', need: need('Where the work goes', { threadId: 'new' }) })
  const cut = chat('cut', 'Old unnamed epic')

  it('is a project chat nobody named that cut no feature', () => {
    const features = [feature('a', 'cut')]
    expect(isRouting(fresh, features)).toBe(true)
    expect(isRouting(named, features)).toBe(false)
    expect(isRouting(renamed, features)).toBe(false)
    expect(isRouting(cut, features)).toBe(false)
    expect(isRouting(chat('w', 'Worker', { role: 'worker' }), features)).toBe(false)
  })

  it('is over once routed: a hidden New chat is neither routing nor an epic', () => {
    const routed = chat('kept', 'Notes list timestamp', { hidden: true })
    expect(isRouting(routed, [])).toBe(false)
    expect(isNewChat(routed, [])).toBe(true)
    expect(isNewChat(fresh, [])).toBe(true)
    expect(isNewChat(named, [])).toBe(false)
  })

  it('is no epic card: the Ask box wears its words instead (decision 15)', () => {
    const html = renderToStaticMarkup(
      createElement(SidebarEpics, {
        epics: epicsFrom([named, fresh], [], (t) => !isRouting(t, [])).epics,
        routing: [fresh],
        total: 2,
        currentChat: null,
        currentFeature: null,
        onOpenEpic: () => {},
        onSelectFeature: () => {},
        onAllEpics: () => {},
        onNewEpic: () => {},
      }),
    )
    expect(html).toContain('data-routing="new"')
    expect(html).toContain('Waiting for you · where it goes')
    expect(html).not.toContain('data-epic="new"')
    expect(html).toContain('data-epic="pay"')
    expect(html).not.toContain('What are we building?')
    expect(html.indexOf('CSV export for invoices')).toBeLessThan(html.indexOf('Payment System'))
  })
})
