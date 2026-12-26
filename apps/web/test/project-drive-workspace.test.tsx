// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectNote, ScenarioEntry, ThreadEntry } from '@runcastle/core'
import type { FeatureListItem, ProjectSession, WorkerListRow } from '../src/lib/api'
import type { ProjectTalkApi } from '../src/lib/use-project-talk'
import { listItem } from './fixtures'
import { openList, openMenu } from './floating'
import { atWidth } from './phone-width'

/**
 * The project drive on the Orchestrator (project-level-test-drive decisions 4,
 * 7): the Test drive button in its header, starting a drive makes the drive
 * the page with its notes rail (test-drive-looks-the-part
 * decision 13), the back arrow steps back while the drive runs, Stop lands on
 * the Notes inbox.
 *
 * Tier 2: what is asserted is what a click does to the body — which pieces
 * are hidden and which mutation went out — none of which a static string shows.
 * The server is the true boundary: the drive query answers what the test says
 * the slot holds, and the mutation's answer moves it.
 */

type Slot = Record<string, unknown> | null
let slot: Slot = null
let project: Record<string, unknown> = {}
let notes: ProjectNote[] = []
let testDriveResult: { ok: boolean; deniedReason?: string } = { ok: true }
const testDrive = vi.fn()
const runScenario = vi.fn()
const openScenarioChat = vi.fn()
const threadNew = vi.fn()
const threadSend = vi.fn()
/** The chat column's first Send, while the column in front can start its thread. */
const columnStart = vi.hoisted(() => ({ current: null as (() => Promise<void>) | null }))
/** The routing card's wiring the column in front was given: its pickers' epics and where accepting lands. */
const columnRouting = vi.hoisted(() => ({
  current: null as { epics: { id: string; title: string }[]; onRouted: (r: unknown) => void } | null,
}))
const talkToProject = vi.fn()
const dryRunStop = vi.fn()
/** Whether `project.talkToProject` is still launching, so its answer has not come back. */
let launching = false
const threadRename = vi.fn()
const threadSetLook = vi.fn()
const threadExport = vi.fn((_input: unknown) => ({ markdown: '# Audit the journal\n' }))
/** What `thread.list` answers for the project. */
let threads: ThreadEntry[] = []
/** Whether `thread.list` has answered yet. */
let threadsAnswered = true
/** The git reads the page asked for, in order: the branch names and the scenarios. */
let gitReads: string[] = []
/** A read that runs git, noted when the page asks for it. */
const gitRead = (name: string, opts?: { enabled?: boolean }): void => {
  if (opts?.enabled !== false) gitReads.push(name)
}
/** The project's own workers: a project drive's Scenarios worker. */
let projectWorkers: WorkerListRow[] = []
/** What `feature.list` answers for the project. */
let featureRows: FeatureListItem[] = []
let scenarios: { runnerConfigured: boolean; scenarios: ScenarioEntry[] } = {
  runnerConfigured: false,
  scenarios: [],
}
const toast = vi.fn()
const addNote = vi.fn(async (input: { projectId: string; text: string }) => ({
  id: 'pnote_new',
  ...input,
}))

const LIVE: Slot = {
  state: 'serving',
  projectDrive: true,
  projectId: 'proj_1',
  holderLabel: 'a project drive of main',
  branch: 'main',
  commit: '1882e87',
  startedAt: 5_000,
  devUrl: 'about:blank',
  devReady: true,
  devConfigured: true,
  devPaneId: 'pane_1',
}

vi.mock('../src/trpc', () => {
  const invalidate = vi.fn()
  const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })
  return {
    trpc: {
      useUtils: () => ({
        project: { projectSession: { invalidate }, conversations: { invalidate } },
        projectNotes: { invalidate },
        feature: { driveInfo: { invalidate }, list: { invalidate }, get: { invalidate } },
        thread: { list: { invalidate }, export: { fetch: async (input: unknown) => threadExport(input) } },
        worker: { invalidate },
      }),
      worker: {
        listProject: { useQuery: () => ({ data: projectWorkers }) },
        handBack: { useMutation: mutation },
        // The sidebar's feature rows' nested workers (workers-nest-under-their-feature).
        listLive: { useQuery: () => ({ data: [] }) },
        list: { useQuery: () => ({ data: undefined }) },
        startUnassigned: { useMutation: mutation },
      },
      // The sidebar's reads, for the tests that mount it beside the page.
      useQueries: () => [],
      events: { listByProject: { useQuery: () => ({ data: undefined }) } },
      thread: {
        waitingQuestions: { useQuery: () => ({ data: [] }) },
        list: { useQuery: () => ({ data: threadsAnswered ? threads : undefined, isPending: !threadsAnswered }) },
        entry: { useQuery: () => ({ data: undefined, isPending: false }) },
        rename: {
          useMutation: () => ({ isPending: false, mutate: (input: { threadId: string; title: string }) => threadRename(input) }),
        },
        new: {
          useMutation: (opts: { onSuccess: (r: { threadId: string }) => void }) => ({
            isPending: false,
            mutate: (input: unknown) => {
              threadNew(input)
              opts.onSuccess({ threadId: 'th_new' })
            },
            mutateAsync: async (input: unknown) => {
              threadNew(input)
              opts.onSuccess({ threadId: 'th_new' })
              return { threadId: 'th_new' }
            },
          }),
        },
        send: { useMutation: () => ({ isPending: false, mutate: threadSend, mutateAsync: threadSend }) },
        setLook: { useMutation: () => ({ isPending: false, mutate: threadSetLook }) },
        // epic lifecycle (close-and-delete-epics; an-epic-has-its-own-branch)
        complete: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        reopen: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        archive: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        unarchive: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        mergeToMain: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        targetCarried: { useQuery: () => ({ data: undefined, isError: false }) },
        setTarget: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        dismissCloseOffer: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      },
      pullRequest: {
        support: { useQuery: () => ({ data: { ok: false, repo: null, reason: 'no-remote' } }) },
        propose: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        open: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        update: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
        check: { useMutation: () => ({ isPending: false, mutate: () => {} }) },
      },
      project: {
        // The catch-up panel: nothing merged while away here.
        catchUp: { useQuery: () => ({ data: [] }) },
        markCaughtUp: { useMutation: () => ({ isPending: false, mutate: () => undefined }) },
        talkToProject: {
          useMutation: (opts: { onSuccess: (r: { sessionId: string }) => void }) => ({
            isPending: launching,
            mutate: (input: unknown) => {
              talkToProject(input)
              if (!launching) opts.onSuccess({ sessionId: 'sess_orch' })
            },
          }),
        },
        dryRunStop: {
          useMutation: () => ({
            isPending: false,
            mutate: (input: unknown, opts?: { onSuccess?: (r: { ok: boolean }) => void }) => {
              dryRunStop(input)
              slot = null
              opts?.onSuccess?.({ ok: true })
            },
          }),
        },
        list: { useQuery: () => ({ data: [project] }) },
        prep: { useQuery: () => ({ data: undefined }) },
        branches: {
          useQuery: (_input: unknown, opts?: { enabled?: boolean }) => {
            gitRead('branches', opts)
            return { data: { current: 'main', detected: 'main', branches: [] } }
          },
        },
        conversationTranscript: {
          useQuery: () => ({
            isPending: false,
            data: { status: 'ok', runtime: 'claude-code', turns: [{ role: 'user', text: 'plan the audit' }] },
          }),
        },
        testDrive: {
          useMutation: () => ({
            isPending: false,
            mutate: (
              input: { projectId: string; action: 'start' | 'stop' },
              opts: { onSuccess: (r: typeof testDriveResult) => void },
            ) => {
              testDrive(input)
              if (testDriveResult.ok) slot = input.action === 'start' ? LIVE : null
              opts.onSuccess(testDriveResult)
            },
          }),
        },
      },
      projectNotes: {
        list: { useQuery: () => ({ data: notes }) },
        openCount: { useQuery: () => ({ data: 0 }) },
        add: { useMutation: () => ({ mutateAsync: addNote }) },
        edit: { useMutation: mutation },
        delete: { useMutation: mutation },
        dismiss: { useMutation: mutation },
        reopen: { useMutation: mutation },
      },
      feature: {
        list: { useQuery: () => ({ data: featureRows }) },
        driveInfo: { useQuery: () => ({ data: slot }) },
        driveScenarios: {
          useQuery: (_input: unknown, opts?: { enabled?: boolean }) => {
            gitRead('scenarios', opts)
            return { data: scenarios }
          },
        },
        runScenario: {
          useMutation: () => ({ isPending: false, mutate: (input: unknown) => runScenario(input) }),
        },
        openScenarioChat: {
          useMutation: (opts: { onSuccess: (r: { sessionId: string }) => void }) => ({
            isPending: false,
            mutate: (input: unknown) => {
              openScenarioChat(input)
              opts.onSuccess({ sessionId: 'sess_scn' })
            },
          }),
        },
        endSession: { useMutation: mutation },
        // The API view's Try it, mounted when a map door lands on the API side.
        sendCall: { useMutation: mutation },
        testDrive: { useMutation: mutation },
        // The epic header's "…", shown once the epic has a feature.
        setInvolvement: { useMutation: mutation },
        setEpicInvolvement: { useMutation: mutation },
        archive: { useMutation: mutation },
        moveToEpic: { useMutation: mutation },
        unarchive: { useMutation: mutation },
        delete: { useMutation: mutation },
      },
    },
  }
})
vi.mock('../src/lib/live', () => ({ useLivePoll: () => false, useLiveStatus: () => 'live' }))
vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: toast }) }))
// The terminal is a websocket client; its mount is not what is under test.
vi.mock('../src/components/TerminalView', () => ({ TerminalView: () => null }))
// The thread itself is ThreadColumn's own test; here it names which thread is in front.
vi.mock('../src/components/chat/ThreadColumn', () => ({
  ThreadColumn: (props: {
    label?: string
    threadId: string | null
    start?: () => Promise<string>
    onStarted?: (id: string) => void
    routing?: typeof columnRouting.current
  }) => {
    // What the composer's first Send would call: start the thread, then say its id.
    columnStart.current = props.start ? async () => props.onStarted?.(await props.start!()) : null
    columnRouting.current = props.routing ?? null
    return <section aria-label={props.label} data-thread-column="" data-thread={props.threadId ?? 'new'} />
  },
  ThreadOpening: () => <section aria-label="Chat" aria-busy="true" data-thread-column="" />,
}))
vi.mock('../src/lib/project-notes', () => ({
  uploadProjectNoteScreenshot: vi.fn(),
  isNoteHotkey: () => false,
}))

const { ProjectWorkspace } = await import('../src/components/ProjectWorkspace')
const { Sidebar } = await import('../src/components/Sidebar')
const { SidebarThreadsProvider } = await import('../src/lib/sidebar-threads')

const talk = (over: Partial<ProjectTalkApi> = {}): ProjectTalkApi => ({
  session: null,
  state: 'none',
  triage: vi.fn(),
  triaging: false,
  ...over,
})

const liveChat = {
  id: 'sess_1',
  projectId: 'proj_1',
  kind: 'project',
  status: 'live',
  worktreePath: '/w',
} as ProjectSession

const note = (id: string, createdAt: number, over: Partial<ProjectNote> = {}): ProjectNote => ({
  id,
  projectId: 'proj_1',
  text: id,
  status: 'open',
  createdAt,
  updatedAt: createdAt,
  ...over,
})

beforeEach(() => {
  slot = null
  launching = false
  threadsAnswered = true
  gitReads = []
  testDriveResult = { ok: true }
  scenarios = { runnerConfigured: false, scenarios: [] }
  project = {
    id: 'proj_1',
    name: 'journal-app',
    repoPath: '/home/you/journal-app',
    driveSetupCommand: 'bun run drive:setup',
    devCommand: 'bun run dev',
  }
  notes = [note('already reported', 1_000)]
  threads = []
  projectWorkers = []
  featureRows = []
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  // The thread a test opened rides in the address; the next test starts clean.
  window.history.replaceState(null, '', '/')
})

/** Is this element in a part of the body the human can see? */
const shown = (el: HTMLElement): boolean => el.closest('[hidden], .hidden') === null

/** The panel beside the chat column, when one is open. */
const panel = (): HTMLElement | null => document.querySelector('[data-panel]')

/** The drive page, mounted while a drive runs, and on show or not. */
const drivePage = (): HTMLElement | null => document.querySelector('[data-drive-page]')
const onDrive = (): boolean => {
  const page = drivePage()
  return page !== null && shown(page)
}

function mount(
  api: ProjectTalkApi = talk(),
  props: {
    driveRequest?: number
    threadRequest?: string
    homeRequest?: boolean
    conversations?: boolean
    onOpenConversations?: () => void
    onCloseConversations?: () => void
  } = {},
) {
  const view = render(<ProjectWorkspace projectId="proj_1" talk={api} {...props} />)
  return {
    rerender: (next: typeof props = {}) =>
      view.rerender(<ProjectWorkspace projectId="proj_1" talk={api} {...props} {...next} />),
  }
}

/**
 * The page beside the project sidebar, as the project shell lays them out: the
 * Orchestrator's chats list in its card (threads-in-the-sidebar).
 */
function mountWithSidebar(
  api: ProjectTalkApi = talk(),
  page: { conversations?: boolean; onCloseConversations?: () => void; onOpenConversations?: () => void } = {},
) {
  const tree = () => (
    <SidebarThreadsProvider>
      <div data-sidebar="">
        <SidebarFor />
      </div>
      <ProjectWorkspace projectId="proj_1" talk={api} {...page} />
    </SidebarThreadsProvider>
  )
  const view = render(tree())
  return { rerender: () => view.rerender(tree()) }
}

const sidebarNav = {
  projects: [{ id: 'proj_1', name: 'nav-project', repoPath: '/repo', position: 0 }],
  loading: false,
  doctorError: null,
  recheckDoctor: () => {},
  view: 'project' as const,
  currentProjectId: 'proj_1',
  currentProject: { id: 'proj_1', name: 'nav-project', repoPath: '/repo', position: 0 },
  goHome: () => {},
  enterProject: () => {},
  showOpen: () => {},
  cancelOpen: () => {},
}
const SidebarFor = () => (
  <Sidebar
    projectId="proj_1"
    nav={sidebarNav}
    view="project"
    selectedFeatureId={null}
    onSelect={() => {}}
    onSelectProject={() => {}}
    onNewChat={() => {}}
  />
)

const sidebar = (): HTMLElement => document.querySelector('[data-sidebar]') as HTMLElement
/** The epics as the sidebar lists them: each epic row's name, in order. */
const orchestratorChats = (): string[] =>
  [...sidebar().querySelectorAll<HTMLElement>('[data-epic] > button')].map((b) => b.title.split(' — ')[0] ?? '')
/** An epic's row in the sidebar. */
const chatRow = (title: string): HTMLElement =>
  [...sidebar().querySelectorAll<HTMLElement>('[data-epic]')].find(
    (row) => row.querySelector('button')?.title.split(' — ')[0] === title,
  ) as HTMLElement
/** The header's name for the chat in front: the breadcrumb's last item. */
const chatName = (): string => document.querySelector('nav[aria-label="Breadcrumb"] [aria-current="page"]')?.textContent ?? ''

describe('the header drive door', () => {
  // A project that has started: one with no chat opens on Start the project, with no drive door.
  beforeEach(() => {
    threads = [entry('sess_started', 'Started', Date.now())]
  })

  it('is a bordered Test drive in the header, around every chat', () => {
    mount()
    const button = screen.getByRole('button', { name: 'Test drive' })
    expect(button.getAttribute('data-variant')).toBe('secondary')
    expect(button.closest('header')).not.toBeNull()
  })

  it('asks a new Orchestrator chat to set drives up when neither a setup nor a dev command is set', () => {
    project = { ...project, driveSetupCommand: undefined, devCommand: undefined }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Set up drives' }))
    expect(talkToProject).toHaveBeenCalledWith({ projectId: 'proj_1', fresh: true })
    expect(chatInFront()?.dataset.thread).toBe('sess_orch')
    expect(testDrive).not.toHaveBeenCalled()
  })

  it('shows the Orchestrator’s dry run as this project’s drive, stopped from its page', () => {
    slot = { ...LIVE, projectDrive: undefined, projectId: undefined, dryRun: true, holderLabel: 'a preparation dry-run' }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    expect(onDrive()).toBe(true)
    fireEvent.click(within(drivePage()!).getByRole('button', { name: 'Stop drive' }))
    expect(dryRunStop).toHaveBeenCalledWith({ projectId: 'proj_1' })
    expect(testDrive).not.toHaveBeenCalled()
  })

  it('is disabled and names the holder while another drive has the slot', () => {
    slot = { ...LIVE, projectDrive: undefined, projectId: undefined, holderLabel: 'a test drive of feature/x' }
    mount()
    const button = screen.getByRole('button', { name: 'Test drive' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.title).toBe('A test drive of feature/x is running')
  })

  it('offers nothing on a born-empty project', () => {
    render(<ProjectWorkspace projectId="proj_1" talk={talk()} empty />)
    expect(screen.queryByRole('button', { name: /Test drive|Prepare drive/ })).toBeNull()
  })
})

describe('driving from the project page', () => {
  // A project that has started: one with no chat opens on Start the project, with no drive door.
  beforeEach(() => {
    threads = [entry('sess_started', 'Started', Date.now())]
  })

  it('starts a drive as the page, then stops back to the Notes inbox', () => {
    const { rerender } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Test drive' }))
    expect(testDrive).toHaveBeenCalledWith({ projectId: 'proj_1', action: 'start', threadId: 'sess_started' })
    rerender()

    // the drive replaces the chat column and the panel
    expect(onDrive()).toBe(true)
    expect(panel()).toBeNull()
    const page = drivePage()!
    expect(page.textContent).toContain('Driving main')
    expect(screen.getByText('/home/you/journal-app @ 1882e87')).toBeTruthy()
    expect(within(page).getByTitle('the app on this branch')).toBeTruthy()
    expect(screen.getByText(/^dev server$/i)).toBeTruthy()
    const rail = within(page).getByRole('complementary', { name: 'Notes' })
    expect(within(rail).getByText('already reported')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Stop drive' }))
    expect(testDrive).toHaveBeenLastCalledWith({ projectId: 'proj_1', action: 'stop' })
    rerender()
    expect(shown(chatInFront()!)).toBe(true)
    expect(drivePage()).toBeNull()
    // the drive's notes are waiting in the inbox
    expect(within(panel()!).getAllByRole('region', { name: 'Notes' }).length).toBeGreaterThan(0)
  })

  it('toasts a refusal and stays on the chat', () => {
    testDriveResult = { ok: false, deniedReason: 'A test drive of feature/x is running — stop it first' }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Test drive' }))
    expect(toast).toHaveBeenCalledWith('A test drive of feature/x is running — stop it first')
    expect(onDrive()).toBe(false)
    expect(shown(chatInFront()!)).toBe(true)
  })

  it('opens the running drive as the page, and steps back while the drive keeps running', () => {
    slot = LIVE
    const { rerender } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    expect(onDrive()).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    rerender()
    expect(shown(chatInFront()!)).toBe(true)
    expect(testDrive).not.toHaveBeenCalled()
    // Still mounted, hidden: the app stays as it was left.
    expect(drivePage()).not.toBeNull()
    expect(onDrive()).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    expect(onDrive()).toBe(true)
  })

  it("lists this drive's notes apart from the older ones, and saves the box's note on Enter", async () => {
    slot = LIVE
    notes = [
      note('already reported', 1_000),
      note('streak resets at UTC', 6_000, { driveBranch: 'main', driveCommit: '1882e87' }),
    ]
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    const rail = screen.getByRole('complementary', { name: 'Notes' })
    const thisDrive = within(rail).getByRole('region', { name: 'This drive' })
    const older = within(rail).getByRole('region', { name: 'Already open' })
    expect(within(thisDrive).getByText('streak resets at UTC')).toBeTruthy()
    expect(within(older).getByText('already reported')).toBeTruthy()

    const box = within(rail).getByRole('textbox', { name: 'Note' })
    fireEvent.change(box, { target: { value: 'search has no empty state' } })
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter' })
    })
    expect(addNote).toHaveBeenCalledWith({ projectId: 'proj_1', text: 'search has no empty state' })
  })

  it('folds the rail from the head, where Stop drive also is', () => {
    slot = LIVE
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    const page = drivePage()!
    fireEvent.click(within(page).getByRole('button', { name: 'Hide notes' }))
    expect(within(page).queryByRole('complementary', { name: 'Notes' })).toBeNull()
    fireEvent.click(within(page).getByRole('button', { name: 'Stop drive' }))
    expect(testDrive).toHaveBeenLastCalledWith({ projectId: 'proj_1', action: 'stop' })
  })

  it('shows the setup failure with Ask the Orchestrator, and the rail still works', () => {
    slot = {
      ...LIVE,
      state: 'setup-failed',
      hookFailure: { phase: 'setup', exitCode: 3, timedOut: false, output: 'port in use' },
    }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    expect(screen.getByText('Drive setup failed')).toBeTruthy()
    expect(screen.getByText('port in use')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Fix drive' })).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Note' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ask an epic' }))
    expect(talkToProject).toHaveBeenCalledWith({ projectId: 'proj_1', fresh: true })
    expect(onDrive()).toBe(false)
    expect(chatInFront()?.dataset.thread).toBe('sess_orch')
  })

  it('shows the bare state when setup ran and no dev command is set', () => {
    slot = { ...LIVE, state: 'bare-checkout', devConfigured: false, devUrl: undefined, devPaneId: undefined }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    expect(screen.getByText('Branch checked out, nothing started')).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Note' })).toBeTruthy()
  })
})

const entry = (id: string, title: string, updatedAt = 1_000): ThreadEntry => ({
  id,
  title,
  role: 'project',
  state: 'idle',
  createdAt: updatedAt,
  updatedAt,
  // Written in just now, so it is active: the Orchestrator lists it and lands on it.
  lastHumanAt: Date.now(),
  runtime: 'claude-code',
  need: null,
  // Named by its orchestrator: an epic, not a New chat still routing.
  epicNamed: true,
})

/** The chat in front of the column: its region, and which thread it shows. */
const chatInFront = (): HTMLElement | null => screen.queryByRole('region', { name: /^(Epic|New) chat$/ })

/**
 * The Orchestrator is its chat (the-orchestrator-s-page decisions 10, 13, 14):
 * it opens on the latest conversation, or a new one, with no page in between.
 */
describe('opening the Orchestrator', () => {
  it('opens the chat with the most recent activity, a finished one included, with no Resume', () => {
    threads = [entry('sess_a', 'Started first', 1_000), { ...entry('sess_b', 'Plan the audit', 3_000), createdAt: 500 }, entry('sess_c', 'Quiet', 2_000)]
    mount()
    expect(chatInFront()?.dataset.thread).toBe('sess_b')
    expect(chatName()).toBe('Plan the audit')
    expect(screen.queryByRole('button', { name: /Resume|Reopen/ })).toBeNull()
  })

  it('never lands on an old drive chat', () => {
    threads = [{ ...entry('sess_s', 'New scenario', 9_000), role: 'old-drive-chat' }, entry('sess_a', 'Plan the audit', 1_000)]
    mount()
    expect(chatInFront()?.dataset.thread).toBe('sess_a')
  })

  it('stays on the chat in front while another posts', () => {
    threads = [entry('sess_a', 'Plan the audit', 2_000), entry('sess_b', 'An older idea', 1_000)]
    const { rerender } = mount()
    threads = [entry('sess_a', 'Plan the audit', 2_000), entry('sess_b', 'An older idea', 9_000)]
    rerender()
    expect(chatInFront()?.dataset.thread).toBe('sess_a')
  })

  it('lists every chat when every epic is completed, staying there as one turns active', () => {
    const done = { ...entry('sess_a', 'An older idea'), lastHumanAt: undefined, closedAt: 1 }
    threads = [done]
    const { rerender } = mount()
    expect(screen.getByRole('heading', { name: 'Epics' })).toBeTruthy()
    threads = [{ ...done, state: 'working' }]
    rerender()
    expect(screen.getByRole('heading', { name: 'Epics' })).toBeTruthy()
  })

  it('opens an idle open epic: an open epic always counts as listed', () => {
    threads = [{ ...entry('sess_a', 'An older idea'), lastHumanAt: undefined }]
    mount()
    expect(chatInFront()?.dataset.thread).toBe('sess_a')
  })

  it('waits for the list, showing no chat until it knows the latest', () => {
    threads = [entry('sess_a', 'Plan the audit')]
    threadsAnswered = false
    const { rerender } = mount()
    expect(chatInFront()).toBeNull()
    threadsAnswered = true
    rerender()
    expect(chatInFront()?.dataset.thread).toBe('sess_a')
  })

  it('asks for the branch names and the scenarios only once the lists have answered (chats-never-get-stuck decision 6)', () => {
    threads = [entry('sess_a', 'Plan the audit')]
    threadsAnswered = false
    const { rerender } = mount()
    expect(gitReads).toEqual([])
    threadsAnswered = true
    rerender()
    expect(new Set(gitReads)).toEqual(new Set(['branches', 'scenarios']))
  })

  it('opens on Start the project on a project with none, writing nothing', () => {
    mount()
    expect(screen.getByRole('button', { name: 'Start the project' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Test drive' })).toBeNull()
    expect(threadNew).not.toHaveBeenCalled()
    expect(talkToProject).not.toHaveBeenCalled()
  })

  /**
   * The Orchestrator speaks first (the-orchestrator-prepares-the-project
   * decision 1): Start launches its first chat with its kickoff, never a row
   * waiting on a first message, and sends nothing in the human's name.
   */
  it('starts the Orchestrator’s first chat on Start, with no message from the human', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Start the project' }))
    expect(talkToProject).toHaveBeenCalledWith({ projectId: 'proj_1', fresh: true })
    expect(threadNew).not.toHaveBeenCalled()
    expect(threadSend).not.toHaveBeenCalled()
    expect(chatInFront()?.dataset.thread).toBe('sess_orch')
    expect(screen.queryByRole('button', { name: 'Start the project' })).toBeNull()
  })

  it('runs the card’s edge light while the chat starts', () => {
    launching = true
    mount()
    const start = screen.getByRole('button', { name: 'Start the project' }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    expect(start.closest('.orbit-light')).not.toBeNull()
  })

  it('leaves the panel shut with open notes waiting', () => {
    threads = [entry('sess_a', 'Plan the audit')]
    mount()
    expect(panel()).toBeNull()
  })
})

/** the-orchestrator-s-page decisions 12, 18: every chat, on a page of its own. */
describe('the Conversations page', () => {
  it('replaces the chat, named "Epics" in the header, with no "Orchestrator" crumb', () => {
    threads = [entry('sess_a', 'Plan the audit')]
    const onCloseConversations = vi.fn()
    mount(talk(), { conversations: true, onCloseConversations })
    expect(screen.getByRole('heading', { name: 'Epics' })).toBeTruthy()
    expect(chatInFront()).toBeNull()
    expect(chatName()).toBe('Epics')
    expect(screen.queryByRole('button', { name: 'Orchestrator' })).toBeNull()
  })

  it('leaves for the chat a row opens', () => {
    threads = [entry('sess_a', 'Plan the audit', 2_000), entry('sess_old', 'An older idea')]
    const onCloseConversations = vi.fn()
    mount(talk(), { conversations: true, onCloseConversations })
    fireEvent.click(screen.getByTitle('An older idea'))
    expect(onCloseConversations).toHaveBeenCalledTimes(1)
  })

  it('stays out of the way of a pick made from a chat', () => {
    threads = [entry('sess_a', 'Plan the audit', 2_000), entry('sess_old', 'An older idea')]
    const onCloseConversations = vi.fn()
    mountWithSidebar(talk(), { onCloseConversations })
    fireEvent.click(within(sidebar()).getByTitle('An older idea'))
    expect(chatInFront()?.dataset.thread).toBe('sess_old')
    expect(onCloseConversations).not.toHaveBeenCalled()
  })

  it('opens from the sidebar’s "Epics" heading', () => {
    threads = Array.from({ length: 7 }, (_, i) => ({ ...entry(`sess_${i}`, `Chat ${i}`, i + 1), lastHumanAt: i === 6 ? Date.now() : undefined }))
    const onOpenConversations = vi.fn()
    render(
      <SidebarThreadsProvider>
        <div data-sidebar="">
          <SidebarFor />
        </div>
        <ProjectWorkspace projectId="proj_1" talk={talk()} onOpenConversations={onOpenConversations} />
      </SidebarThreadsProvider>,
    )
    fireEvent.click(within(sidebar()).getByRole('button', { name: 'Epics' }))
    expect(onOpenConversations).toHaveBeenCalledTimes(1)
  })
})

/**
 * chat-as-web-components decision 14: every new-chat door opens an empty new
 * thread, whatever else is running — no "a chat is already open" notice.
 */
describe('New chat with a chat running', () => {
  const running = (): void => {
    threads = [entry('sess_1', 'Audit the journal', 2_000), entry('sess_old', 'An older idea')]
  }

  // The project page's New door (ProjectShell, the sidebar's Create menu) asks through `newChatRequest`.
  // epics-that-look-alive decision 5: the click saves nothing; the first message does.
  it('opens an empty new epic from the New door too, saved only on its first message', async () => {
    running()
    const consumed = vi.fn()
    render(<ProjectWorkspace projectId="proj_1" talk={talk({ session: liveChat })} newChatRequest={1} onConsumeNewChatRequest={consumed} />)
    expect(threadNew).not.toHaveBeenCalled()
    expect(chatInFront()?.dataset.thread).toBe('new')
    expect(consumed).toHaveBeenCalled()
    await act(async () => {
      await columnStart.current?.()
    })
    expect(threadNew).toHaveBeenCalledTimes(1)
    expect(chatInFront()?.dataset.thread).toBe('th_new')
  })

  it('opens an unsaved New chat from the Ask box, which steps out of the list while it is open, with no card until its first message', async () => {
    running()
    mountWithSidebar(talk({ session: liveChat }))
    fireEvent.click(screen.getByRole('button', { name: 'New: What are we building?' }))
    expect(threadNew).not.toHaveBeenCalled()
    expect(chatInFront()?.dataset.thread).toBe('new')
    // Most New chats never become epics, so the column is no "Epic chat" yet.
    expect(chatInFront()?.getAttribute('aria-label')).toBe('New chat')
    expect(screen.queryByRole('button', { name: /^New:/ })).toBeNull()
    expect(orchestratorChats()).not.toContain('New chat')
    await act(async () => {
      await columnStart.current?.()
    })
    expect(threadNew).toHaveBeenCalledTimes(1)
    expect(chatInFront()?.dataset.thread).toBe('th_new')
    // Sent, it is a New chat still routing (decisions 14, 15): no epic, and still
    // the New screen, so the Ask box stays out while it is in front.
    expect(screen.queryByRole('button', { name: /^New:/ })).toBeNull()
    expect(orchestratorChats()).not.toContain('New chat')
  })

  it('lists the same chats, names and states on the Epics page as in the sidebar', () => {
    threads = [
      { ...entry('sess_1', 'Audit the journal', 3_000), state: 'working' },
      { ...entry('sess_2', 'Cut the export idea', 2_000), state: 'waiting', need: { why: 'Which export first?', since: 2_000, threadId: 'sess_2', by: 'agent' } },
      entry('sess_old', 'An older idea'),
    ]
    mountWithSidebar(talk({ session: liveChat }), { conversations: true })
    // The epic that needs you first, then newest started first (epics decision 8).
    expect(orchestratorChats()).toEqual(['Cut the export idea', 'Audit the journal', 'An older idea'])
    // The sidebar's head says it on hover only (a-calmer-sidebar decision 2).
    expect(chatRow('Audit the journal').querySelector('button')!.title).toBe('Audit the journal — Working')
    expect(chatRow('Cut the export idea').querySelector('button')!.title).toBe('Cut the export idea — Needs you · Which export first?')
    const groups = ['Active', 'Earlier'].flatMap((name) => screen.queryAllByRole('region', { name }))
    // Each row's own button, not its "…" menu (close-and-delete-epics decision 4): the
    // button lies over the row, whose words are beside it.
    const rows = groups
      .flatMap((g) => within(g).getAllByRole('button'))
      .filter((b) => b.getAttribute('aria-label') !== 'Epic actions')
      .map((b) => b.parentElement?.textContent ?? '')

    expect(rows).toHaveLength(3)
    const expected = [
      ['Cut the export idea', 'needs you'],
      ['Audit the journal', 'working'],
      ['An older idea', 'd'],
    ]
    expected.forEach(([name, state], i) => {
      expect(rows[i]).toContain(name)
      expect(rows[i]).toContain(state)
    })
  })
})

/**
 * After the routing card (new-work-finds-its-own-home decision 13): accepting
 * closes the New chat and lands where the work went — one epic's chat, one
 * quick feature's page, or a fresh New screen with the pop-up — and the places
 * that received work glow in the sidebar. The card itself is RoutingCard's
 * test; here the column in front reports the accepted result.
 */
describe('landing after the routing card', () => {
  const onOpenFeature = vi.fn()
  const routedTo = (over: Record<string, unknown>) => ({ notes: false, ...over })
  async function routeFromNew(result: unknown) {
    threads = [entry('sess_1', 'Audit the journal', 2_000), entry('sess_old', 'An older idea')]
    render(
      <SidebarThreadsProvider>
        <div data-sidebar="">
          <SidebarFor />
        </div>
        <ProjectWorkspace projectId="proj_1" talk={talk({ session: liveChat })} onOpenFeature={onOpenFeature} />
      </SidebarThreadsProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'New: What are we building?' }))
    await act(async () => {
      await columnStart.current?.()
    })
    expect(chatInFront()?.dataset.thread).toBe('th_new')
    await act(async () => {
      columnRouting.current?.onRouted(result)
    })
  }
  const glowing = (): HTMLElement[] => [...sidebar().querySelectorAll<HTMLElement>('.animate-glow-twice')]

  it('offers every epic but the New chat asking in the card’s pickers', async () => {
    threads = [entry('sess_1', 'Audit the journal', 2_000), entry('sess_old', 'An older idea'), entry('th_new', 'New', 3_000)]
    mountWithSidebar(talk({ session: liveChat }))
    fireEvent.click(screen.getByRole('button', { name: 'New: What are we building?' }))
    await act(async () => {
      await columnStart.current?.()
    })
    expect(columnRouting.current?.epics.map((e) => e.title)).toEqual(['Audit the journal', 'An older idea'])
  })

  it('lands on the epic’s chat when everything went to one, which glows in the sidebar', async () => {
    await routeFromNew(
      routedTo({
        landing: { kind: 'chat', chatId: 'sess_old' },
        routed: [{ pieceId: 'a', title: 'Export as CSV', home: { kind: 'epic', chatId: 'sess_old' }, chatId: 'sess_old' }],
      }),
    )
    expect(chatInFront()?.dataset.thread).toBe('sess_old')
    expect(glowing().map((g) => g.querySelector('[data-epic]')?.getAttribute('data-epic'))).toEqual(['sess_old'])
    expect(screen.queryByRole('status')).toBeNull()
    expect(onOpenFeature).not.toHaveBeenCalled()
  })

  it('lands on the quick feature’s page when the work became one', async () => {
    await routeFromNew(
      routedTo({
        landing: { kind: 'feature', featureId: 'feat_quick' },
        routed: [{ pieceId: 'a', title: 'Fix the typos', home: { kind: 'quick' }, featureId: 'feat_quick' }],
      }),
    )
    expect(onOpenFeature).toHaveBeenCalledWith('feat_quick')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('lands on a fresh New screen with the pop-up when the work went to several places; each row opens its place', async () => {
    await routeFromNew(
      routedTo({
        landing: { kind: 'new' },
        routed: [
          { pieceId: 'a', title: 'Search matches slugs', home: { kind: 'epic', chatId: 'sess_1' }, chatId: 'sess_1' },
          { pieceId: 'b', title: 'Fix the typos', home: { kind: 'quick' }, featureId: 'feat_quick' },
          { pieceId: 'c', title: 'Shared Projects', home: { kind: 'new' }, chatId: 'sess_old' },
        ],
      }),
    )
    expect(chatInFront()?.dataset.thread).toBe('new')
    const popup = screen.getByRole('status', { name: '3 pieces routed' })
    expect(within(popup).getByText('Sent to Audit the journal')).toBeTruthy()
    expect(within(popup).getByText('Quick feature created')).toBeTruthy()
    expect(within(popup).getByText('Epic started')).toBeTruthy()
    // New is open: the Ask box has stepped out of the list.
    expect(screen.queryByRole('button', { name: /^New:/ })).toBeNull()
    // Both epics that received work glow: the one it was sent to, and the one it started.
    expect(glowing().map((g) => g.querySelector('[data-epic]')?.getAttribute('data-epic'))).toEqual(['sess_1', 'sess_old'])
    fireEvent.click(within(popup).getByRole('button', { name: /Fix the typos/ }))
    expect(onOpenFeature).toHaveBeenCalledWith('feat_quick')
  })

  it('opens an epic from the pop-up, and the pop-up goes', async () => {
    await routeFromNew(
      routedTo({
        landing: { kind: 'new' },
        notes: true,
        routed: [
          { pieceId: 'n1', title: 'Header says Working', home: { kind: 'epic', chatId: 'sess_old' }, chatId: 'sess_old' },
          { pieceId: 'n2', title: 'Test note', home: { kind: 'dismiss' } },
        ],
      }),
    )
    const popup = screen.getByRole('status', { name: '2 notes routed' })
    expect(within(popup).getByRole('button', { name: /Test note/ }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(within(popup).getByRole('button', { name: /Header says Working/ }))
    expect(chatInFront()?.dataset.thread).toBe('sess_old')
    expect(screen.queryByRole('status')).toBeNull()
  })
})

/** design-mode decision 11: the project page is chat-first, in the feature page's pieces. */
describe('a live project chat', () => {
  it('fills the chat column, and the drive takes the page from it and gives it back', () => {
    slot = LIVE
    mount(talk({ session: liveChat }))
    expect(chatInFront()?.dataset.thread).toBe('sess_1')
    expect(panel()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    expect(onDrive()).toBe(true)
    expect(shown(chatInFront()!)).toBe(false)
    expect(screen.queryByRole('separator', { name: 'Resize the panel' })).toBeNull()
    expect(testDrive).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    expect(onDrive()).toBe(false)
    expect(shown(chatInFront()!)).toBe(true)
  })

  it('lists the project’s epics in the sidebar, each opening its thread', () => {
    threads = [entry('sess_1', 'Audit the journal', 2_000), entry('sess_old', 'An older idea')]
    mountWithSidebar(talk({ session: liveChat }))
    expect(chatName()).toBe('Audit the journal')

    expect(orchestratorChats()).toEqual(['Audit the journal', 'An older idea'])
    fireEvent.click(within(sidebar()).getByTitle('An older idea'))
    expect(chatInFront()?.dataset.thread).toBe('sess_old')
    expect(chatName()).toBe('An older idea')
  })

  it('leaves completed epics out of the sidebar, for the Epics page', () => {
    threads = [entry('sess_1', 'Audit the journal', 2_000), { ...entry('sess_old', 'An older idea'), lastHumanAt: undefined, closedAt: 1 }]
    mountWithSidebar(talk(), { onOpenConversations: () => {} })
    expect(orchestratorChats()).toEqual(['Audit the journal'])
    expect(within(sidebar()).getByRole('button', { name: 'Epics' }).title).toBe('All 2 epics')
  })

  it('keeps the chat in front in the address, and a reload reopens it', async () => {
    window.history.replaceState(null, '', '/p/proj_1/chat')
    threads = [entry('sess_1', 'Audit the journal', 2_000), entry('sess_old', 'An older idea')]
    mountWithSidebar(talk({ session: liveChat }))
    fireEvent.click(within(sidebar()).getByTitle('An older idea'))
    await waitFor(() => expect(window.location.search).toBe('?thread=sess_old'))
    expect(window.location.pathname).toBe('/p/proj_1/chat')

    cleanup()
    mount(talk({ session: liveChat }))
    expect(chatInFront()?.dataset.thread).toBe('sess_old')
  })

  it('opens the chat a reloaded or pasted link names, not the latest, even when the list answers late', async () => {
    window.history.replaceState(null, '', '/p/proj_1/chat?thread=sess_old')
    threads = [entry('sess_1', 'Audit the journal', 2_000), entry('sess_old', 'An older idea')]
    threadsAnswered = false
    const { rerender } = mount(talk({ session: liveChat }))
    // Pending: not the running chat, and the link stays.
    expect(screen.getByRole('region', { name: 'Chat' }).getAttribute('aria-busy')).toBe('true')
    expect(chatInFront()).toBeNull()
    await act(() => new Promise((r) => setTimeout(r, 10)))
    expect(window.location.search).toBe('?thread=sess_old')

    threadsAnswered = true
    rerender()
    expect(chatInFront()?.dataset.thread).toBe('sess_old')
    expect(screen.queryByRole('region', { name: 'Chat' })).toBeNull()
  })

  it('drops a ?thread= that is not one of the project’s chats once a late list answers', async () => {
    window.history.replaceState(null, '', '/p/proj_1/chat?thread=th_a_feature_chat')
    threads = [entry('sess_1', 'Audit the journal', 2_000)]
    threadsAnswered = false
    const { rerender } = mount(talk({ session: liveChat }))
    expect(chatInFront()).toBeNull()

    threadsAnswered = true
    rerender()
    expect(chatInFront()?.dataset.thread).toBe('sess_1')
    await waitFor(() => expect(window.location.search).toBe('?thread=sess_1'))
  })

  it('ignores a ?thread= that is not one of the project’s chats, and drops it from the address', async () => {
    window.history.replaceState(null, '', '/p/proj_1/chat?thread=th_a_feature_chat')
    threads = [entry('sess_1', 'Audit the journal', 2_000)]
    mount(talk({ session: liveChat }))
    expect(chatInFront()?.dataset.thread).toBe('sess_1')
    await waitFor(() => expect(window.location.search).toBe('?thread=sess_1'))
  })

  it('renames an epic from its row’s menu: Enter saves through thread.rename, Escape cancels', () => {
    threads = [entry('sess_1', 'Audit the journal', 2_000)]
    mountWithSidebar(talk({ session: liveChat }))
    openMenu(within(chatRow('Audit the journal')).getByRole('button', { name: 'Epic actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }))
    const field = screen.getByRole('textbox', { name: 'Chat name' }) as HTMLInputElement
    expect(field.value).toBe('Audit the journal')
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Rename chat' })).toBeNull()
    expect(threadRename).not.toHaveBeenCalled()

    openMenu(within(chatRow('Audit the journal')).getByRole('button', { name: 'Epic actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }))
    const again = screen.getByRole('textbox', { name: 'Chat name' })
    fireEvent.change(again, { target: { value: 'Journal audit' } })
    fireEvent.submit(again.closest('form')!)
    expect(threadRename).toHaveBeenCalledWith({ threadId: 'sess_1', title: 'Journal audit' })
    expect(screen.queryByRole('dialog', { name: 'Rename chat' })).toBeNull()
  })

  // epics-that-look-alive decision 3.
  it('opens "Colour and icon…" from an epic’s menu, saving each pick through thread.setLook', async () => {
    threads = [{ ...entry('sess_1', 'Audit the journal', 2_000), color: 'teal', icon: 'book' }]
    mountWithSidebar(talk({ session: liveChat }))
    openMenu(within(chatRow('Audit the journal')).getByRole('button', { name: 'Epic actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Colour and icon…' }))
    const colours = await screen.findByRole('radiogroup', { name: 'Colour' })
    expect(within(colours).getByRole('radio', { name: 'Teal' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(colours).getByRole('radio', { name: 'Rose' }))
    expect(threadSetLook).toHaveBeenLastCalledWith({ threadId: 'sess_1', color: 'rose' })
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Icon' })).getByRole('radio', { name: 'Launch' }))
    expect(threadSetLook).toHaveBeenLastCalledWith({ threadId: 'sess_1', icon: 'rocket' })
    expect(within(colours).getByRole('radio', { name: 'Rose' }).getAttribute('aria-checked')).toBe('true')
  })

  it('exports a chat from its row’s menu as a downloaded Markdown file named by its title', async () => {
    threads = [entry('sess_1', 'Audit the journal', 2_000)]
    URL.createObjectURL = vi.fn(() => 'blob:md')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    mountWithSidebar(talk({ session: liveChat }))
    openMenu(within(chatRow('Audit the journal')).getByRole('button', { name: 'Epic actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export as Markdown' }))
    await vi.waitFor(() => expect(click).toHaveBeenCalledOnce())
    expect(threadExport).toHaveBeenCalledWith({ threadId: 'sess_1' })
    const link = click.mock.contexts[0] as HTMLAnchorElement
    expect(link.download).toBe('Audit the journal.md')
    expect(link.href).toBe('blob:md')
    click.mockRestore()
  })

  it('has one header row, naming the chat in front with no switcher', () => {
    mount(talk({ session: liveChat }))
    expect([...document.querySelectorAll('header')].filter(shown)).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Thread' })).toBeNull()
  })

  it('opens the panel toggle at the Notes while no drive is up, counting the open ones', () => {
    mount(talk({ session: liveChat }))
    const toggle = screen.getByRole('button', { name: /^Show the panel/ })
    expect(toggle.textContent).toContain('1')
    fireEvent.click(toggle)
    expect(document.querySelector('[data-panel]')?.textContent).toContain('Notes')
    expect(drivePage()).toBeNull()
  })

  it('starts the project test drive from the topbar, and goes back to it from there', () => {
    const { rerender } = mount(talk({ session: liveChat }))
    fireEvent.click(screen.getByRole('button', { name: 'Test drive' }))
    expect(testDrive).toHaveBeenCalledWith({ projectId: 'proj_1', action: 'start', threadId: 'sess_1' })
    rerender()

    // the drive takes the page from the chat
    expect(onDrive()).toBe(true)
    expect(shown(chatInFront()!)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    // once it is up, the topbar's button is the way back to it
    expect(screen.queryByRole('button', { name: 'Test drive' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Back to the drive' })).toBeTruthy()
  })

  it('names the holder on a disabled topbar Test drive while another drive has the slot', () => {
    slot = { ...LIVE, projectDrive: undefined, projectId: undefined, holderLabel: 'a test drive of feature/streaks' }
    mount(talk({ session: liveChat }))
    const button = screen.getByRole('button', { name: 'Test drive' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.title).toBe('A test drive of feature/streaks is running')
  })
})

/**
 * An epic's page rests on its features
 * (an-epic-s-page-lists-its-features decisions 2, 4, 5, 11, 14). The window's
 * width is the browser's boundary: happy-dom lays nothing out, so a test says
 * how wide the page is.
 */
describe('the Features panel on an epic’s page', () => {
  let width = 1_400
  const tabs = () => within(panel()!).queryAllByRole('tab').map((t) => t.textContent)
  const front = () => panel()?.querySelector('[role="tab"][aria-selected="true"], h2')?.textContent
  const toggle = () => screen.getByRole('button', { name: /^(Show|Hide) the panel/ })

  beforeEach(() => {
    width = 1_400
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
    localStorage.clear()
    threads = [entry('sess_1', 'Notes Sync', 2_000), entry('sess_2', 'Dark Mode', 1_000)]
    featureRows = [
      { ...listItem({ id: 'f1', slug: 'sync-engine' }), title: 'Sync engine', chatId: 'sess_1' },
      { ...listItem({ id: 'f2', slug: 'dark-theme', status: 'shipped' }), title: 'Dark theme', chatId: 'sess_2' },
    ]
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('is open on arriving, listing that epic’s features beside Notes', () => {
    mount()
    expect(tabs()).toEqual(['Features', 'Notes1'])
    expect(panel()!.textContent).toContain('Sync engine')
    expect(panel()!.textContent).not.toContain('Dark theme')
  })

  it('follows you to another epic, a completed one included', () => {
    threads = [threads[0]!, { ...threads[1]!, closedAt: 3_000 }]
    window.history.replaceState(null, '', '/?thread=sess_2')
    mount()
    expect(chatInFront()?.dataset.thread).toBe('sess_2')
    expect(panel()!.textContent).toContain('Dark theme')
  })

  it('stays closed on every epic once closed, until it is opened again', () => {
    mount()
    fireEvent.click(toggle())
    expect(panel()).toBeNull()
    cleanup()
    mount()
    expect(panel()).toBeNull()
    expect(toggle().textContent).toContain('1')
    fireEvent.click(toggle())
    expect(front()).toBe('Features')
    expect(toggle().textContent).not.toContain('1')
    cleanup()
    mount()
    expect(front()).toBe('Features')
  })

  it('starts closed in a window too narrow for it, and a close there is not remembered', () => {
    width = 800
    mount()
    expect(panel()).toBeNull()
    fireEvent.click(toggle())
    expect(front()).toBe('Features')
    fireEvent.click(toggle())
    expect(panel()).toBeNull()
    cleanup()
    width = 1_400
    mount()
    expect(front()).toBe('Features')
  })

  it('opens the chat asked for on arrival over the home the landing opened (a-finished-epic-shows-on-the-project-rail)', () => {
    const { rerender } = mount(undefined, { homeRequest: true })
    expect(chatInFront()?.dataset.thread).not.toBe('sess_2')
    rerender({ homeRequest: false, threadRequest: 'sess_2' })
    expect(chatInFront()?.dataset.thread).toBe('sess_2')
  })

  it('does not follow you over the next epic’s chat in a narrow window', () => {
    width = 800
    const { rerender } = mount()
    fireEvent.click(toggle())
    expect(front()).toBe('Features')
    rerender({ threadRequest: 'sess_2' })
    expect(chatInFront()?.dataset.thread).toBe('sess_2')
    expect(panel()).toBeNull()
  })

  it('comes back after a test drive, whose own close is not a close of the panel', () => {
    const { rerender } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Test drive' }))
    rerender()
    expect(onDrive()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    expect(front()).toBe('Features')
  })

  it('is not on a New chat, which is no epic yet', () => {
    threads = [{ ...entry('sess_1', 'New chat', 2_000), epicNamed: false }]
    featureRows = []
    mount()
    expect(panel()).toBeNull()
  })

  it('is a line of the phone’s "…", opening the list full screen', async () => {
    atWidth(true)
    mount()
    expect(screen.queryByText('Sync engine')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const line = screen.getByRole('button', { name: /^Features/ })
    expect(line.textContent).toContain('1 in progress')
    fireEvent.click(line)
    expect(screen.getByRole('link', { name: /Sync engine/ })).toBeTruthy()
    expect(shown(chatInFront()!)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Back to the chat' }))
    await waitFor(() => expect(screen.queryByText('Sync engine')).toBeNull())
    expect(shown(chatInFront()!)).toBe(true)
  })

  it('is one Back step on the phone, and is there again on coming back from a feature', async () => {
    atWidth(true)
    const stepBack = () =>
      act(async () => {
        window.history.back()
        await new Promise((done) => setTimeout(done, 20))
      })
    const listed = () => screen.queryByRole('link', { name: /Sync engine/ })
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(screen.getByRole('button', { name: /^Features/ }))
    await waitFor(() => expect(window.history.state?.list).toBe('sess_1'))
    // A feature opened from the list takes the page; Back brings the list, then the chat.
    cleanup()
    window.history.pushState({ runcastle: true }, '', '/p/proj_1/f/sync-engine')
    await stepBack()
    mount()
    expect(listed()).toBeTruthy()
    await stepBack()
    expect(listed()).toBeNull()
    expect(shown(chatInFront()!)).toBe(true)
  })
})

// drive-scenarios decision 7: a project drive lists every scenario with no
// "This feature" section, and its main click is the blank app.
describe('scenarios on a project drive', () => {
  // A project that has started: one with no chat opens on Start the project, with no drive door.
  beforeEach(() => {
    threads = [entry('sess_started', 'Started', Date.now())]
  })

  const SCENARIOS: ScenarioEntry[] = [
    { file: '.runcastle/scenarios/smoke.ts', name: 'Smoke', own: false, hasCall: false },
    { file: '.runcastle/scenarios/review/feature-at-review.ts', name: 'Feature at review', group: 'Review', own: true, hasCall: false },
    { file: '.runcastle/scenarios/auth/signed-out.ts', name: 'Signed out', group: 'Auth', own: false, hasCall: false },
  ]

  it('starts on the blank app from the main click', () => {
    scenarios = { runnerConfigured: true, scenarios: SCENARIOS }
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Test drive' }))
    expect(testDrive).toHaveBeenCalledWith({ projectId: 'proj_1', action: 'start', threadId: 'sess_started' })
  })

  it('lists every scenario by group, Blank app last, and starts on the one picked', () => {
    scenarios = { runnerConfigured: true, scenarios: SCENARIOS }
    mount()
    expect(openList(screen.getByRole('button', { name: 'Choose a scenario' }))).toEqual([
      'Signed out',
      'Feature at review',
      'Smoke',
      'Blank app',
    ])
    expect(screen.getByRole('listbox').textContent).not.toContain('This feature')
    fireEvent.click(screen.getByRole('option', { name: /Feature at review/ }))
    expect(testDrive).toHaveBeenCalledWith({
      projectId: 'proj_1',
      action: 'start',
      scenario: '.runcastle/scenarios/review/feature-at-review.ts',
      // From an epic's page the drive runs the epic's branch (an-epic-has-its-own-branch decision 12).
      threadId: 'sess_started',
    })
  })

  it('offers only Blank app with no scenario runner set', () => {
    scenarios = { runnerConfigured: false, scenarios: SCENARIOS }
    mount()
    expect(openList(screen.getByRole('button', { name: 'Choose a scenario' }))).toEqual(['Blank app'])
  })

  it('carries the scenario control in the running drive, which runs the one picked without a restart', () => {
    scenarios = { runnerConfigured: true, scenarios: SCENARIOS }
    slot = LIVE
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    openList(within(drivePage()!).getByRole('button', { name: /Blank app/ }))
    fireEvent.click(screen.getByRole('option', { name: /Smoke/ }))

    expect(runScenario).toHaveBeenCalledWith({ projectId: 'proj_1', file: '.runcastle/scenarios/smoke.ts' })
    expect(testDrive).not.toHaveBeenCalled()
  })
})

describe('the project drive’s Scenarios worker (drive-chats-become-workers decision 2)', () => {
  beforeEach(() => {
    threads = [entry('sess_started', 'Started', Date.now())]
    projectWorkers = [
      {
        id: 'sess_scn',
        featureId: null,
        projectId: 'proj_1',
        label: 'Scenarios',
        purpose: 'Writes and fixes this drive’s scenarios',
        kind: 'scenario',
        goal: null,
        doneWhen: null,
        model: 'claude-opus-5-5',
        runtime: 'claude-code',
        startedBy: 'human',
        status: 'handed-back',
        failure: null,
        folder: null,
        branch: null,
        featureBranch: 'main',
        previewPort: null,
        devServer: false,
        handbackSummary: 'Wrote the signed-out scenario.',
        handbackCommits: ['a1b2c3d Signed-out scenario'],
        handbackFiles: ['.runcastle/scenarios/signed-out.ts'],
        outcome: null,
        outcomeNote: null,
        tokens: null,
        reviewMode: null,
        reviewVerify: null,
        createdAt: 1_000,
        updatedAt: 2_000,
        previewPath: null,
        passPort: 4514,
        heldBy: null,
        placement: null,
        need: null,
        turnRunning: false,
        limitUntil: null,
      },
    ]
  })

  it('lists with the project’s chats as a worker row with its status, and opens as a worker’s chat', () => {
    mountWithSidebar()
    const row = within(sidebar()).getByTitle(/^Scenarios — /)
    expect(row.textContent).toContain('Handed back')
    fireEvent.click(row)
    expect(screen.getByRole('region', { name: 'Worker' }).dataset.thread).toBe('sess_scn')
    expect(chatName()).toBe('Scenarios')
    // Never also listed as one of the Orchestrator's chats.
    expect(orchestratorChats()).not.toContain('Scenarios')
  })

  it('docks its chat in the column when New scenario on the project drive opens it', () => {
    scenarios = { runnerConfigured: true, scenarios: [] }
    slot = LIVE
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the drive' }))
    openList(within(drivePage()!).getByRole('button', { name: /Blank app/ }))
    fireEvent.click(screen.getByRole('option', { name: 'New scenario' }))
    expect(openScenarioChat).toHaveBeenCalledWith({ projectId: 'proj_1' })
    expect(screen.getByRole('region', { name: 'Worker' }).dataset.thread).toBe('sess_scn')
  })
})

describe('the titlebar drive pill', () => {
  it('brings a live drive to the front', () => {
    slot = LIVE
    mount(talk(), { driveRequest: 1 })
    expect(onDrive()).toBe(true)
    expect(runScenario).not.toHaveBeenCalled()
    expect(testDrive).not.toHaveBeenCalled()
  })
})

