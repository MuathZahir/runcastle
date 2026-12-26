import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { needsAllDone } from '../src/components/SidebarEpicFeatures'
import { featurePhoneStatus } from '../src/components/phone/phone-views'
import { LiveState } from '../src/components/chat/thread/FeatureCards'
import { DoneDot } from '../src/ui'
import type { FeatureListItem, Project } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { epicsFrom, type Epic } from '../src/lib/feature-ui/epics'
import { overviewOf, projectAllDone, unseenOffers } from '../src/lib/projects'
import { railTiles } from '../src/lib/project-rail'
import { listItem, need } from './fixtures'

/**
 * A green dot when work is done (docs/features/a-green-dot-when-work-is-done):
 * a feature ready to test and an epic that offered to complete wear the green
 * done mark, a disc with a check, so "come and look" reads apart from a
 * question's plain dot. Tier 1: static markup and the pure rules.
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
const feature = (id: string, chatId: string | null, over: Partial<FeatureListItem> = {}): FeatureListItem =>
  ({ ...listItem({ id }), title: id, chatId, ...over }) as FeatureListItem
const ready = (id: string, chatId: string | null, over = {}) => feature(id, chatId, { need: need('Ready to test · checkout/empty-cart.ts', { threadId: id, ...over }) })
const asks = (id: string, chatId: string | null, over = {}) => feature(id, chatId, { need: need('Which provider first?', { threadId: id, ...over }) })
const everyone = () => true

const render = (epics: Epic[], lone: FeatureListItem[] = []) =>
  renderToStaticMarkup(
    createElement(SidebarEpics, {
      epics,
      lone,
      total: epics.length,
      currentChat: null,
      currentFeature: null,
      onOpenEpic: () => {},
      onSelectFeature: () => {},
      onAllEpics: () => {},
    }),
  )

describe('the done mark', () => {
  it('is a green disc with a check, gray with its check once seen (decisions 2, 3)', () => {
    const fresh = renderToStaticMarkup(createElement(DoneDot, { label: 'Ready to test' }))
    expect(fresh).toContain('bg-success')
    expect(fresh).toContain('<svg')
    expect(fresh).toContain('aria-label="Ready to test"')
    const seen = renderToStaticMarkup(createElement(DoneDot, { label: 'Ready to test', seen: true }))
    expect(seen).not.toContain('bg-success')
    expect(seen).toContain('<svg')
    expect(seen).toContain('aria-label="Ready to test · seen"')
  })
})

describe('feature rows', () => {
  it('wear the done mark when ready to test and the plain dot when they ask', () => {
    const { epics, other } = epicsFrom([], [ready('Ship it', null), asks('Which one', null)], everyone)
    const html = render(epics, other)
    expect(html).toMatch(/aria-label="Ready to test"[^>]*class="[^"]*bg-success/)
    expect(html).toContain('aria-label="Asks you"')
  })

  it('keep the check once seen', () => {
    const { epics, other } = epicsFrom([], [ready('Ship it', null, { seen: true })], everyone)
    expect(render(epics, other)).toContain('aria-label="Ready to test · seen"')
  })
})

describe('an epic (decisions 4, 6)', () => {
  it('turns its count green, with a check, only when everything it counts is ready to test', () => {
    const allDone = epicsFrom([chat('pay', 'Payment System')], [ready('a', 'pay'), ready('b', 'pay')], everyone).epics
    expect(needsAllDone(allDone[0]!.features)).toBe(true)
    expect(render(allDone)).toContain('aria-label="2 ready to test"')

    const mixed = epicsFrom([chat('pay', 'Payment System')], [ready('a', 'pay'), asks('b', 'pay')], everyone).epics
    expect(needsAllDone(mixed[0]!.features)).toBe(false)
    expect(render(mixed)).toContain('aria-label="2 need you"')
  })

  it('keeps its colour when its own chat asks, even with only done features', () => {
    const pay = chat('pay', 'Payment System', { need: need('Which provider first?', { threadId: 'pay' }) })
    const html = render(epicsFrom([pay], [ready('a', 'pay')], everyone).epics)
    expect(html).toContain('aria-label="1 needs you"')
    expect(html).not.toContain('ready to test"')
  })

  it('wears the done mark while its offer to complete stands, gray once opened', () => {
    const offered = chat('pay', 'Payment System', { closeOfferedAt: 5 })
    expect(render(epicsFrom([offered], [ready('a', 'pay')], everyone).epics)).toContain('aria-label="Ready to complete"')
    expect(render(epicsFrom([offered], [], everyone).epics)).toContain('aria-label="Ready to complete"')
    const opened = chat('pay', 'Payment System', { closeOfferedAt: 5, closeOfferSeen: true })
    expect(render(epicsFrom([opened], [], everyone).epics)).toContain('aria-label="Ready to complete · seen"')
  })

  it('shows no done mark for an offer while its own chat asks', () => {
    const both = chat('pay', 'Payment System', { closeOfferedAt: 5, need: need('Which?', { threadId: 'pay' }) })
    expect(render(epicsFrom([both], [], everyone).epics)).not.toContain('Ready to complete')
  })
})

describe('the rail and other places (decision 5)', () => {
  const project = (id: string): Project => ({ id, name: id, repoPath: `/code/${id}`, position: 0 })

  it('is green only when every unseen wait in the project is ready to test', () => {
    expect(projectAllDone([ready('a', null)])).toBe(true)
    expect(projectAllDone([ready('a', null), asks('b', null)])).toBe(false)
    expect(projectAllDone([ready('a', null)], 1)).toBe(false)
    expect(projectAllDone([ready('a', null), asks('b', null, { seen: true })])).toBe(true)
    expect(projectAllDone([])).toBe(false)
  })

  it('marks the rail tile done, never without needing you', () => {
    const tiles = railTiles([project('p1'), project('p2'), project('p3')], [[ready('a', null)], [ready('a', null), asks('b', null)], []], null)
    expect(tiles.map((t) => [t.needsYou, !!t.done])).toEqual([
      [true, true],
      [true, false],
      [false, false],
    ])
  })

  it('lights for an epic ready to complete: green alone, amber beside a question, none in front (a-finished-epic-shows-on-the-project-rail)', () => {
    const projects = ['p1', 'p2', 'p3', 'p4', 'p5'].map(project)
    const tiles = railTiles(projects, [[], [ready('a', null)], [asks('b', null)], [], []], 'p5', [0, 0, 0, 1, 0], [], [1, 1, 1, 1, 1])
    expect(tiles.map((t) => [t.needsYou, !!t.done])).toEqual([
      [true, true],
      [true, true],
      [true, false],
      [true, false],
      [false, false],
    ])
  })

  it('counts only the offers not opened since', () => {
    const offer = (threadId: string, unseen: boolean) => ({ threadId, title: threadId, unseen })
    expect(unseenOffers({ ...overviewOf([]), epicOffers: [offer('a', true), offer('b', false)] })).toBe(1)
    expect(unseenOffers(undefined)).toBe(0)
  })

  it('gives the phone bar the done tone for ready to test', () => {
    expect(featurePhoneStatus({ kind: 'needsYou', label: 'Ready to test' })?.tone).toBe('done')
    expect(featurePhoneStatus({ kind: 'needsYou', label: 'Needs you', why: 'Which?' })?.tone).toBe('waiting')
  })

  it('puts the done mark on a ready feature card in the chat', () => {
    const html = renderToStaticMarkup(createElement(LiveState, { feature: ready('a', null) }))
    expect(html).toContain('bg-success')
    expect(renderToStaticMarkup(createElement(LiveState, { feature: asks('b', null) }))).toContain('bg-warning')
  })
})
