// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { PROJECT_ID, withShell } from '../../../.runcastle/preview/shell-fakes'
import { App } from '../src/App'
import { ToastProvider } from '../src/lib/toast'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { full, listItem, need } from './fixtures'

/**
 * Where a computer opens a project (a-home-screen-worth-opening decision 6):
 * the bare address lands on the home; an address naming a place opens it. Tier 2
 * at the app level, the same setup as phone-shell.test.tsx at a desktop width.
 */

const SLUG = 'export-pdf'
const FEATURE = { id: 'feat_pdf', slug: SLUG, title: 'Export notes as PDF' }

class TestEventSource extends EventTarget {
  static readonly CLOSED = 2
  readyState = 0
  onopen = null
  onmessage = null
  onerror = null
  close() {
    this.readyState = 2
  }
}

/** A computer's screen: no query matches, so the phone query does not either. */
function stubDesktop() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  }))
}

const chat = (id: string, title: string): ThreadEntry => ({
  id,
  title,
  role: 'project',
  state: 'idle',
  createdAt: 1,
  updatedAt: 1,
  runtime: 'claude-code',
  need: null,
})

function fakes(threads: ThreadEntry[]): TrpcFakes {
  const item = { ...listItem({ id: FEATURE.id, slug: SLUG, need: need('Which retry policy?') }), title: FEATURE.title }
  const feature = full({ id: FEATURE.id, slug: SLUG })
  return withShell({
    feature: {
      list: () => [item],
      get: () =>
        ({ ...feature, feature: { ...feature.feature, title: FEATURE.title }, docs: [] }) as never,
      driveInfo: () => null,
    },
    thread: { list: () => threads, events: () => ({ events: [] }) },
  } as TrpcFakes)
}

function AppAt({ path, stored }: { path: string; stored?: Record<string, string> }) {
  useState(() => {
    localStorage.clear()
    sessionStorage.clear()
    for (const [k, v] of Object.entries(stored ?? {})) localStorage.setItem(k, v)
    window.history.replaceState(null, '', path)
    return null
  })
  return <App />
}

function Root({ path, threads, stored }: { path: string; threads: ThreadEntry[]; stored?: Record<string, string> }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [client] = useState(() =>
    trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes(threads))) }),
  )
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <AppAt path={path} stored={stored} />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

const BARE = `/p/${PROJECT_ID}`
/** What the header names: the page in front. */
const crumbs = () => screen.queryByRole('navigation', { name: 'Breadcrumb' })?.textContent ?? ''
const heading = () => screen.queryByRole('heading', { name: 'What are we building?' })

beforeEach(() => {
  stubDesktop()
  vi.stubGlobal('EventSource', TestEventSource)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a computer opening a project', () => {
  it('lands the bare address on the home, with quick access, even with a feature stored as selected', async () => {
    const stored = { [`runcastle.selected.v1:${PROJECT_ID}`]: FEATURE.id }
    render(<Root path={BARE} threads={[chat('th_1', 'Plan the export')]} stored={stored} />)
    expect(await screen.findByRole('heading', { name: 'What are we building?' })).toBeTruthy()
    const nav = await screen.findByRole('navigation', { name: 'Quick access' })
    expect(nav.textContent).toContain('Export notes as PDF')
    expect(window.location.pathname).not.toContain(`/f/${SLUG}`)
  })

  it('keeps an address naming a feature on that feature', async () => {
    render(<Root path={`${BARE}/f/${SLUG}/chat`} threads={[chat('th_1', 'Plan the export')]} />)
    await waitFor(() => expect(window.location.pathname).toBe(`${BARE}/f/${SLUG}/chat`))
    await new Promise((r) => setTimeout(r, 100))
    expect(window.location.pathname).toBe(`${BARE}/f/${SLUG}/chat`)
    expect(heading()).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Quick access' })).toBeNull()
  })

  it('opens the home again on its own address: the chat page with no chat named', async () => {
    render(<Root path={`${BARE}/chat`} threads={[chat('th_1', 'Plan the export')]} />)
    expect(await screen.findByRole('heading', { name: 'What are we building?' })).toBeTruthy()
    expect(await screen.findByRole('navigation', { name: 'Quick access' })).toBeTruthy()
    expect(window.location.pathname).toBe(`${BARE}/chat`)
  })

  it('keeps an address naming a chat on that chat, not a fresh home', async () => {
    render(<Root path={`${BARE}/chat?thread=th_1`} threads={[chat('th_1', 'Plan the export')]} />)
    await new Promise((r) => setTimeout(r, 150))
    expect(window.location.pathname).toBe(`${BARE}/chat`)
    expect(screen.queryByRole('navigation', { name: 'Quick access' })).toBeNull()
  })

  it("opens an old empty New chat as a plain empty chat, without the home's heading", async () => {
    render(<Root path={`${BARE}/chat?thread=th_1`} threads={[chat('th_1', 'New chat')]} />)
    expect(await screen.findByText('New chat', { selector: 'div.font-medium' }, { timeout: 3000 })).toBeTruthy()
    expect(heading()).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Quick access' })).toBeNull()
  })

  it('opens the chat a link names, never the orchestrator waiting on you (a-chat-link-always-opens-that-chat)', async () => {
    // The landing alone would open the orchestrator.
    const epic = { ...chat('th_epic', 'Notes Sync'), updatedAt: 1 }
    const waiting: ThreadEntry = { ...chat('th_waiting', 'Orchestrator'), orchestrator: true, updatedAt: 5, need: need('Pick a branch', { threadId: 'th_waiting' }) }
    // Loaded many times, never once: a race shows up only some of the time.
    for (let load = 0; load < 5; load++) {
      const { unmount } = render(<Root path={`${BARE}/chat?thread=th_epic`} threads={[waiting, epic]} />)
      await new Promise((r) => setTimeout(r, 150))
      expect(window.location.search).toBe('?thread=th_epic')
      expect(crumbs()).not.toContain('Orchestrator')
      unmount()
    }
  })

  it('opens the orchestrator from the command palette, from an epic’s page too', async () => {
    const epic = { ...chat('th_epic', 'Notes Sync'), updatedAt: 5 }
    const orchestrator: ThreadEntry = { ...chat('th_orch', 'Orchestrator'), orchestrator: true }
    render(<Root path={`${BARE}/chat?thread=th_epic`} threads={[orchestrator, epic]} />)
    await waitFor(() => expect(crumbs()).toContain('Notes Sync'), { timeout: 3000 })
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    fireEvent.click(await screen.findByRole('option', { name: 'Orchestrator' }, { timeout: 3000 }))
    await waitFor(() => expect(crumbs()).toContain('Orchestrator'), { timeout: 3000 })
    expect(crumbs()).not.toContain('Notes Sync')
  })

  it('keeps Start the project for a project with no chats', async () => {
    render(<Root path={BARE} threads={[]} />)
    expect(await screen.findByText('Start the project')).toBeTruthy()
    expect(heading()).toBeNull()
  })
})
