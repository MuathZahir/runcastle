import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import { EpicFeature, waitingWords } from '../src/components/SidebarEpicFeatures'
import { featureStateWords, SidebarThreadRow } from '../src/components/SidebarParts'
import { threadStateWords } from '../src/components/chat/thread/ThreadState'
import { featurePhoneStatus, threadPhoneStatus } from '../src/components/phone/phone-views'
import { limitHeldUntil, rowChip } from '../src/lib/feature-ui/sidebar'
import { featureStatus, type FeatureStatusInput } from '../src/lib/feature-ui/status-line'
import { WORKER_STATUS_WORDS, workerEntry, workerStatusWhy } from '../src/lib/workers'
import { listItem, need, withFoldsOpen } from './fixtures'

/**
 * A thing the usage limit holds says "Waiting for the usage limit" (with when
 * it resumes) wherever a status shows, never Idle; a need, a failure and a
 * running turn outrank it.
 */

const now = new Date(2026, 10, 29, 9, 30).getTime()
const at = new Date(2026, 10, 29, 14, 5).getTime()
const LONG = 'Waiting for the usage limit · resumes 14:05'
const SHORT = 'Waiting for the usage limit'

const held = (over: Parameters<typeof listItem>[0] = {}) => listItem({ limitUntil: at, lastActivityAt: now - 60_000, ...over })

// The rows read the real clock, so the clock stands at `now`: with the wake at
// 14:05 still ahead whatever day the suite runs on.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('a held feature', () => {
  it('is held only while nothing outranks the limit', () => {
    expect(limitHeldUntil(held())).toBe(at)
    expect(limitHeldUntil(held({ working: true }))).toBeNull()
    expect(limitHeldUntil(held({ need: need('Which database?') }))).toBeNull()
    expect(limitHeldUntil(held({ status: 'shipped' }))).toBeNull()
    expect(limitHeldUntil(listItem())).toBeNull()
  })

  it('says so in its row chip and its state words, not Idle', () => {
    expect(rowChip(held(), now)).toEqual({ kind: 'limit', text: SHORT, title: LONG })
    expect(featureStateWords(held(), now)).toBe(LONG)
    expect(featureStateWords(held({ working: true }), now)).toBe('Working')
    expect(featureStateWords(held({ need: need('Which database?') }), now)).toBe('Needs you · Which database?')
    expect(featureStateWords(listItem(), now)).toBe('Idle')
  })

  it('wears the still mark in the sidebar row, with the long words on hover', () => {
    const html = renderToStaticMarkup(
      createElement(EpicFeature, { item: { feature: held() }, active: false, onSelect: () => {}, actions: [] }),
    )
    expect(html).toContain('aria-label="Waiting for the usage limit"')
    expect(html).toContain('title="Demo — Waiting for the usage limit · resumes 14:05 · 1m ago"')
    expect(html).not.toContain('aria-label="Working"')
  })
})

describe('the feature header’s status line', () => {
  const input = (over: Partial<FeatureStatusInput> = {}): FeatureStatusInput => ({
    feature: { status: 'active' },
    need: null,
    working: false,
    agentWorking: false,
    workersWorking: 0,
    driving: false,
    selfPlanning: false,
    declared: false,
    now,
    ...over,
  })

  it('reads the long words in place of Idle', () => {
    expect(featureStatus(input({ limitUntil: at }))).toEqual({ kind: 'limit', label: LONG })
    expect(featureStatus(input({ limitUntil: now - 1 }))).toEqual({ kind: 'limit', label: SHORT })
    expect(featureStatus(input({ limitUntil: null }))).toEqual({ kind: 'idle', label: 'Idle' })
  })

  it('gives way to a need and to a running turn', () => {
    expect(featureStatus(input({ limitUntil: at, working: true })).kind).toBe('working')
    expect(featureStatus(input({ limitUntil: at, need: need('Which database?') })).kind).toBe('needsYou')
  })

  it('says the short form on the phone', () => {
    expect(featurePhoneStatus(featureStatus(input({ limitUntil: at })))).toEqual({ words: SHORT, tone: 'quiet' })
  })
})

describe('a held worker', () => {
  const wire = {
    id: 'w1',
    label: 'Header',
    purpose: 'p',
    kind: 'on-its-own' as const,
    goal: null,
    doneWhen: null,
    model: 'm',
    startedBy: 'lead' as const,
    status: 'working' as const,
    failure: null,
    createdAt: 1,
    updatedAt: 1,
  }

  it('shows the usage limit with when it resumes', () => {
    const w = workerEntry({ ...wire, limitUntil: at, turnRunning: false })
    expect(w).toMatchObject({ status: 'usage-limit', limitUntil: at })
    expect(`${WORKER_STATUS_WORDS[w.status]} · ${workerStatusWhy(w, now)}`).toBe(LONG)
    expect(waitingWords(w, now)).toBe('resumes 14:05')
  })

  it('reads Working while a turn runs, and needs you while it asks', () => {
    expect(workerEntry({ ...wire, limitUntil: at, turnRunning: true }).status).toBe('working')
    expect(workerEntry({ ...wire, limitUntil: at, need: need('Which header?') }).status).toBe('needs-you')
    expect(workerEntry({ ...wire, limitUntil: null }).status).toBe('idle')
  })

  it('wears the still mark under its feature', () => {
    const entry = workerEntry({ ...wire, limitUntil: at })
    const html = withFoldsOpen(() =>
      renderToStaticMarkup(
        createElement(EpicFeature, {
          item: { feature: held() },
          active: false,
          onSelect: () => {},
          actions: [],
          workers: { entries: [entry], current: null, onOpen: () => {}, actionsFor: () => [] },
        }),
      ),
    )
    expect(html).toMatch(/title="Header — Waiting for the usage limit · resumes [^"]+ · p/)
  })
})

describe('a held chat', () => {
  const thread = (over: Partial<ThreadEntry> = {}): ThreadEntry => ({
    id: 't1',
    title: 'Pricing',
    role: 'project',
    state: 'idle',
    createdAt: 0,
    updatedAt: now - 60_000,
    runtime: 'claude-code',
    need: null,
    ...over,
  })

  it('says it waits for the limit in every thread list', () => {
    expect(threadStateWords('idle', now - 60_000, now, at)).toBe('waiting for the usage limit · resumes 14:05')
    expect(threadStateWords('working', now - 60_000, now, at)).toBe('working')
    expect(threadStateWords('idle', now - 60_000, now)).toBe('1m')
    expect(threadPhoneStatus(thread({ limitUntil: at }))).toEqual({ words: SHORT, tone: 'quiet' })
    expect(threadPhoneStatus(thread({ limitUntil: at, state: 'working' }))).toEqual({ words: 'Working', tone: 'working' })
  })

  it('draws its sidebar row with the still mark and the words under its title', () => {
    const html = renderToStaticMarkup(
      createElement(SidebarThreadRow, { thread: thread({ limitUntil: at }), active: false, onOpen: () => {}, actions: [] }),
    )
    expect(html).toContain('aria-label="Waiting for the usage limit"')
    expect(html).toMatch(/Waiting for the usage limit · resumes /)
  })
})
