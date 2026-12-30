// @vitest-environment happy-dom
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import { SidebarOrchestrator } from '../src/components/SidebarOrchestrator'
import { readDraft, writeDraft } from '../src/lib/drafts'
import { attachmentsAt, pendingAttachment, updateAttachments } from '../src/lib/pending-attachments'
import { newChatDraftKey, seedNewChat, useUnsentFromEndedChats } from '../src/lib/new-door'
import { need } from './fixtures'
import { OrchestratorOpening } from '../src/components/project/ProjectChat'
import { hasOverview, overviewHint } from '../src/components/project/OrchestratorOverview'
import type { HomeGroup } from '../src/lib/home-groups'

/**
 * The orchestrator's box at the top of the sidebar (one-lasting-orchestrator-chat
 * decision 1): a door to the project's one chat, never a field. A click, a typed
 * key or a paste opens it carrying the key or the paste. Tier 2: focus, keys and paste.
 */

const seedPicture = (at: string) =>
  updateAttachments(at, (held) => [...held, pendingAttachment(new Blob(['png']), 'shot.png')])

const FACE = /^Orchestrator:/
const box = () => screen.getByRole('button', { name: FACE })
const chat = (over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id: 'o1',
  title: 'Orchestrator',
  role: 'project',
  state: 'idle',
  createdAt: 1,
  updatedAt: 1,
  runtime: 'claude-code',
  need: null,
  orchestrator: true,
  ...over,
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('the orchestrator’s box', () => {
  it('asks "What are we building?" and opens the chat on a click, carrying nothing', () => {
    const onOpen = vi.fn()
    render(<SidebarOrchestrator active={false} onOpen={onOpen} />)
    expect(box().textContent).toBe('OrchestratorWhat are we building?')
    fireEvent.click(box())
    expect(onOpen).toHaveBeenCalledWith('', [])
  })

  it('opens it on the first typed key, carrying it; a space, an arrow or a chord does not', () => {
    const onOpen = vi.fn()
    render(<SidebarOrchestrator active={false} onOpen={onOpen} />)
    for (const key of [' ', 'ArrowDown', 'Tab']) fireEvent.keyDown(box(), { key })
    fireEvent.keyDown(box(), { key: 'k', metaKey: true })
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.keyDown(box(), { key: 'M' })
    expect(onOpen).toHaveBeenCalledWith('M', [])
  })

  it('opens it on a paste, carrying its words and only its pictures', () => {
    const onOpen = vi.fn()
    render(<SidebarOrchestrator active={false} onOpen={onOpen} />)
    const shot = new File(['png'], 'shot.png', { type: 'image/png' })
    const doc = new File(['%PDF'], 'spec.pdf', { type: 'application/pdf' })
    fireEvent.paste(box(), {
      clipboardData: { getData: (kind: string) => (kind === 'text' ? 'A long spec\nwith lines' : ''), files: [shot, doc] },
    })
    expect(onOpen).toHaveBeenCalledWith('A long spec\nwith lines', [shot])
  })

  it('says one thing at a time: what it waits for, then working, then words not sent', () => {
    const line = (props: Partial<Parameters<typeof SidebarOrchestrator>[0]>) => {
      cleanup()
      render(<SidebarOrchestrator active={false} onOpen={() => {}} {...props} />)
      return box().getAttribute('aria-label')
    }
    const draft = 'Export as CSV\nwith dates'
    const asks = need('Which branch?', { threadId: 'o1' })
    expect(line({ draft, chat: chat({ state: 'waiting', need: asks }) })).toBe('Orchestrator: Waiting for you · Which branch?')
    expect(line({ draft, chat: chat({ state: 'working' }) })).toBe('Orchestrator: Working')
    expect(line({ draft, chat: chat() })).toBe('Orchestrator: Not sent · Export as CSV')
    expect(line({ draft, active: true, chat: chat() })).toBe('Orchestrator: What are we building?')
  })

  it('keeps its place while it is in front', () => {
    render(<SidebarOrchestrator active chat={chat()} onOpen={() => {}} />)
    expect(box().getAttribute('aria-current')).toBe('page')
  })
})

describe('the doors into its message box (seedNewChat)', () => {
  const key = newChatDraftKey('p1')
  beforeEach(() => updateAttachments(key, () => []))

  it('puts what the box caught in the orchestrator’s composer, typed keys running on from words already there', () => {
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

describe('words left unsent in a chat that ended at the upgrade (decision 7)', () => {
  const key = newChatDraftKey('p1')
  beforeEach(() => {
    updateAttachments(key, () => [])
    writeDraft(key, '', true)
  })

  it('move to the orchestrator’s composer, words and pictures, once', async () => {
    writeDraft(key, 'Already here', true)
    writeDraft('old', 'Half a thought', true)
    writeDraft('epic', 'For the epic', true)
    seedPicture('old')
    const chats = [chat({ id: 'old', orchestrator: undefined, ended: true, closedAt: 2 }), chat({ id: 'epic', orchestrator: undefined }), chat()]
    const { rerender } = renderHook(({ list }) => useUnsentFromEndedChats('p1', list), { initialProps: { list: chats } })
    expect(readDraft(key)).toBe('Already here\n\nHalf a thought')
    expect(readDraft('old')).toBe('')
    expect(readDraft('epic')).toBe('For the epic')
    await waitFor(() => expect(attachmentsAt(key).map((a) => a.name)).toEqual(['shot.png']))
    expect(attachmentsAt('old')).toEqual([])
    rerender({ list: [...chats] })
    expect(readDraft(key)).toBe('Already here\n\nHalf a thought')
  })
})

describe('the New screen', () => {
  it('asks the one question, alone: no tile above it and no line under it', () => {
    const { container } = render(<OrchestratorOpening />)
    expect(screen.getByRole('heading', { name: 'What are we building?' })).toBeTruthy()
    expect(container.textContent).toBe('What are we building?')
    expect(container.querySelector('svg')).toBeNull()
  })
})

describe('the Overview once the conversation has begun (decision 6)', () => {
  const notes: HomeGroup = { key: 'notes', label: 'Open notes', items: [], total: 2 }

  it('holds the notes on a phone, which has no Notes tab, and leaves them to that tab on a computer', () => {
    expect(hasOverview([], [notes], true)).toBe(true)
    expect(hasOverview([], [notes], false)).toBe(false)
    expect(overviewHint([], [notes])).toBe('2 notes')
  })

  it('never says nothing waits while this chat itself asks', () => {
    expect(overviewHint([], [])).toBe('Nothing else waits on you')
  })
})
