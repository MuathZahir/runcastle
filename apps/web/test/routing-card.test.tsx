// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RoutePiece, RouteResult, ThreadEvent } from '@runcastle/core'
import { fakeTrpc } from './fake-trpc'
import { openList } from './floating'
import type { RouteEpic } from '../src/components/chat/thread/RoutingCard'

/**
 * The routing card (new-work-finds-its-own-home decisions 11, 12): the New
 * chat's agent proposes where the work goes, one row per piece; the card docks
 * where the composer is, from `view.routing`. A row opens to what will be
 * sent, its picker offers every open epic, a quick feature and a new epic (and
 * Dismiss for a note), and Route calls `thread.route` with the homes the human
 * changed. The seam is ThreadColumn on the real tRPC hooks; the server is
 * faked by path, `thread.route` with it.
 */

const toasts = vi.hoisted(() => [] as string[])
vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: (m: string) => toasts.push(m) }) }))
vi.mock('../src/lib/live', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/live')>()),
  useLivePoll: () => false,
}))

const { ThreadColumn } = await import('../src/components/chat/ThreadColumn')

const at = 1_700_000_000_000

const piece = (id: string, title: string, home: RoutePiece['home'], over: Partial<RoutePiece> = {}): RoutePiece => ({
  id,
  title,
  why: `Why ${title}`,
  words: `The human's words for ${title}`,
  brief: `## Purpose\n\nThe brief for ${title}.`,
  oneLiner: title,
  epicName: `${title} Epic`,
  home,
  ...over,
})

const SLUGS = piece('slugs', 'Sidebar search matches slugs', { kind: 'epic', chatId: 'c_sidebar' })
const TYPOS = piece('typos', 'Fix the settings typos', { kind: 'quick' })
const SHARED = piece('shared', 'Shared projects', { kind: 'new' }, { epicName: 'Shared Projects' })

const EPICS: RouteEpic[] = [
  { id: 'c_sidebar', title: 'Sidebar Cut', color: 'violet', icon: 'layout', line: '2 features in motion' },
  { id: 'c_billing', title: 'Billing Export', color: 'amber', line: 'Last active 1d ago' },
]

function log(pieces: RoutePiece[], notes = false): ThreadEvent[] {
  return [
    { i: 0, at, type: 'prompt', id: 'p1', text: 'Here is a lot of work', source: 'human' },
    { i: 1, at, type: 'turn_started' },
    { i: 2, at, type: 'agent_text', messageId: 'm1', text: 'I’d split this.' },
    { i: 3, at, type: 'routing_proposed', routingId: 'r1', pieces, notes },
    { i: 4, at, type: 'turn_ended', reason: 'end_turn' },
  ]
}

const RESULT: RouteResult = { landing: { kind: 'new' }, routed: [], notes: false }

/** The project's branch for new work, as the server reports it; a test sets its own. */
const MAIN = { value: 'main' as string | null, stored: 'main' as string | null, detected: 'main', checkout: 'main', branches: ['main', 'dev'] }
let branch: typeof MAIN & { gone?: string; remoteBranches?: string[] } = MAIN
/** What asking the remote does; a test sets its own. */
let fetchBranches: () => unknown = () => null

function server(events: ThreadEvent[], route: (input: unknown) => unknown = () => RESULT) {
  return fakeTrpc({
    'thread.view': () => ({ items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }),
    'thread.events': ({ after }: { after?: number }) => ({ events: events.filter((e) => after === undefined || e.i > after) }),
    'thread.send': () => ({ promptId: 'p_sent' }),
    'thread.route': route,
    'thread.stop': () => ({ ok: true }),
    'project.newWorkBranch': () => branch,
    'project.fetchBranches': () => fetchBranches(),
  })
}

function mount(events: ThreadEvent[], route?: (input: unknown) => unknown) {
  const api = server(events, route)
  const onRouted = vi.fn()
  render(<ThreadColumn threadId="th_new" routing={{ projectId: 'proj_1', epics: EPICS, onRouted }} />, { wrapper: api.Wrapper })
  return { api, onRouted }
}

const card = () => screen.findByRole('group', { name: 'Where this goes' })
const row = (title: string) => screen.getByText(title).closest('[data-route-row]') as HTMLElement
const picker = (title: string) => screen.getByRole('combobox', { name: new RegExp(`^${title}: goes to`) })

afterEach(() => {
  cleanup()
  localStorage.clear()
  toasts.length = 0
  branch = MAIN
  fetchBranches = () => null
})

describe('the routing card', () => {
  it('docks in place of the composer, one row per piece, each with its proposed home and why', async () => {
    mount(log([SLUGS, TYPOS, SHARED]))
    const c = await card()
    expect(within(c).getByText('Where each of the 3 pieces goes')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull()
    expect(picker('Sidebar search matches slugs').textContent).toContain('Sidebar Cut')
    expect(picker('Fix the settings typos').textContent).toContain('Quick feature')
    expect(picker('Shared projects').textContent).toContain('New epic: Shared Projects')
    expect(within(c).getByText('Why Fix the settings typos')).toBeTruthy()
    expect(within(c).getByRole('button', { name: /Route all 3/ })).toBeTruthy()
    expect(screen.getByText('Nothing moves until you accept')).toBeTruthy()
  })

  it('keeps the composer for a chat that docks no card, even with a routing in its log', async () => {
    const api = server(log([TYPOS]))
    render(<ThreadColumn threadId="th_new" />, { wrapper: api.Wrapper })
    expect(await screen.findByRole('textbox', { name: 'Message' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Where this goes' })).toBeNull()
  })

  it('opens a row to what its home receives: the words for an epic, the brief for a quick feature, the new epic’s name', async () => {
    mount(log([SLUGS, TYPOS, SHARED]))
    await card()
    const toggle = (title: string) => within(row(title)).getByRole('button', { expanded: false })
    fireEvent.click(toggle('Sidebar search matches slugs'))
    expect(screen.getByText('Sent to Sidebar Cut as your message')).toBeTruthy()
    expect(screen.getByText("The human's words for Sidebar search matches slugs")).toBeTruthy()
    fireEvent.click(toggle('Fix the settings typos'))
    expect(screen.getByText('Starts a quick feature with this brief')).toBeTruthy()
    expect(screen.getByText('The brief for Fix the settings typos.')).toBeTruthy()
    // One row open at a time.
    expect(screen.queryByText('Sent to Sidebar Cut as your message')).toBeNull()
    fireEvent.click(toggle('Shared projects'))
    expect(screen.getByText('Starts the epic “Shared Projects” with your words')).toBeTruthy()
  })

  it('keeps a lone piece’s row closed, and names the one thing Route does', async () => {
    mount(log([TYPOS]))
    const c = await card()
    expect(within(c).getByText('Here’s where I’d send it')).toBeTruthy()
    expect(within(row('Fix the settings typos')).getByRole('button', { expanded: false })).toBeTruthy()
    expect(within(c).getByRole('button', { name: /Create it/ })).toBeTruthy()
  })

  it('offers every open epic, a quick feature and a new epic in each picker, and Dismiss only for a note', async () => {
    mount(log([SLUGS]))
    await card()
    const options = openList(picker('Sidebar search matches slugs'))
    expect(options).toEqual([
      'Sidebar Cut2 features in motion',
      'Billing ExportLast active 1d ago',
      'Quick featureOne feature, no epic',
      'New epicIts own epic, cut into features',
    ])
    cleanup()
    mount(log([piece('n1', 'Test note', { kind: 'dismiss' })], true))
    const c = await card()
    expect(within(c).getByText('Here’s where I’d send it')).toBeTruthy()
    expect(openList(picker('Test note')).some((o) => o.startsWith('Dismiss note'))).toBe(true)
  })

  it('says how many notes a triage card holds', async () => {
    mount(log([piece('n1', 'Header says Working', { kind: 'quick' }), piece('n2', 'Test note', { kind: 'dismiss' })], true))
    expect(within(await card()).getByText('Where each of your 2 notes goes')).toBeTruthy()
  })

  it('marks a row the human moved, takes it back on Undo, and sends only the homes they changed', async () => {
    const { api, onRouted } = mount(log([SLUGS, TYPOS, SHARED]))
    await card()
    fireEvent.click(picker('Fix the settings typos'))
    fireEvent.click(screen.getByRole('option', { name: /Billing Export/ }))
    expect(picker('Fix the settings typos').textContent).toContain('Billing Export')
    expect(within(row('Fix the settings typos')).getByText('You changed this')).toBeTruthy()
    fireEvent.click(picker('Shared projects'))
    fireEvent.click(screen.getByRole('option', { name: /Quick feature/ }))
    fireEvent.click(within(row('Shared projects')).getByRole('button', { name: 'Back to the suggestion' }))
    expect(picker('Shared projects').textContent).toContain('New epic')
    fireEvent.click(screen.getByRole('button', { name: /Route all 3/ }))
    await waitFor(() => expect(api.inputs('thread.route')).toHaveLength(1))
    await waitFor(() => expect(onRouted).toHaveBeenCalledWith(RESULT))
    expect(api.inputs('thread.route')).toEqual([
      { threadId: 'th_new', routingId: 'r1', homes: { typos: { kind: 'epic', chatId: 'c_billing' } } },
    ])
  })

  it('routes on ⌘ or Ctrl Enter from anywhere in the card', async () => {
    const { api } = mount(log([TYPOS]))
    fireEvent.keyDown(await card(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(api.inputs('thread.route')).toHaveLength(1))
  })

  it('keeps the card up with Accept busy through the whole wait, and never routes twice', async () => {
    const events = log([TYPOS])
    let answer!: () => void
    const route = () =>
      new Promise<RouteResult>((resolve) => {
        // What the server does first: it closes the card, then finishes routing.
        events.push({ i: 5, at, type: 'routing_done', routingId: 'r1', routed: [] })
        answer = () => resolve(RESULT)
      })
    let landed!: () => void
    const onRouted = vi.fn(() => new Promise<void>((resolve) => (landed = resolve)))
    const api = server(events, route)
    render(<ThreadColumn threadId="th_new" routing={{ projectId: 'proj_1', epics: EPICS, onRouted }} />, { wrapper: api.Wrapper })
    const accept = within(await card()).getByRole('button', { name: /Create it/ })
    fireEvent.click(accept)
    // A double click and the chord, before the busy state draws.
    fireEvent.click(accept)
    fireEvent.keyDown(screen.getByRole('group', { name: 'Where this goes' }), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(api.inputs('thread.route')).toHaveLength(1))
    // The live signal for "routing done": the card is gone from the view, but stays docked.
    await api.queryClient.invalidateQueries()
    const busy = () => screen.getByRole('button', { name: /Create it/ })
    await waitFor(() => expect(busy().getAttribute('aria-busy')).toBe('true'))
    expect((busy() as HTMLButtonElement).disabled).toBe(true)
    act(() => answer())
    await waitFor(() => expect(onRouted).toHaveBeenCalledWith(RESULT))
    // Landing is part of the wait.
    expect(busy().getAttribute('aria-busy')).toBe('true')
    act(() => landed())
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Where this goes' })).toBeNull())
    expect(api.inputs('thread.route')).toHaveLength(1)
  })

  it('says why when routing fails, and keeps the card', async () => {
    const { onRouted } = mount(log([TYPOS]), () => {
      throw new Error('Routing is not built yet.')
    })
    fireEvent.click(within(await card()).getByRole('button', { name: /Create it/ }))
    await waitFor(() => expect(toasts).toEqual(['Routing is not built yet.']))
    expect(onRouted).not.toHaveBeenCalled()
    expect(screen.getByRole('group', { name: 'Where this goes' })).toBeTruthy()
  })

  it('shows the error when a piece fails partway, and the fresh card holding only the rest replaces the old one', async () => {
    const events = log([SLUGS, TYPOS, SHARED])
    const { api, onRouted } = mount(events, () => {
      // What the server does before it throws: it closes the card for what
      // went, and docks a fresh one with what did not.
      events.push(
        { i: 5, at, type: 'routing_done', routingId: 'r1', routed: [{ pieceId: 'slugs', title: SLUGS.title, home: SLUGS.home, chatId: 'c_sidebar' }] },
        { i: 6, at, type: 'routing_proposed', routingId: 'r2', pieces: [TYPOS, SHARED], notes: false },
      )
      throw new Error('“Shared projects” could not start its epic: the agent did not launch.')
    })
    fireEvent.click(within(await card()).getByRole('button', { name: /Route all 3/ }))
    await waitFor(() => expect(toasts).toEqual(['“Shared projects” could not start its epic: the agent did not launch.']))
    expect(onRouted).not.toHaveBeenCalled()
    // The live signal the server's events send.
    await api.queryClient.invalidateQueries()
    await waitFor(() => expect(screen.queryByText('Sidebar search matches slugs')).toBeNull())
    expect(within(await card()).getByText('Where each of the 2 pieces goes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Route all 2/ }))
    await waitFor(() => expect(api.inputs('thread.route')).toHaveLength(2))
    expect(api.inputs('thread.route')[1]).toMatchObject({ threadId: 'th_new', routingId: 'r2', homes: {} })
  })

  it('names the branch new work starts from beside the accept button, and sends it', async () => {
    const { api } = mount(log([TYPOS]))
    const c = await card()
    expect(await within(c).findByRole('button', { name: /from main/ })).toBeTruthy()
    fireEvent.click(within(c).getByRole('button', { name: /Create it/ }))
    await waitFor(() => expect(api.inputs('thread.route')).toEqual([{ threadId: 'th_new', routingId: 'r1', homes: {}, branch: 'main' }]))
  })

  it('cannot be accepted while a branch pick is owed; picking one sends it', async () => {
    branch = { ...MAIN, value: null, stored: null, checkout: 'dev' }
    const { api } = mount(log([SHARED]))
    const c = await card()
    const menu = await within(c).findByRole('button', { name: /Pick a branch/ })
    const accept = within(c).getByRole('button', { name: /Start the epic/ }) as HTMLButtonElement
    expect(accept.disabled).toBe(true)
    fireEvent.keyDown(c, { key: 'Enter', ctrlKey: true })
    expect(api.inputs('thread.route')).toEqual([])

    fireEvent.click(menu)
    fireEvent.click(screen.getByRole('option', { name: /dev/ }))
    expect(within(c).getByRole('button', { name: /from dev/ })).toBeTruthy()
    expect(accept.disabled).toBe(false)
    fireEvent.click(accept)
    await waitFor(() => expect(api.inputs('thread.route')).toEqual([{ threadId: 'th_new', routingId: 'r1', homes: {}, branch: 'dev' }]))
  })

  it('asks for another branch when the remembered one is gone', async () => {
    branch = { ...MAIN, value: null, stored: 'old', gone: 'old' }
    mount(log([TYPOS]))
    const c = await card()
    expect(await within(c).findByRole('button', { name: 'old is gone. Pick a branch' })).toBeTruthy()
    expect((within(c).getByRole('button', { name: /Create it/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('finds a branch pushed to the remote since the last fetch, and sends it as picked', async () => {
    let answer = () => {}
    fetchBranches = () =>
      new Promise((resolve) => {
        answer = () => {
          branch = { ...MAIN, branches: ['main'], remoteBranches: ['origin/dev', 'origin/runcastle/tmp'] }
          resolve(null)
        }
      })
    branch = { ...MAIN, branches: ['main'], remoteBranches: [] }
    const { api } = mount(log([TYPOS]))
    const c = await card()
    fireEvent.click(await within(c).findByRole('button', { name: /from main/ }))
    // The known list is there at once, and a search that misses says the remote is still being asked.
    expect(screen.getByRole('option', { name: /main/ })).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('Find a branch…'), { target: { value: 'dev' } })
    expect(await screen.findByText('Checking the remote…')).toBeTruthy()
    await waitFor(() => expect(api.inputs('project.fetchBranches')).toEqual([{ projectId: 'proj_1' }]))

    answer()
    fireEvent.click(await screen.findByRole('option', { name: 'origin/dev' }))
    fireEvent.click(within(c).getByRole('button', { name: /Create it/ }))
    await waitFor(() => expect(api.inputs('thread.route')).toEqual([expect.objectContaining({ branch: 'origin/dev' })]))
  })

  it('shows a git switch made in a terminal once the window has the focus again', async () => {
    mount(log([TYPOS]))
    const c = await card()
    await within(c).findByRole('button', { name: /from main/ })
    branch = { ...MAIN, value: null, stored: null, checkout: 'dev' }
    fireEvent.focus(window)
    expect(await within(c).findByRole('button', { name: 'Pick a branch' })).toBeTruthy()
  })

  it('shows no branch on a card that starts no new work', async () => {
    branch = { ...MAIN, value: null, stored: null, checkout: 'dev' }
    const { api } = mount(log([SLUGS]))
    const c = await card()
    await waitFor(() => expect(api.inputs('project.newWorkBranch')).toHaveLength(1))
    expect(within(c).queryByRole('button', { name: /Pick a branch|from / })).toBeNull()
    expect((within(c).getByRole('button', { name: /Send it|Route|Create/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('sends the agent the human’s own words instead, from the card’s line', async () => {
    const { api } = mount(log([TYPOS]))
    await card()
    const line = screen.getByRole('textbox', { name: 'Tell the agent what to change' })
    fireEvent.change(line, { target: { value: 'Put it in Billing Export' } })
    fireEvent.keyDown(line, { key: 'Enter' })
    await waitFor(() => expect(api.inputs('thread.send')).toEqual([expect.objectContaining({ threadId: 'th_new', text: 'Put it in Billing Export' })]))
    expect(api.inputs('thread.route')).toEqual([])
  })
})

describe('a card that starts by itself (a-one-piece-routing-starts-without-a-click)', () => {
  const autoLog = (): ThreadEvent[] => [
    { i: 0, at, type: 'prompt', id: 'p1', text: 'Fix the typo', source: 'human' },
    { i: 1, at, type: 'turn_started' },
    { i: 2, at, type: 'routing_proposed', routingId: 'r1', pieces: [SLUGS], notes: false, auto: true },
  ]
  const LANDED: RouteResult = {
    landing: { kind: 'chat', chatId: 'c_sidebar' },
    routed: [{ pieceId: 'slugs', title: SLUGS.title, home: SLUGS.home, chatId: 'c_sidebar' }],
    notes: false,
  }

  it('reads "Starting…" with nothing to click, then lands the human where the work went, once', async () => {
    const events = autoLog()
    const { api, onRouted } = mount(events)
    const starting = within(await card()).getByRole('button', { name: /Starting…/ })
    expect(starting.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(starting)
    fireEvent.keyDown(screen.getByRole('group', { name: 'Where this goes' }), { key: 'Enter', ctrlKey: true })
    expect(api.inputs('thread.route')).toHaveLength(0)

    // The turn ends and the server routes it.
    events.push(
      { i: 3, at, type: 'turn_ended', reason: 'end_turn' },
      { i: 4, at, type: 'routing_done', routingId: 'r1', routed: LANDED.routed, auto: { landing: LANDED.landing, notes: false } },
    )
    await api.queryClient.invalidateQueries()
    await waitFor(() => expect(onRouted).toHaveBeenCalledWith(LANDED))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Where this goes' })).toBeNull())
    await api.queryClient.invalidateQueries()
    expect(onRouted).toHaveBeenCalledTimes(1)
    expect(api.inputs('thread.route')).toHaveLength(0)
  })

  it('can be called off with Stop while the agent finishes, and says it starts by itself', async () => {
    const { api } = mount(autoLog())
    await card()
    expect(screen.getByText('Starts by itself when the agent finishes')).toBeTruthy()
    expect(screen.queryByText('Nothing moves until you accept')).toBeNull()
    fireEvent.click(within(await card()).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(api.inputs('thread.stop')).toEqual([{ threadId: 'th_new' }]))
  })

  it('moves nobody when a chat it already started is opened again', async () => {
    const events: ThreadEvent[] = [
      ...autoLog(),
      { i: 3, at, type: 'turn_ended', reason: 'end_turn' },
      { i: 4, at, type: 'routing_done', routingId: 'r1', routed: LANDED.routed, auto: { landing: LANDED.landing, notes: false } },
    ]
    const { onRouted } = mount(events)
    await screen.findByText('Fix the typo')
    expect(screen.queryByRole('group', { name: 'Where this goes' })).toBeNull()
    expect(onRouted).not.toHaveBeenCalled()
  })

  it('gives the click back when the card comes back unmarked', async () => {
    const events = autoLog()
    const { api } = mount(events)
    await within(await card()).findByRole('button', { name: /Starting…/ })
    events.push(
      { i: 3, at, type: 'turn_ended', reason: 'cancelled' },
      { i: 4, at, type: 'routing_proposed', routingId: 'r2', pieces: [SLUGS], notes: false },
    )
    await api.queryClient.invalidateQueries()
    const accept = await screen.findByRole('button', { name: /Send it/ })
    fireEvent.click(accept)
    await waitFor(() => expect(api.inputs('thread.route')).toEqual([{ threadId: 'th_new', routingId: 'r2', homes: {} }]))
  })
})
