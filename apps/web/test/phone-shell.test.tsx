// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { App } from '../src/App'
import { phoneDesignSrc } from '../src/components/phone/PhoneDesignView'
import type { RouterOutputs } from '../src/lib/api'
import { ToastProvider } from '../src/lib/toast'
import { PHONE_QUERY } from '../src/lib/use-phone'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { full, listItem, need as needOf } from './fixtures'
import type { DesignEntry, ThreadEntry, ThreadEvent } from '@runcastle/core'
import type { FeatureFull } from '../src/lib/api'

/**
 * The phone view (runcastle-on-your-phone ticket 1): at a phone's width the app
 * opens on the list, a feature's chat takes the whole screen, Back returns, and
 * the list warns while the computer cannot be reached. Tier 2 at the app level:
 * the real shell over faked tRPC answers at the `fetch` edge, the address and
 * the live stream being what is driven.
 */

const SLUG = 'export-pdf'
const FEATURE = { id: 'feat_pdf', slug: SLUG, title: 'Export notes as PDF' }

/** A phone screen: only the phone query matches, so the theme and motion queries read as usual. */
function stubPhone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === PHONE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  }))
}

/** The live stream, held so a test can drop it and bring it back. */
class TestEventSource extends EventTarget {
  static readonly CLOSED = 2
  static last: TestEventSource | null = null
  readyState = 0
  readonly url: string
  onopen = null
  onmessage = null
  onerror = null
  constructor(url: string | URL) {
    super()
    this.url = String(url)
    TestEventSource.last = this
  }
  close() {
    this.readyState = 2
  }
}

/** `over` lays over what `feature.get` answers: its need, its sessions. */
function fakes(threads: ThreadEntry[], extra: TrpcFakes = {}, over: Partial<FeatureFull> = {}): TrpcFakes {
  const item = listItem({ id: FEATURE.id, slug: SLUG, need: needOf('Which retry policy?') })
  const feature = { ...full({ id: FEATURE.id, slug: SLUG }), ...over }
  return withShell({
    ...extra,
    feature: {
      list: () => [{ ...item, title: FEATURE.title }],
      get: () =>
        ({
          ...feature,
          feature: { ...feature.feature, title: FEATURE.title },
          docs: [{ relPath: 'decisions.md', title: 'Decisions', updatedAt: 1 }],
        }) as never,
      driveInfo: () => null,
    },
    thread: { ...(extra.thread as object), list: () => threads },
  } as TrpcFakes)
}

/**
 * The app standing at an address, as `.runcastle/preview/app-at.tsx` does for a
 * preview. That file belongs to no workspace, so under an isolated install it
 * cannot resolve react from a test.
 */
function AppAt({ path }: { path: string }) {
  useState(() => {
    localStorage.clear()
    sessionStorage.clear()
    window.history.replaceState(null, '', path)
    return null
  })
  return <App />
}

function Root({ path, threads = [], extra, over }: { path: string; threads?: ThreadEntry[]; extra?: TrpcFakes; over?: Partial<FeatureFull> }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [client] = useState(() =>
    trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes(threads, extra, over))) }),
  )
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <AppAt path={path} />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

const LIST = `/p/${PROJECT_ID}`
const CHAT = `/p/${PROJECT_ID}/f/${SLUG}/chat`

/** The list has arrived: its epic list and the feature's row. */
async function onList() {
  await screen.findByRole('button', { name: /Export notes as PDF/ })
  expect(screen.getByRole('region', { name: 'Epics' })).toBeTruthy()
}

/** happy-dom keeps no back stack, so the browser's Back is the address it lands on and a popstate. */
function browserBack(to: string) {
  act(() => {
    window.history.replaceState(null, '', to)
    window.dispatchEvent(new Event('popstate'))
  })
}

/**
 * The browser's own back stack, for a test that walks it: happy-dom keeps one,
 * and its Back lands asynchronously with the entry's state, as a phone's does.
 */
function realHistory() {
  vi.mocked(window.history.pushState).mockRestore()
  vi.mocked(window.history.back).mockRestore()
}

/** Lets the shell land and its effects settle. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 50)))

/** The system's Back — Android's button — and where it lands. */
async function systemBack(lands: string) {
  await act(async () => {
    window.history.back()
    await new Promise((settled) => setTimeout(settled, 20))
  })
  await waitFor(() => expect(window.location.pathname).toBe(lands))
}

beforeEach(() => {
  stubPhone()
  vi.stubGlobal('EventSource', TestEventSource)
  // The back stack happy-dom lacks: what the on-screen Back steps through.
  const behind: string[] = []
  const push = window.history.pushState.bind(window.history)
  vi.spyOn(window.history, 'pushState').mockImplementation((state, title, url) => {
    behind.push(window.location.pathname)
    push(state, title, url)
  })
  vi.spyOn(window.history, 'back').mockImplementation(() => browserBack(behind.pop() ?? '/'))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('runcastle on a phone', () => {
  it('opens on the list — no foot, no hover menus — and nothing opens by itself', async () => {
    render(<Root path={LIST} />)
    await onList()
    expect(screen.queryByRole('button', { name: 'Hide sidebar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Feature actions|Project actions/ })).toBeNull()
    expect(screen.queryByRole('main')).toBeNull()
    expect(window.location.pathname).toBe(LIST)
  })

  describe('search (search-finds-epics-and-works-on-the-phone)', () => {
    const epic = (id: string, title: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
      id,
      title,
      role: 'project',
      state: 'idle',
      createdAt: 1,
      updatedAt: 1,
      runtime: 'claude-code',
      need: null,
      epicNamed: true,
      ...over,
    })
    const EPICS = [epic('th_open', 'Plan the export'), epic('th_done', 'Audit the journal', { closedAt: 2 })]

    async function openSearch() {
      render(<Root path={LIST} threads={EPICS} />)
      await onList()
      await settle()
      fireEvent.click(screen.getByRole('button', { name: 'Search' }))
      const search = await screen.findByRole('dialog', { name: 'Search' })
      await settle()
      return search
    }

    it('opens over the whole screen with the field focused, and the system’s Back closes it', async () => {
      realHistory()
      const search = await openSearch()
      expect(document.activeElement).toBe(within(search).getByRole('textbox'))
      await systemBack(LIST)
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull())
      await onList()
    })

    it('opens a completed epic’s chat, and one Back returns to the list with search shut', async () => {
      realHistory()
      const search = await openSearch()
      fireEvent.change(within(search).getByRole('textbox'), { target: { value: 'audit' } })
      fireEvent.click(within(search).getByRole('option', { name: /Audit the journal/ }))
      await waitFor(() => expect(window.location.search).toBe('?thread=th_done'))
      expect(window.location.pathname).toBe(`/p/${PROJECT_ID}/chat`)
      expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
      await settle()
      await systemBack(LIST)
      await settle()
      await onList()
      expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
    })

    it('opens a feature’s chat, and one Back returns to the list', async () => {
      realHistory()
      const search = await openSearch()
      fireEvent.click(within(search).getByRole('option', { name: /Export notes as PDF/ }))
      await waitFor(() => expect(window.location.pathname).toBe(CHAT))
      await settle()
      await systemBack(LIST)
      await settle()
      await onList()
    })

    it('leaves out the keyboard hints and what only the computer has', async () => {
      const search = await openSearch()
      expect(within(search).queryByText('Esc')).toBeNull()
      expect(within(search).queryByRole('option', { name: 'Settings' })).toBeNull()
      expect(within(search).queryByRole('option', { name: 'Use runcastle on your phone' })).toBeNull()
      expect(within(search).getByRole('option', { name: 'New note' })).toBeTruthy()
    })
  })

  it('opens a tapped feature on its chat, full screen, and Back returns to the list', async () => {
    render(<Root path={LIST} />)
    await onList()
    fireEvent.click(screen.getByRole('button', { name: /Export notes as PDF/ }))
    await screen.findByRole('button', { name: 'Back to the list' })
    expect(window.location.pathname).toBe(CHAT)
    expect(screen.queryByRole('navigation', { name: 'Project' })).toBeNull()

    browserBack(LIST)
    await onList()
    expect(screen.queryByRole('button', { name: 'Back to the list' })).toBeNull()
  })

  it('offers Merge in the chat’s “…” sheet, opening the same Merge & ship confirmation (merge-from-the-phone decision 1)', async () => {
    render(<Root path={CHAT} />)
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    const sheet = screen.getByRole('dialog', { name: 'More' })
    // First in the sheet, above the views.
    expect(within(sheet).getAllByRole('button')[0]?.textContent).toMatch(/^Merge/)
    fireEvent.click(within(sheet).getByRole('button', { name: /^Merge/ }))
    expect(await screen.findByRole('dialog', { name: /Merge/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Merge & ship/ })).toBeTruthy()
  })

  it('lands a reload at the chat on the chat', async () => {
    render(<Root path={CHAT} />)
    await screen.findByRole('button', { name: 'Back to the list' })
    expect(window.location.pathname).toBe(CHAT)
  })

  it('takes the same step on its Back as the system’s, so the two never loop through the chat', async () => {
    render(<Root path={LIST} />)
    await onList()
    fireEvent.click(screen.getByRole('button', { name: /Export notes as PDF/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Back to the list' }))
    await waitFor(() => expect(window.location.pathname).toBe(LIST))
    await onList()
    expect(window.history.back).toHaveBeenCalledTimes(1)
    expect(window.history.pushState).toHaveBeenCalledTimes(1)
  })

  it('still reaches the list from a chat opened straight by its link', async () => {
    render(<Root path={CHAT} />)
    await screen.findByRole('button', { name: 'Back to the list' })
    await act(() => new Promise((settled) => setTimeout(settled, 50))) // the shell lands on the address
    fireEvent.click(await screen.findByRole('button', { name: 'Back to the list' }))
    await waitFor(() => expect(window.location.pathname).toBe(LIST))
    expect(window.history.back).not.toHaveBeenCalled()
  })

  it('jots a note with buttons: Enter is a new line, and no key hints show', async () => {
    render(<Root path={LIST} />)
    await onList()
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    fireEvent.click(await screen.findByRole('button', { name: /Jot a note/ }))
    const field = await screen.findByRole('textbox', { name: 'what did you just notice?' })
    fireEvent.change(field, { target: { value: 'The chevron is small' } })
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true)
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save.hasAttribute('disabled')).toBe(false)
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(screen.queryByText('new line')).toBeNull()
  })

  it('shows the chat for an address naming Details', async () => {
    render(<Root path={`/p/${PROJECT_ID}/f/${SLUG}/details`} />)
    await screen.findByRole('button', { name: 'Back to the list' })
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull()
  })

  it('lands the home’s address on the list, not an epic chat (a-home-screen-worth-opening decision 6)', async () => {
    const epic: ThreadEntry = {
      id: 'th_epic',
      title: 'Plan the export',
      role: 'project',
      state: 'working',
      createdAt: 1,
      updatedAt: 1,
      runtime: 'claude-code',
      need: null,
    }
    render(<Root path={`/p/${PROJECT_ID}/chat`} threads={[epic]} />)
    await onList()
    await settle()
    expect(screen.queryByRole('button', { name: 'Back to the list' })).toBeNull()
    expect(window.location.pathname).toBe(LIST)
    expect(window.location.search).toBe('')
  })

  it('switches epics from its title, which also offers the orchestrator', async () => {
    const thread = (id: string, title: string, createdAt: number): ThreadEntry => ({
      id,
      title,
      role: 'project',
      state: 'idle',
      createdAt,
      updatedAt: createdAt,
      runtime: 'claude-code',
      need: null,
    })
    render(<Root path={`/p/${PROJECT_ID}/chat?thread=th_new`} threads={[thread('th_new', 'Plan the export', 2), thread('th_old', 'Audit the journal', 1)]} />)
    // By the epic's own title: the bar is swapped for the epic's once the chat in front is known,
    // and a sheet opened on the bar before it would close with it.
    fireEvent.click(await screen.findByRole('button', { name: 'Plan the export — switch chat' }))
    const sheet = screen.getByRole('dialog', { name: 'Chats' })
    // First, above every thread, so it needs no scroll (phone-fixes decision 1).
    expect(within(sheet).getAllByRole('button')[0]?.textContent).toBe('Orchestrator')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Audit the journal' }))
    expect(screen.queryByRole('dialog', { name: 'Chats' })).toBeNull()
    await waitFor(() => expect(window.location.search).toBe('?thread=th_old'))
  })

  // The address naming no thread is the project's, which lands on the list (above).
  it('opens the orchestrator for a chats address naming a thread that no longer exists', async () => {
    const old: ThreadEntry = {
      id: 'th_old',
      title: 'Audit the journal',
      role: 'project',
      state: 'idle',
      createdAt: 1,
      updatedAt: 1,
      runtime: 'claude-code',
      need: null,
    }
    render(<Root path={`/p/${PROJECT_ID}/chat?thread=sess_gone`} threads={[old]} />)
    expect(await screen.findByRole('heading', { name: 'What are we building?' })).toBeTruthy()
    expect(screen.queryByText('Loading feature…')).toBeNull()
  })

  it('opens note capture from the list’s +, which no longer offers New epic', async () => {
    render(<Root path={LIST} />)
    await onList()
    fireEvent.click(screen.getByRole('button', { name: 'New' }))
    const sheet = screen.getByRole('dialog', { name: 'New' })
    expect(within(sheet).queryByRole('button', { name: /New epic/ })).toBeNull()
    fireEvent.click(within(sheet).getByRole('button', { name: /Jot a note/ }))
    await screen.findByRole('textbox', { name: /what did you just notice/i })
  })

  it('opens the orchestrator from its box in the list, saving nothing until its first message', async () => {
    const created: unknown[] = []
    render(<Root path={LIST} extra={{ thread: { new: (input: unknown) => (created.push(input), { threadId: 'th_born' }) } } as TrpcFakes} />)
    await onList()
    fireEvent.click(screen.getByRole('button', { name: 'Orchestrator: What are we building?' }))
    await waitFor(() => expect(window.location.pathname).toBe(`/p/${PROJECT_ID}/chat`))
    expect(await screen.findByRole('button', { name: 'Back to the list' })).toBeTruthy()
    expect(await screen.findByText('What are we building?')).toBeTruthy()
    await act(() => new Promise((settled) => setTimeout(settled, 50)))
    expect(created).toEqual([])
  })

  it('runs the project rail across the top of the list: a tap switches, as Alt+digit does', async () => {
    const other = { ...project, id: 'proj_other', name: 'clawflow', position: 1 }
    render(<Root path={LIST} extra={{ project: { list: () => [project, other] } } as TrpcFakes} />)
    await onList()
    const row = screen.getByRole('navigation', { name: 'Switch project' })
    expect(within(row).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'All projects',
      project.name,
      'clawflow',
      'Open a project',
    ])
    expect(within(row).getByRole('button', { name: project.name }).getAttribute('aria-current')).toBe('true')
    // The head names the project; the old dropdown switcher is gone.
    expect(screen.queryByRole('button', { name: /switch project/ })).toBeNull()

    fireEvent.click(within(row).getByRole('button', { name: 'clawflow' }))
    await waitFor(() => expect(window.location.pathname).toBe('/p/proj_other'))

    fireEvent.keyDown(window, { code: 'Digit1', key: '1', altKey: true })
    await waitFor(() => expect(window.location.pathname).toBe(LIST))
  })

  it('saves a dragged order, and puts it back with a toast when the server refuses it', async () => {
    const other = { ...project, id: 'proj_other', name: 'clawflow', position: 1 }
    const saved: unknown[] = []
    const drag = () => {
      const row = screen.getByRole('navigation', { name: 'Switch project' })
      // happy-dom lays nothing out, so any drag lands on the first slot.
      fireEvent.pointerDown(within(row).getByRole('button', { name: 'clawflow' }), { button: 0, pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 20 })
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 10, clientY: 20 })
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 10, clientY: 20 })
    }
    const order = () =>
      within(screen.getByRole('navigation', { name: 'Switch project' }))
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'))
        .slice(1, 3)

    render(
      <Root
        path={LIST}
        extra={{ project: { list: () => [project, other], reorder: (input: unknown) => (saved.push(input), [other, project]) } } as TrpcFakes}
      />,
    )
    await onList()
    drag()
    expect(order()).toEqual(['clawflow', project.name])
    await waitFor(() => expect(saved).toEqual([{ projectIds: ['proj_other', PROJECT_ID] }]))

    cleanup()
    render(<Root path={LIST} extra={{ project: { list: () => [project, other] } } as TrpcFakes} />)
    await onList()
    drag()
    expect(order()).toEqual(['clawflow', project.name])
    await screen.findByText(/A preview shows states/)
    await waitFor(() => expect(order()).toEqual([project.name, 'clawflow']))
  })

  it('warns on the list while the live stream is down, and clears on reconnect', async () => {
    render(<Root path={LIST} />)
    await onList()
    expect(screen.queryByText(/Can’t reach your computer/)).toBeNull()
    const stream = TestEventSource.last as TestEventSource
    act(() => {
      stream.readyState = 2
      stream.dispatchEvent(new Event('error'))
    })
    expect(screen.getByText(/Can’t reach your computer/)).toBeTruthy()
    act(() => {
      stream.dispatchEvent(new Event('ready'))
    })
    expect(screen.queryByText(/Can’t reach your computer/)).toBeNull()
  })
})

describe('a design on a phone', () => {
  // The frame points at a design server that is not there; nothing should try to load it.
  ;(window as unknown as { happyDOM: { settings: { disableIframePageLoading: boolean } } }).happyDOM.settings.disableIframePageLoading = true

  const DESIGN = `/p/${PROJECT_ID}/f/${SLUG}/design`
  type DesignStatus = RouterOutputs['design']['status']

  /** The design server in `status`, what the view asks of the server, and whether the pass-through answers its ping. */
  function designFakes(status: DesignStatus, passAnswers = true) {
    const calls = { heartbeat: [] as unknown[], start: [] as unknown[], ping: [] as string[] }
    const { protocol, hostname: host } = window.location
    vi.stubGlobal('fetch', async (url: RequestInfo | URL) => {
      calls.ping.push(String(url))
      if (!passAnswers) throw new TypeError('Failed to fetch')
      return new Response(null, { status: 204 })
    })
    const extra: TrpcFakes = {
      design: {
        status: () => status,
        heartbeat: (input: unknown) => (calls.heartbeat.push(input), { running: true }),
        start: (input: unknown) => (calls.start.push(input), { url: 'http://localhost:30001/', port: 30001, command: 'vite' }),
      },
    }
    return { calls, extra, host, protocol }
  }

  const RUNNING: DesignStatus = {
    running: true,
    url: 'http://localhost:30001/',
    port: 30001,
    hasRecordedCommand: true,
    lastPath: '/preview/x.html',
    passPort: 4514,
  }

  it('shows the live page through the pass-through at desktop width, then the phone’s, and keeps the server alive', async () => {
    const { calls, extra, host, protocol } = designFakes(RUNNING)
    render(<Root path={DESIGN} extra={extra} />)
    const frame = (await screen.findByTitle('The design')) as HTMLIFrameElement
    // No phone link set up, and still never the design server's own localhost address.
    await waitFor(() =>
      expect(frame.getAttribute('src')).toBe(`${protocol}//${host}:4514/__runcastle/open/${FEATURE.id}?path=%2Fpreview%2Fx.html`),
    )
    expect(calls.ping).toEqual([`${protocol}//${host}:4514/__runcastle/ping`])
    expect(frame.style.width).toBe('1440px')
    expect(screen.getByText('Tap around it. Say what to change in the chat.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Select area/ })).toBeNull()
    await waitFor(() => expect(calls.heartbeat).toEqual([{ featureId: FEATURE.id }]))

    fireEvent.click(screen.getByRole('button', { name: 'Show at the phone’s width' }))
    expect(frame.style.width).not.toBe('1440px')
    expect(screen.getByRole('button', { name: 'Show at desktop width' }).textContent).toBe('Phone')

    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    await waitFor(() => expect(window.location.pathname).toBe(CHAT))
  })

  it('says which port to forward, in place of the frame, when the pass-through cannot be reached', async () => {
    const { extra, host } = designFakes(RUNNING, false)
    render(<Root path={DESIGN} extra={extra} />)
    await screen.findByText(new RegExp(`cannot reach port 4514 on ${host}`))
    expect(screen.queryByTitle('The design')).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  /**
   * A feature whose main chat holds a group of design cards and that waits on
   * a design: Invite shown last, Cart before it, Menu approved.
   */
  function withDesigns() {
    const { extra } = designFakes(RUNNING)
    const entry = (id: string, title: string, shownAt: number, state: DesignEntry['state'] = 'waiting'): DesignEntry => ({
      id,
      title,
      path: `/preview/${id}.html`,
      state,
      isNew: state === 'waiting',
      shownAt,
      report: null,
    })
    const seen: unknown[] = []
    const designs = [entry('newer', 'Invite', 3), entry('older', 'Cart', 2), entry('done', 'Menu', 1, 'approved')]
    const fakes: TrpcFakes = {
      design: {
        ...extra.design,
        list: () => ({ designs, plan: { isNew: false } }),
        seen: (input: { designId: string }) => (seen.push(input), designs.find((d) => d.id === input.designId)!),
      },
      thread: {
        view: () => ({ items: [], state: 'idle', questions: [], plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }),
        events: ({ after }: { after?: number }) => ({ events: LOG.filter((e) => after === undefined || e.i > after) }),
      },
    } as TrpcFakes
    const over = { need: needOf('A design waits for you') } as Partial<FeatureFull>
    const threads: ThreadEntry[] = [
      { id: 'th_main', title: 'Agent', role: 'main', state: 'idle', createdAt: 1, updatedAt: 1, runtime: 'claude-code', need: null },
    ]
    return { fakes, over, seen, threads }
  }
  const LOG: ThreadEvent[] = [
    { i: 0, at: 1, type: 'prompt', id: 'p1', text: 'Draw the screens', source: 'human' },
    { i: 1, at: 1, type: 'turn_started' },
    { i: 2, at: 1, type: 'design_shown', designId: 'newer' },
    { i: 3, at: 1, type: 'design_shown', designId: 'older' },
    { i: 4, at: 1, type: 'design_shown', designId: 'done' },
    { i: 5, at: 1, type: 'turn_ended', reason: 'end_turn' },
  ]

  it('shows the design cards in the chat with no Design tab link, and a tapped card opens that design, seen', async () => {
    const { fakes, over, seen, threads } = withDesigns()
    render(<Root path={CHAT} threads={threads} extra={fakes} over={over} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open the design Invite' }))
    expect(screen.queryByRole('button', { name: /Design tab/ })).toBeNull()
    await waitFor(() => expect(window.location.pathname).toBe(DESIGN))
    expect(await screen.findByRole('region', { name: 'Invite' })).toBeTruthy()
    // Approve waits for the design's page to load.
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull()
    const frame = await screen.findByTitle('The design')
    // Loaded until the cover lifts: a load heard before the frame's wait has
    // started over for its page is undone by that start, which no browser does.
    await waitFor(() => {
      act(() => {
        fireEvent.load(frame)
      })
      expect(document.querySelector('[data-frame-loading]')).toBeNull()
    })
    expect(await screen.findByRole('button', { name: 'Approve & next' })).toBeTruthy()
    await waitFor(() => expect(seen).toEqual([{ designId: 'newer' }]))
  })

  it('opens the oldest waiting design from the “…” sheet’s Design, never Details, the chat having no waiting line', async () => {
    const { fakes, over, seen, threads } = withDesigns()
    render(<Root path={CHAT} threads={threads} extra={fakes} over={over} />)
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    expect(screen.queryByRole('button', { name: 'Open design' })).toBeNull()
    const views = screen.getByRole('dialog', { name: 'More' })
    expect(within(views).queryByRole('button', { name: /Details/ })).toBeNull()
    fireEvent.click(within(views).getByRole('button', { name: /^Design/ }))
    await waitFor(() => expect(window.location.pathname).toBe(DESIGN))
    expect(await screen.findByRole('region', { name: 'Cart' })).toBeTruthy()
    await waitFor(() => expect(seen).toEqual([{ designId: 'older' }]))
    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    await waitFor(() => expect(window.location.pathname).toBe(CHAT))
  })

  describe('Back walks out one level at a time (phone-fixes decisions 2, 3)', () => {
    async function onChatFromList(fakes: TrpcFakes, over: Partial<FeatureFull>, threads: ThreadEntry[]) {
      realHistory()
      render(<Root path={LIST} threads={threads} extra={fakes} over={over} />)
      await onList()
      fireEvent.click(screen.getByRole('button', { name: /Export notes as PDF/ }))
      await screen.findByRole('button', { name: 'Back to the list' })
      await waitFor(() => expect(window.location.pathname).toBe(CHAT))
    }

    it('goes design → chat → list, and never back into the design it closed', async () => {
      const { fakes, over, threads } = withDesigns()
      await onChatFromList(fakes, over, threads)
      fireEvent.click(await screen.findByRole('button', { name: 'Open the design Invite' }))
      await waitFor(() => expect(window.location.pathname).toBe(DESIGN))
      fireEvent.click(await screen.findByRole('button', { name: 'Back to the chat' }))
      await waitFor(() => expect(window.location.pathname).toBe(CHAT))
      await screen.findByRole('button', { name: 'Back to the list' })

      await systemBack(LIST)
      await onList()
      expect(screen.queryByRole('region', { name: 'Invite' })).toBeNull()
    })

    it('opens two things in a row from one chat, and Back still ends on the list', async () => {
      const { fakes, over, threads } = withDesigns()
      await onChatFromList(fakes, over, threads)
      fireEvent.click(await screen.findByRole('button', { name: 'Open the design Invite' }))
      await waitFor(() => expect(window.location.pathname).toBe(DESIGN))
      await systemBack(CHAT)

      fireEvent.click(await screen.findByRole('button', { name: 'More' }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'More' })).getByRole('button', { name: /^Design/ }))
      await screen.findByRole('region', { name: 'Cart' })
      expect(window.location.pathname).toBe(DESIGN)
      fireEvent.click(await screen.findByRole('button', { name: 'Back to the chat' }))
      await waitFor(() => expect(window.location.pathname).toBe(CHAT))

      await systemBack(LIST)
      await onList()
    })

    it('closes a sheet with Back, then leaves the chat with the next', async () => {
      const { fakes, over, threads } = withDesigns()
      await onChatFromList(fakes, over, threads)
      fireEvent.click(await screen.findByRole('button', { name: 'More' }))
      expect(screen.getByRole('dialog', { name: 'More' })).toBeTruthy()

      await act(async () => {
        window.history.back()
        await new Promise((settled) => setTimeout(settled, 20))
      })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'More' })).toBeNull())
      expect(window.location.pathname).toBe(CHAT)
      expect(screen.getByRole('button', { name: 'Back to the list' })).toBeTruthy()

      await systemBack(LIST)
      await onList()
    })

    it('walks out of a design opened straight by its link, as a notification opens it, and never back into it', async () => {
      const [address, region] = [DESIGN, 'Design']
      const { fakes, over, threads } = withDesigns()
      realHistory()
      // Whatever page the link was tapped from, outside the app.
      window.history.pushState(null, '', '/elsewhere')
      window.history.pushState(null, '', address)
      render(<Root path={address} threads={threads} extra={fakes} over={over} />)
      await screen.findByRole('region', { name: region })
      await settle()
      fireEvent.click(await screen.findByRole('button', { name: 'Back to the chat' }))
      await waitFor(() => expect(window.location.pathname).toBe(CHAT))
      fireEvent.click(await screen.findByRole('button', { name: 'Back to the list' }))
      await waitFor(() => expect(window.location.pathname).toBe(LIST))
      await onList()
      // Nothing of the app's is behind the list: the view's entry became the chat's, then the list's.
      await act(async () => {
        window.history.back()
        await new Promise((done) => setTimeout(done, 20))
      })
      await waitFor(() => expect(window.location.pathname).toBe('/elsewhere'))
    })

    it('takes a sheet’s step off before the view its row opens, so Back goes view → chat → list', async () => {
      const { fakes, over, threads } = withDesigns()
      await onChatFromList(fakes, over, threads)
      fireEvent.click(await screen.findByRole('button', { name: 'More' }))
      fireEvent.click(within(screen.getByRole('dialog', { name: 'More' })).getByRole('button', { name: /^Design/ }))
      await waitFor(() => expect(window.location.pathname).toBe(DESIGN))
      expect(await screen.findByRole('region', { name: 'Cart' })).toBeTruthy()

      await systemBack(CHAT)
      await screen.findByRole('button', { name: 'Back to the list' })
      await systemBack(LIST)
      await onList()
    })
  })

  it('starts a stopped server from its recorded command', async () => {
    const { calls, extra } = designFakes({ running: false, hasRecordedCommand: true, passPort: 4514 })
    render(<Root path={DESIGN} extra={extra} />)
    await waitFor(() => expect(calls.start).toEqual([{ featureId: FEATURE.id }]))
  })
})

describe('the project’s notes on a phone', () => {
  const NOTE = 'Pinned notes could sit above the rest.'
  const note = { id: 'n1', projectId: PROJECT_ID, text: NOTE, status: 'open', createdAt: 1, updatedAt: 1 }
  const orchestrator: ThreadEntry = {
    id: 'th_orch', title: 'Orchestrator', role: 'project', state: 'idle', createdAt: 1, updatedAt: 2,
    runtime: 'claude-code', need: null, orchestrator: true, lastHumanAt: 2,
  }
  const step = () => act(async () => {
    window.history.back()
    await new Promise((done) => setTimeout(done, 20))
  })

  async function onOverview(triaged = vi.fn()) {
    realHistory()
    const extra = {
      projectNotes: { list: () => [note], openCount: () => 1 },
      project: { talkToProject: (input: unknown) => (triaged(input), { sessionId: 'th_orch' }) },
    } as unknown as TrpcFakes
    render(<Root path={LIST} threads={[orchestrator]} extra={extra} />)
    await onList()
    fireEvent.click(screen.getByRole('button', { name: /^Orchestrator/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'More' })).getByRole('button', { name: /^Overview/ }))
    await screen.findByRole('region', { name: 'Overview' })
    await settle()
  }

  it('opens from a note in the Overview, and Back walks notes → Overview → chat', async () => {
    await onOverview()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(NOTE) }))
    // The full list, by its own Triage: the Overview's says no count.
    expect(await screen.findByRole('button', { name: 'Triage 1' })).toBeTruthy()
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Overview' })).toBeNull()
    await settle()
    await step()
    expect(await screen.findByRole('region', { name: 'Overview' })).toBeTruthy()
    await step()
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Overview' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Back to the list' })).toBeTruthy()
  })

  it('shows the chat once Triage is asked for there, with one Back to the list', async () => {
    const triaged = vi.fn()
    await onOverview(triaged)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(NOTE) }))
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Triage 1' }))
    await waitFor(() => expect(triaged).toHaveBeenCalledWith({ projectId: PROJECT_ID, purpose: 'triage' }))
    await settle()
    expect(screen.queryByRole('region', { name: 'Notes' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Overview' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Back to the list' })).toBeTruthy()
    await systemBack(LIST)
    await onList()
  })
})

describe('phoneDesignSrc', () => {
  it('always goes through the pass-through on the page’s own host, phone link or not', () => {
    expect(phoneDesignSrc({ protocol: 'https:', hostname: 'desk.tail1234.ts.net' }, 4514, 'f1', '/a b')).toBe(
      'https://desk.tail1234.ts.net:4514/__runcastle/open/f1?path=%2Fa%20b',
    )
    expect(phoneDesignSrc({ protocol: 'http:', hostname: 'localhost' }, 4514, 'f1', undefined)).toBe(
      'http://localhost:4514/__runcastle/open/f1?path=%2F',
    )
  })
})
