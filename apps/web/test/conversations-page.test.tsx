// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ConversationsPage, conversationGroup } from '../src/components/project/ConversationsPage'
import type { ThreadEntry } from '../src/lib/chat-thread'

/**
 * The Conversations page (the-orchestrator-s-page decisions 6, 7, 12, 19): every
 * chat of the project, Active first, then by the day of last activity.
 */

const NOW = new Date(2026, 9, 30, 15, 0, 0).getTime()
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

const chat = (over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id: 'sess_1',
  title: 'Read the audit handoff',
  role: 'project',
  state: 'idle',
  createdAt: NOW - 3 * HOUR,
  updatedAt: NOW - 3 * HOUR,
  runtime: 'claude-code',
  need: null,
  ...over,
})

const opened: string[] = []
const mount = (threads: ThreadEntry[]) => render(<ConversationsPage threads={threads} onOpen={(id) => opened.push(id)} now={NOW} />)
/** The groups on the page, top to bottom, each with its rows' titles. */
const groups = () =>
  screen.getAllByRole('region').map((g) => [g.getAttribute('aria-label'), within(g).getAllByRole('button').map((b) => b.title)])

afterEach(() => {
  cleanup()
  opened.length = 0
})

describe('conversationGroup', () => {
  const at = (updatedAt: number) => conversationGroup({ state: 'idle', updatedAt }, NOW)
  const midnight = (daysBack: number) => new Date(2026, 9, 30 - daysBack).getTime()

  it('files an idle chat by the calendar day of its last activity', () => {
    expect(at(midnight(0))).toBe('Today')
    expect(at(midnight(0) - 1)).toBe('Yesterday')
    expect(at(midnight(1))).toBe('Yesterday')
    expect(at(midnight(1) - 1)).toBe('This week')
    expect(at(midnight(7))).toBe('This week')
    expect(at(midnight(7) - 1)).toBe('This month')
    expect(at(midnight(30))).toBe('This month')
    expect(at(midnight(30) - 1)).toBe('Earlier')
  })

  it('keeps a live chat Active whatever its age', () => {
    expect(conversationGroup({ state: 'working', updatedAt: NOW - 40 * DAY }, NOW)).toBe('Active')
    expect(conversationGroup({ state: 'waiting', updatedAt: NOW - 40 * DAY }, NOW)).toBe('Active')
  })
})

describe('ConversationsPage', () => {
  it('lists Active first, waiting before working, then the dates, newest first, leaving empty groups out', () => {
    mount([
      chat({ id: 'a', title: 'Old', updatedAt: NOW - 40 * DAY }),
      chat({ id: 'b', title: 'Older today', updatedAt: NOW - 3 * HOUR }),
      chat({ id: 'c', title: 'Newer today', updatedAt: NOW - HOUR }),
      chat({ id: 'd', title: 'Busy', state: 'working', updatedAt: NOW - 60_000 }),
      chat({ id: 'e', title: 'Asking', state: 'waiting', updatedAt: NOW - 2 * DAY }),
    ])
    expect(groups()).toEqual([
      ['Active', ['Asking', 'Busy']],
      ['Today', ['Newer today', 'Older today']],
      ['Earlier', ['Old']],
    ])
  })

  it('says what each chat is doing, and counts them under the title', () => {
    mount([chat({ id: 'q', need: { why: 'Which provider?', since: NOW, threadId: 'q', by: 'agent' } }), chat({ id: 'w', state: 'working' }), chat({ id: 'i' })])
    const rows = groups()
    expect(rows).toHaveLength(2)
    const text = document.body.textContent ?? ''
    expect(text).toContain('3 epics')
    expect(text).toContain('1 needs you')
    expect(text).toContain('1 working')
    expect(screen.getByTitle('Needs you')).toBeTruthy()
    expect(screen.getByTitle('Read the audit handoff — Needs you · Which provider?')).toBeTruthy()
    expect(text).toContain('3h')
  })

  it('leaves the counts of nothing out', () => {
    mount([chat()])
    const text = document.body.textContent ?? ''
    expect(text).toContain('1 epic')
    expect(text).not.toContain('working')
    expect(text).not.toContain('waiting')
  })

  it('narrows every group to the filter and marks the match, keeping the counts of the whole', () => {
    mount([chat({ id: 'a', title: 'Plan the audit' }), chat({ id: 'b', title: 'Audit journal', updatedAt: NOW - 40 * DAY }), chat({ id: 'c', title: 'Other' })])
    fireEvent.change(screen.getByLabelText('Filter epics'), { target: { value: 'audit' } })
    expect(groups()).toEqual([
      ['Today', ['Plan the audit']],
      ['Earlier', ['Audit journal']],
    ])
    expect([...document.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['audit', 'Audit'])
    expect(document.body.textContent).toContain('3 epics')
  })

  it('says when nothing matches, and Escape clears the filter', () => {
    mount([chat()])
    const field = screen.getByLabelText('Filter epics') as HTMLInputElement
    fireEvent.change(field, { target: { value: 'zzz' } })
    expect(screen.getByText('No epic matches')).toBeTruthy()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(field.value).toBe('')
    expect(screen.getByTitle('Read the audit handoff')).toBeTruthy()
  })

  it('opens a chat from its row', () => {
    mount([chat({ id: 'th_1' })])
    fireEvent.click(screen.getByTitle('Read the audit handoff'))
    expect(opened).toEqual(['th_1'])
  })

  it('says nothing about the count until the list answers', () => {
    render(<ConversationsPage threads={[]} pending onOpen={() => {}} now={NOW} />)
    expect(screen.getByRole('status').textContent).toContain('Loading epics')
    expect(screen.queryByText('No epics yet')).toBeNull()
    expect(document.body.textContent).not.toContain('0 chats')
  })

  it('says a project with no chats has none', () => {
    mount([])
    expect(screen.getByText('No epics yet')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toEqual([])
  })
})

/** Complete and archive epics (an-epic-has-its-own-branch): the Open · Completed · Archived switch, Select, and the bar. */
describe('ConversationsPage — completing and archiving', () => {
  const calls: Record<'complete' | 'reopen' | 'archive' | 'unarchive', string[][]> = { complete: [], reopen: [], archive: [], unarchive: [] }
  const bulk = {
    complete: (ids: string[]) => calls.complete.push(ids),
    reopen: (ids: string[]) => calls.reopen.push(ids),
    archive: (ids: string[]) => calls.archive.push(ids),
    unarchive: (ids: string[]) => calls.unarchive.push(ids),
  }
  afterEach(() => {
    for (const k of Object.keys(calls) as (keyof typeof calls)[]) calls[k].length = 0
  })
  const titles = () => groups().flatMap(([, rows]) => rows as string[])
  const mixed = [
    chat({ id: 'o1', title: 'Billing' }),
    chat({ id: 'o2', title: 'Search', updatedAt: NOW - 2 * DAY }),
    chat({ id: 'b1', title: 'Busy one', state: 'working' }),
    chat({ id: 'c1', title: 'Old audit', closedAt: NOW - 3 * DAY }),
    chat({ id: 'c2', title: 'Older audit', closedAt: NOW - 40 * DAY }),
    { ...chat({ id: 'a1', title: 'Shelved idea', closedAt: NOW - 50 * DAY }), archivedAt: NOW - 2 * DAY },
  ]
  const mountBulk = (threads: typeof mixed) =>
    render(
      <ConversationsPage
        threads={threads}
        onOpen={() => {}}
        now={NOW}
        bulk={bulk}
        blockedFor={(t) => (t.state === 'working' ? 'Working — wait for it or stop it' : null)}
      />,
    )

  it('opens on the open epics, with a switch counting all three', () => {
    mountBulk(mixed)
    expect(titles().sort()).toEqual(['Billing', 'Busy one', 'Search'])
    expect(screen.getByRole('radio', { name: /Open\s*3/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Completed\s*2/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Archived\s*1/ })).toBeTruthy()
  })

  it('shows the completed ones on Completed, by when they were completed, each saying so', () => {
    mountBulk(mixed)
    fireEvent.click(screen.getByRole('radio', { name: /Completed/ }))
    expect(groups()).toEqual([
      ['This week', ['Old audit']],
      ['Earlier', ['Older audit']],
    ])
    expect(document.body.textContent).toContain('Completed 3d ago')
  })

  it('lists an archived epic on Archived only, by when it was archived', () => {
    mountBulk(mixed)
    fireEvent.click(screen.getByRole('radio', { name: /Archived/ }))
    expect(groups()).toEqual([['This week', ['Shelved idea']]])
    expect(document.body.textContent).toContain('Archived 2d ago')
  })

  it('has no switch while every epic is open', () => {
    mountBulk(mixed.filter((t) => t.closedAt === undefined))
    expect(screen.queryByRole('radio', { name: /Completed/ })).toBeNull()
  })

  it('ticks open epics and completes them from the bar; a busy one cannot be ticked', () => {
    mountBulk(mixed)
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    const busy = screen.getByRole('button', { name: 'Tick Busy one' }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    expect(busy.title).toBe('Busy one — Working — wait for it or stop it')
    fireEvent.click(screen.getByRole('button', { name: 'Tick Billing' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tick Search' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete 2' }))
    expect(calls.complete).toEqual([['o1', 'o2']])
  })

  it('selects all that can be ticked and archives them; nothing offers Delete', () => {
    mountBulk(mixed)
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select all 2' }))
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Archive 2' }))
    expect(calls.archive).toEqual([['o1', 'o2']])
  })

  it('reopens from the Completed side', () => {
    mountBulk(mixed)
    fireEvent.click(screen.getByRole('radio', { name: /Completed/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tick Old audit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reopen 1' }))
    expect(calls.reopen).toEqual([['c1']])
  })

  it('unarchives from the Archived side, and offers nothing else there', () => {
    mountBulk(mixed)
    fireEvent.click(screen.getByRole('radio', { name: /Archived/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tick Shelved idea' }))
    expect(screen.queryByRole('button', { name: /^Archive/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Unarchive 1' }))
    expect(calls.unarchive).toEqual([['a1']])
  })
})
