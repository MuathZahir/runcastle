// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import type { DriveState } from '../src/lib/workspace'
import { listItem, need } from './fixtures'
import { openMenu } from './floating'

/**
 * The project sidebar rendered whole, over faked tRPC (DESIGN.md §Frame, the
 * project sidebar): the epic list with each epic's tray, Other features, the
 * All features row and the foot's drive cards. The grouping
 * comes from the feature list the sidebar polls, which a static string cannot
 * show; the row-level words and dots are pinned in sidebar-row.test.ts.
 */

const data = vi.hoisted(() => ({
  features: [] as FeatureListItem[],
  notes: 0,
  threads: [] as ThreadEntry[],
  archive: vi.fn(),
  unarchive: vi.fn(),
  stop: vi.fn(),
  useQueries: vi.fn(() => []),
}))

vi.mock('../src/trpc', () => ({
  trpc: {
    useUtils: () => ({ feature: { list: { invalidate: vi.fn() }, get: { invalidate: vi.fn() } } }),
    useQueries: data.useQueries,
    events: { listByProject: { useQuery: () => ({ data: undefined }) } },
    feature: {
      testDrive: { useMutation: () => ({ isPending: false, mutate: data.stop }) },
      list: { useQuery: () => ({ data: data.features, isLoading: false }) },
      archive: { useMutation: () => ({ mutate: data.archive }) },
      moveToEpic: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
      unarchive: { useMutation: () => ({ mutate: data.unarchive }) },
      delete: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
    },
    project: {
      list: { useQuery: () => ({ data: [] }) },
    },
    // The feature rows' nested workers (workers-nest-under-their-feature).
    worker: {
      listLive: { useQuery: () => ({ data: [] }) },
      list: { useQuery: () => ({ data: undefined }) },
      startUnassigned: { useMutation: () => ({ mutate: vi.fn() }) },
    },
    projectNotes: { openCount: { useQuery: () => ({ data: data.notes }) } },
    thread: {
      waitingQuestions: { useQuery: () => ({ data: [] }) },
      list: { useQuery: () => ({ data: data.threads }) },
      // The sidebar thread rows' Rename (threads-in-the-sidebar decision 5).
      rename: { useMutation: () => ({ mutate: () => {} }) },
      // epic lifecycle (close-and-delete-epics; an-epic-has-its-own-branch)
      complete: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      reopen: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      archive: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      unarchive: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      mergeToMain: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      dismissCloseOffer: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
    },
  },
}))

let n = 0
const thread = (state: ThreadEntry['state'], updatedAt = 0): ThreadEntry => ({
  id: `th_${++n}`,
  title: 'New chat',
  role: 'project',
  state,
  createdAt: updatedAt,
  updatedAt,
  runtime: 'claude-code',
  need: null,
  // Named by its orchestrator: an epic, not a New chat still routing.
  epicNamed: true,
})

const { Sidebar } = await import('../src/components/Sidebar')
const { ToastProvider } = await import('../src/lib/toast')

const nav = {
  projects: [{ id: 'proj_a', name: 'shop-app', repoPath: '/repo', position: 0 }],
  loading: false,
  doctorError: null,
  recheckDoctor: () => {},
  view: 'project' as const,
  currentProjectId: 'proj_a',
  currentProject: { id: 'proj_a', name: 'shop-app', repoPath: '/repo', position: 0 },
  goHome: () => {},
  enterProject: () => {},
  showOpen: () => {},
  cancelOpen: () => {},
}

function rail(
  over: {
    view?: 'feature' | 'project' | 'features'
    driving?: DriveState | null
    onOpenCmdk?: () => void
    onOpenNote?: () => void
    onOpenChat?: (threadId: string) => void
    onOpenConversations?: () => void
    onOpenWorkerChat?: (featureId: string, threadId: string) => void
    onOpenAllFeatures?: (page?: { shelf?: 'backlog' | 'shipped' | 'archived'; epicId?: string }) => void
    allFeaturesShelf?: 'backlog' | 'shipped' | 'archived'
    allFeaturesEpicId?: string
    selectedFeatureId?: string
  } = {},
) {
  return render(
    <ToastProvider>
      <Sidebar
        projectId="proj_a"
        nav={nav}
        view={over.view ?? 'feature'}
        selectedFeatureId={over.selectedFeatureId ?? null}
        onSelect={vi.fn()}
        onSelectProject={vi.fn()}
        onNewChat={() => {}}
        onOpenCmdk={over.onOpenCmdk}
        driving={over.driving ?? null}
        allFeaturesShelf={over.allFeaturesShelf ?? null}
        allFeaturesEpicId={over.allFeaturesEpicId ?? null}
        {...(over.onOpenNote ? { onOpenNote: over.onOpenNote } : {})}
        {...(over.onOpenChat ? { onOpenChat: over.onOpenChat } : {})}
        {...(over.onOpenConversations ? { onOpenConversations: over.onOpenConversations } : {})}
        {...(over.onOpenWorkerChat ? { onOpenWorkerChat: over.onOpenWorkerChat } : {})}
        {...(over.onOpenAllFeatures ? { onOpenAllFeatures: over.onOpenAllFeatures } : {})}
      />
    </ToastProvider>,
  )
}

const titled = (title: string, over: Parameters<typeof listItem>[0] = {}) => ({
  ...listItem({ id: title, ...over }),
  // The fixture keeps only the fields it knows; the origin chat rides along.
  ...('chatId' in over ? { chatId: over.chatId } : {}),
  title,
})

/** An orchestrator chat with a name, an epic. */
const epic = (id: string, title: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  ...thread('idle'),
  id,
  title,
  ...over,
})
const epics = () => screen.getByRole('region', { name: 'Epics' })
/** An epic's row: the door to its chat. */
const epicRow = (title: string) => document.querySelector(`[data-epic] > button[title^="${title}"]`) as HTMLButtonElement
/** The titles of a region's feature rows, in order. */
const titles = (region: HTMLElement) =>
  within(region)
    .queryAllByRole('button')
    .map((b) => b.getAttribute('title') ?? '')
    .filter((t) => t !== '')

afterEach(() => {
  cleanup()
  data.features = []
  data.notes = 0
  data.threads = []
  localStorage.clear()
  vi.clearAllMocks()
})

describe('the head', () => {
  it('has a Search icon button, a Jot a note button and close — no search field row', () => {
    const onOpenCmdk = vi.fn()
    rail({ onOpenCmdk })
    fireEvent.click(screen.getByRole('button', { name: 'Search or jump to' }))
    expect(onOpenCmdk).toHaveBeenCalledOnce()
    expect(screen.queryByText('Search')).toBeNull()
  })

  // the-new-slide-plays-only-on-a-click decision 4: the pencil is notes only, no menu.
  it('opens the note popup straight from the pencil, with no Create menu', () => {
    const onOpenNote = vi.fn()
    rail({ onOpenNote })
    expect(screen.queryByRole('button', { name: 'Create' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Jot a note' }))
    expect(onOpenNote).toHaveBeenCalledOnce()
  })
})

describe('the epic you are in stays in the sidebar (a-backlog-you-can-see decision 7)', () => {
  const seed = () => {
    data.threads = [
      epic('tour', 'Onboarding Tour', { closedAt: 1 }),
      epic('rest', 'Search', { closedAt: 1 }),
      epic('other', 'Old Audit', { closedAt: 1 }),
    ]
    data.features = [
      titled('Welcome tour', { chatId: 'tour', status: 'shipped' }),
      titled('Replay the tour', { chatId: 'tour', status: 'draft' }),
      { ...titled('Tour in French', { status: 'draft' }), chatId: null, startedInThreadId: 'tour' },
      titled('Regex search', { chatId: 'rest', status: 'shipped' }),
      titled('Audit the logs', { chatId: 'other', status: 'shipped' }),
    ] as FeatureListItem[]
  }
  const listed = () => [...document.querySelectorAll('[data-epic]')].map((el) => el.getAttribute('data-epic'))

  it('keeps a completed epic listed on any of its features, and only that one', () => {
    for (const [feature, its] of [
      ['Welcome tour', 'tour'],
      ['Replay the tour', 'tour'],
      // Parked as quick: on no card, but the backlog files it under this epic.
      ['Tour in French', 'tour'],
      ['Regex search', 'rest'],
    ] as const) {
      seed()
      rail({ view: 'feature', selectedFeatureId: feature })
      expect(listed()).toEqual([its])
      cleanup()
    }
  })

  it('keeps it on All features narrowed to it, and lets it go anywhere else', () => {
    seed()
    rail({ view: 'features', allFeaturesShelf: 'shipped', allFeaturesEpicId: 'tour' })
    expect(listed()).toEqual(['tour'])
    cleanup()
    rail({ view: 'features', allFeaturesShelf: 'shipped' })
    expect(listed()).toEqual([])
  })
})

describe('the epics (orchestrator-chats-become-epics)', () => {
  it('lists the epics on a feature page, with no Orchestrator card and no lanes, and opens a chat from its row', () => {
    const onOpenChat = vi.fn()
    data.threads = [epic('pay', 'Payment System', { state: 'working' })]
    data.features = [titled('Retry policy', { chatId: 'pay' })]
    rail({ view: 'feature', onOpenChat })
    expect(within(epics()).getByText('Payment System')).toBeTruthy()
    // An idle feature folds away; the tray's work token opens it (epics-hold-their-own-work decision 3).
    const group = screen.getByRole('group', { name: 'Payment System' })
    expect(within(group).queryByText('Retry policy')).toBeNull()
    fireEvent.click(within(group).getByRole('button', { name: 'Payment System: 1 idle' }))
    expect(within(group).getByText('Retry policy')).toBeTruthy()
    for (const gone of ['Needs you', 'Working', 'Up next'])
      expect(screen.queryByRole('region', { name: gone })).toBeNull()
    expect(screen.queryByText(/Orchestrator/)).toBeNull()
    fireEvent.click(epicRow('Payment System'))
    expect(onOpenChat).toHaveBeenCalledWith('pay')
  })

  it('puts what needs you first with no status words, and folds the rest into one line (a-calmer-sidebar decisions 2, 3)', () => {
    data.threads = [epic('pay', 'Payment System', { state: 'working' }), epic('notes', 'Notes triage', { state: 'working' })]
    data.features = [
      titled('Billing emails', { chatId: 'pay', working: true }),
      titled('Export to CSV', { chatId: 'pay', need: need('May I run git push?') }),
    ]
    rail()
    const nested = screen.getByRole('group', { name: 'Payment System' })
    const asking = within(nested).getByRole('group', { name: 'Needs you' })
    expect(within(asking).getByRole('button', { name: 'Export to CSV' }).title).toContain('May I run git push?')
    expect(within(asking).getByRole('img', { name: 'Asks you' })).toBeTruthy()
    expect(within(nested).queryByText(/May I run git push/)).toBeNull()
    expect(within(nested).queryByText('Billing emails')).toBeNull()
    expect(within(nested).getByRole('button', { name: 'Payment System: 1 working' }).textContent).toBe('1')
    // The epic's head counts what needs you.
    expect(screen.getByLabelText('1 needs you')).toBeTruthy()
  })

  it("gives each mark in the foot its own count, so one stuck of two never reads as two broken", () => {
    data.threads = [epic('pay', 'Payment System', { state: 'working' })]
    data.features = [
      titled('Billing emails', { chatId: 'pay', working: true }),
      titled('Refund flow', { chatId: 'pay', status: 'draft', upNext: true, upNextProblem: 'auth was dropped' }),
    ]
    rail()
    const nested = screen.getByRole('group', { name: 'Payment System' })
    const token = within(nested).getByRole('button', { name: "Payment System: 1 can't start · 1 working" })
    const pairs = [...token.children].map((pair) => [pair.querySelector('[role="img"]')?.getAttribute('aria-label'), pair.textContent])
    expect(pairs).toEqual([
      ["Can't start", '1'],
      ['Working', '1'],
    ])
  })

  it('opens the exact chat a needs-you row waits in, a worker’s included (needs-you decision 12)', () => {
    const onOpenWorkerChat = vi.fn()
    data.features = [titled('Loose', { need: need('Which header?', { threadId: 'worker-7' }) })]
    rail({ onOpenWorkerChat })
    fireEvent.click(within(screen.getByRole('region', { name: 'Quick features' })).getByRole('button', { name: 'Loose' }))
    expect(onOpenWorkerChat).toHaveBeenCalledWith('Loose', 'worker-7')
  })

  it('puts a feature with no epic under Quick features (new-work-finds-its-own-home decision 7)', () => {
    data.features = [titled('Loose', { need: need('Ready to test') })]
    rail()
    expect(within(screen.getByRole('region', { name: 'Quick features' })).getByText('Loose')).toBeTruthy()
  })

  it('keeps a quiet open epic, and leaves a completed one for the page the "Epics" heading opens', () => {
    const onOpenConversations = vi.fn()
    data.threads = [
      epic('pay', 'Payment System', { state: 'waiting' }),
      epic('quiet', 'Quiet idea'),
      epic('old', 'Old idea', { closedAt: 1 }),
    ]
    rail({ onOpenConversations })
    expect(epicRow('Payment System')).toBeTruthy()
    // An open epic stays until it is completed or archived, however long it sat idle.
    expect(epicRow('Quiet idea')).toBeTruthy()
    expect(epicRow('Old idea')).toBeNull()
    fireEvent.click(within(epics()).getByRole('button', { name: 'Epics' }))
    expect(onOpenConversations).toHaveBeenCalledOnce()
  })

  it('gives an idle epic the same card, its shipped token opening All features on Shipped (new-work-finds-its-own-home decision 7)', () => {
    const onOpenAllFeatures = vi.fn()
    data.threads = [epic('dark', 'Dark Mode', { lastHumanAt: Date.now() })]
    data.features = [
      titled('Theme tokens', { chatId: 'dark', status: 'shipped' }),
      titled('Contrast pass', { chatId: 'dark', status: 'shipped' }),
    ]
    rail({ onOpenAllFeatures })
    expect(screen.getByRole('group', { name: 'Dark Mode' })).toBeTruthy()
    const token = screen.getByRole('button', { name: 'Dark Mode: 2 shipped, open the list' })
    fireEvent.click(token)
    expect(onOpenAllFeatures).toHaveBeenCalledWith({ shelf: 'shipped', epicId: 'dark' })
  })

  it('keeps no lane headings, Project or Preparation rows, or runs elsewhere', () => {
    data.features = [
      titled('Coupons', { need: need('Ready to test') }),
      titled('Order history', { need: need('Which retry policy?') }),
    ]
    rail()
    for (const gone of ['Inbox', 'Agent working', 'Drafts', 'Show archived'])
      expect(screen.queryByText(gone)).toBeNull()
    expect(screen.queryByText(/running elsewhere/)).toBeNull()
    expect(data.useQueries).not.toHaveBeenCalled()
  })
})

describe('each epic’s tray and the All features row (epics-hold-their-own-work)', () => {
  it('shows a busy epic’s work, parked and shipped tokens on its tray', () => {
    data.threads = [epic('pay', 'Payment System', { state: 'working' })]
    data.features = [
      titled('Billing emails', { chatId: 'pay', working: true }),
      titled('Idea one', { chatId: 'pay', status: 'draft', upNext: false }),
      titled('Idea two', { chatId: 'pay', status: 'draft', upNext: false }),
      titled('Receipts', { chatId: 'pay', status: 'shipped' }),
    ]
    rail()
    const tray = screen.getByRole('toolbar', { name: 'Payment System · work' })
    expect(within(tray).getByRole('button', { name: 'Payment System: 1 working' })).toBeTruthy()
    expect(within(tray).getByRole('button', { name: 'Payment System: 2 parked' })).toBeTruthy()
    expect(within(tray).getByRole('button', { name: 'Payment System: 1 shipped, open the list' })).toBeTruthy()
    // Parked drafts stay in their drawer until asked for.
    expect(screen.queryByText('Idea one')).toBeNull()
  })

  it('opens the parked drawer, remembers it, and sends the rest to All features narrowed to the epic', () => {
    const onOpenAllFeatures = vi.fn()
    data.threads = [epic('pay', 'Payment System', { state: 'working' })]
    data.features = [
      titled('Billing emails', { chatId: 'pay', working: true }),
      ...Array.from({ length: 7 }, (_, i) =>
        titled(`Idea ${i}`, { chatId: 'pay', status: 'draft', upNext: false, lastActivityAt: i }),
      ),
    ]
    rail({ onOpenAllFeatures })
    const token = screen.getByRole('button', { name: 'Payment System: 7 parked' })
    expect(token.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(token)
    expect(token.getAttribute('aria-pressed')).toBe('true')
    expect(localStorage.getItem('runcastle.sidebar.epicDrawer:pay')).toBe('parked')
    const drawer = screen.getByRole('group', { name: 'Payment System · parked' })
    // Five rows, newest moved first.
    expect(titles(drawer).filter((t) => t.startsWith('Idea'))).toHaveLength(5)
    expect(within(drawer).getByText('Idea 6')).toBeTruthy()
    expect(within(drawer).queryByText('Idea 0')).toBeNull()
    fireEvent.click(within(drawer).getByText('2 more in All features'))
    expect(onOpenAllFeatures).toHaveBeenCalledWith({ epicId: 'pay' })
  })

  it('opens an idle epic’s parked drafts under its slim row', () => {
    data.threads = [epic('dark', 'Dark Mode', { lastHumanAt: Date.now() })]
    data.features = [titled('Contrast idea', { chatId: 'dark', status: 'draft', upNext: false })]
    rail()
    expect(screen.queryByText('Contrast idea')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Dark Mode: 1 parked' }))
    expect(within(screen.getByRole('group', { name: 'Dark Mode · parked' })).getByText('Contrast idea')).toBeTruthy()
  })

  it('keeps no Backlog, Shipped or Archived shelf, and no parked draft of no epic in Quick features', () => {
    data.features = [
      titled('Loose idea', { status: 'draft', upNext: false }),
      titled('Moving', { working: true }),
      titled('Done', { status: 'shipped' }),
      titled('Old', { status: 'archived' }),
    ]
    rail({ onOpenAllFeatures: vi.fn() })
    for (const gone of ['Backlog', 'Shipped', 'Archived'])
      expect(screen.queryByRole('region', { name: gone })).toBeNull()
    const quick = screen.getByRole('region', { name: 'Quick features' })
    expect(within(quick).getByText('Moving')).toBeTruthy()
    expect(within(quick).queryByText('Loose idea')).toBeNull()
    for (const gone of ['Loose idea', 'Done', 'Old']) expect(screen.queryByText(gone)).toBeNull()
  })

  it('opens All features from the "Quick features" heading, current on it, even with no quick feature (a-calmer-sidebar-again)', () => {
    const onOpenAllFeatures = vi.fn()
    rail({ onOpenAllFeatures })
    expect(screen.queryByRole('button', { name: /All features/ })).toBeNull()
    const row = screen.getByRole('button', { name: 'Quick features' })
    expect(row.title).toBe('All features')
    expect(row.getAttribute('aria-current')).toBeNull()
    fireEvent.click(row)
    // On Shipped: the backlog has a row of its own (a-backlog-you-can-see decision 3).
    expect(onOpenAllFeatures).toHaveBeenCalledWith({ shelf: 'shipped' })
  })

  it('opens the backlog from its own row, always there, with how many are parked (a-backlog-you-can-see)', () => {
    const onOpenAllFeatures = vi.fn()
    data.threads = [epic('pay', 'Payment System')]
    data.features = [
      titled('Idea', { chatId: 'pay', status: 'draft', upNext: false }),
      titled('Loose idea', { status: 'draft', upNext: false }),
      titled('Queued', { status: 'draft', upNext: true }),
      titled('Moving', { working: true }),
    ]
    rail({ onOpenAllFeatures })
    const row = screen.getByRole('button', { name: /^Backlog/ })
    expect(row.textContent).toBe('Backlog2')
    fireEvent.click(row)
    expect(onOpenAllFeatures).toHaveBeenCalledWith({ shelf: 'backlog' })
    cleanup()
    data.features = []
    rail({ onOpenAllFeatures })
    expect(screen.getByRole('button', { name: /^Backlog/ }).textContent).toBe('Backlog')
  })

  it('lights one of the two doors: the Backlog row on the backlog, the heading on the other shelves', () => {
    const lit = (shelf: 'backlog' | 'shipped' | 'archived') => {
      rail({ onOpenAllFeatures: vi.fn(), view: 'features', allFeaturesShelf: shelf })
      const on = [/^Backlog/, 'Quick features'].map((name) => screen.getByRole('button', { name }).getAttribute('aria-current'))
      cleanup()
      return on
    }
    expect(lit('backlog')).toEqual(['page', null])
    expect(lit('shipped')).toEqual([null, 'page'])
    expect(lit('archived')).toEqual([null, 'page'])
  })
})

describe('the row menus', () => {
  it('archive a feature from its row', () => {
    // Other features' fold left open, so its idle row shows.
    localStorage.setItem('runcastle.sidebar.epicOpen:other', '1')
    data.features = [titled('Coupons', { id: 'f1' })]
    rail()
    openMenu(screen.getByRole('button', { name: 'Feature actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }))
    expect(data.archive).toHaveBeenCalledWith({ featureId: 'f1' })
  })
})

describe('the foot', () => {
  it('shows a test drive as a card naming its feature, with Stop', () => {
    data.features = [titled('Coupons', { id: 'f1' })]
    rail({ driving: { featureId: 'f1', branch: 'feature/coupons' } as DriveState })
    const card = screen.getByRole('button', { name: /^Test drive/ })
    expect(card.textContent).toBe('Test driveCoupons')
    fireEvent.click(screen.getByRole('button', { name: 'Stop the test drive' }))
    expect(data.stop).toHaveBeenCalledWith({ featureId: 'f1', action: 'stop' })
  })
})
