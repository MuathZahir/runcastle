// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import { ASK_REST_MS, ASK_TYPE_MS, SidebarAskNew, askExamples } from '../src/components/SidebarAskNew'
import { epicsFrom } from '../src/lib/feature-ui/epics'
import { readDraft, writeDraft } from '../src/lib/drafts'
import { attachmentsAt, updateAttachments } from '../src/lib/pending-attachments'
import { newChatDraftKey, seedNewChat } from '../src/lib/new-door'
import { listItem } from './fixtures'
import { OrchestratorOpening } from '../src/components/project/ProjectChat'

/**
 * "New" as the Ask box (new-work-finds-its-own-home decision 9): a door to the
 * New screen, never a field. A click, a typed key or a paste opens New
 * carrying the key or the paste; hovered, it types example requests and shows
 * where each would go. Tier 2: focus, keys, paste and timers.
 */

const chat = (id: string, title: string): ThreadEntry => ({
  id,
  title,
  role: 'project',
  state: 'idle',
  createdAt: 1,
  updatedAt: 1,
  runtime: 'claude-code',
  need: null,
  color: 'violet',
})
const { epics } = epicsFrom([chat('c1', 'Sidebar Cut')], [{ ...listItem({ id: 'f1' }), chatId: 'c1' }], () => true)

const box = () => screen.getByRole('button', { name: /^New:/ })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  localStorage.clear()
})

describe('a New chat still routing takes the box (new-work-finds-its-own-home decision 15)', () => {
  const routing = (id: string, title: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
    ...chat(id, title),
    state: 'waiting',
    need: { why: 'Where the work goes', since: 1, threadId: id, by: 'agent' },
    ...over,
  })

  it('shows the newest one\'s words; a click opens it, a typed key or a paste still opens a fresh New', () => {
    const onOpen = vi.fn()
    const onOpenRouting = vi.fn()
    render(
      <SidebarAskNew
        epics={epics}
        open={false}
        routing={[routing('r2', 'Search should match slugs too'), routing('r1', 'Older one')]}
        onOpen={onOpen}
        onOpenRouting={onOpenRouting}
      />,
    )
    expect(box().textContent).toContain('Search should match slugs too')
    expect(box().textContent).toContain('Waiting for you · where it goes')
    expect(box().textContent).toContain('+1 more')
    expect(box().textContent).not.toContain('What are we building?')
    fireEvent.click(box())
    expect(onOpenRouting).toHaveBeenCalledWith('r2')
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.keyDown(box(), { key: 'M' })
    expect(onOpen).toHaveBeenCalledWith('M', [])
  })

  it('says the agent is still finding the home while it works', () => {
    render(<SidebarAskNew epics={epics} open={false} routing={[routing('r', 'CSV export', { state: 'working', need: null })]} onOpen={vi.fn()} onOpenRouting={vi.fn()} />)
    expect(box().textContent).toContain('Finding where it goes')
  })

  it('gives the face back to words left unsent on the New screen', () => {
    const onOpen = vi.fn()
    const onOpenRouting = vi.fn()
    render(<SidebarAskNew epics={epics} open={false} draft="half a thought" routing={[routing('r', 'CSV export')]} onOpen={onOpen} onOpenRouting={onOpenRouting} />)
    expect(box().textContent).toContain('half a thought')
    expect(box().textContent).not.toContain('CSV export')
    fireEvent.click(box())
    expect(onOpen).toHaveBeenCalledWith('', [])
    expect(onOpenRouting).not.toHaveBeenCalled()
  })
})

describe('the Ask box', () => {
  it('asks "What are we building?" and opens New on a click, carrying nothing', () => {
    const onOpen = vi.fn()
    render(<SidebarAskNew epics={epics} open={false} onOpen={onOpen} />)
    expect(box().textContent).toContain('What are we building?')
    expect(box().textContent).toContain('It finds its own home')
    fireEvent.click(box())
    expect(onOpen).toHaveBeenCalledWith('', [])
  })

  it('opens New on the first typed key, carrying it; a space, an arrow or a chord does not', () => {
    const onOpen = vi.fn()
    render(<SidebarAskNew epics={epics} open={false} onOpen={onOpen} />)
    for (const key of [' ', 'ArrowDown', 'Tab']) fireEvent.keyDown(box(), { key })
    fireEvent.keyDown(box(), { key: 'k', metaKey: true })
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.keyDown(box(), { key: 'M' })
    expect(onOpen).toHaveBeenCalledWith('M', [])
  })

  it('opens New on a paste, carrying its words and only its pictures', () => {
    const onOpen = vi.fn()
    render(<SidebarAskNew epics={epics} open={false} onOpen={onOpen} />)
    const shot = new File(['png'], 'shot.png', { type: 'image/png' })
    const doc = new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' })
    fireEvent.paste(box(), {
      clipboardData: { getData: (kind: string) => (kind === 'text' ? 'A long spec\nwith lines' : ''), files: [shot, doc] },
    })
    expect(onOpen).toHaveBeenCalledWith('A long spec\nwith lines', [shot])
  })

  it('types an example request while hovered, then shows where it would go, and moves on to the next', () => {
    vi.useFakeTimers()
    render(<SidebarAskNew epics={epics} open={false} onOpen={() => {}} />)
    const [first, second] = askExamples(epics)
    // Each letter is its own timer, set once the last one has drawn.
    const keys = (n: number) => {
      for (let i = 0; i < n; i++) act(() => vi.advanceTimersByTime(ASK_TYPE_MS))
    }
    fireEvent.mouseEnter(box())
    keys(4)
    expect(box().textContent).toContain(first!.words.slice(0, 4))
    expect(box().textContent).not.toContain('Quick feature')
    keys(first!.words.length - 4)
    expect(box().textContent).toContain(first!.words)
    expect(box().textContent).toContain('Quick feature')
    act(() => vi.advanceTimersByTime(ASK_REST_MS))
    keys(second!.words.length)
    expect(box().textContent).toContain(second!.words)
    expect(box().textContent).toContain('Sidebar Cut')
    fireEvent.mouseLeave(box())
    expect(box().textContent).toContain('What are we building?')
  })

  it('offers an epic you have, a quick feature and a new epic as its examples', () => {
    expect(askExamples(epics).map((e) => e.to.kind)).toEqual(['quick', 'epic', 'new'])
    expect(askExamples([]).map((e) => e.to.kind)).toEqual(['quick', 'new'])
  })

  it('holds the words left unsent on New, and steps out of the list while New is open', () => {
    const { rerender } = render(<SidebarAskNew epics={epics} open={false} draft={'Export as CSV\nwith dates'} onOpen={() => {}} />)
    expect(box().textContent).toContain('Export as CSV')
    expect(box().textContent).not.toContain('with dates')
    expect(box().textContent).toContain('Not sent yet')
    rerender(<SidebarAskNew epics={epics} open draft="Export as CSV" onOpen={() => {}} />)
    expect(screen.queryByRole('button', { name: /^New:/ })).toBeNull()
  })
})

describe('the door into New (seedNewChat)', () => {
  const key = newChatDraftKey('p1')
  beforeEach(() => updateAttachments(key, () => []))

  it('puts what the box caught in the New screen’s composer, typed keys running on from words already there', () => {
    seedNewChat('p1', 'M')
    expect(readDraft(key)).toBe('M')
    seedNewChat('p1', 'a')
    expect(readDraft(key)).toBe('Ma')
  })

  it('puts a link’s words after any unsent ones as their own paragraph, never over them', () => {
    writeDraft(key, 'My own words  ', true)
    seedNewChat('p1', 'Export as CSV', [], true)
    expect(readDraft(key)).toBe('My own words\n\nExport as CSV')
  })

  it('attaches the pictures pasted into the box', () => {
    seedNewChat('p1', '', [new File(['png'], 'shot.png', { type: 'image/png' })])
    expect(attachmentsAt(key).map((a) => a.name)).toEqual(['shot.png'])
  })
})

describe('the New screen', () => {
  it('asks the same question, and says the work can become a quick feature, an epic, or go to one you have', () => {
    render(<OrchestratorOpening />)
    expect(screen.getByRole('heading', { name: 'What are we building?' })).toBeTruthy()
    const line = screen.getByText(/A small fix becomes a quick feature/).textContent ?? ''
    expect(line).toContain('something bigger becomes an epic')
    expect(line).toContain('work that fits an epic you have goes there')
    expect(line).not.toContain('New epic')
  })
})
