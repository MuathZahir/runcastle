import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { CatchUpMerge, ThreadEntry } from '@runcastle/core'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { writeDraft } from '../src/lib/drafts'
import { newChatDraftKey } from '../src/lib/new-door'
import { applyStoredTheme, THEME_STORAGE_KEY } from '../src/lib/theme'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, withShell } from '../../../.runcastle/preview/shell-fakes'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'
import { now } from './epics-hold-work-data'
import { LONE, withLone } from './lone-features-data'
import { busyNotes } from './orchestrator-data'

/**
 * One lasting orchestrator chat: the sidebar's box and the orchestrator's
 * screen, the real app on sample data. The branch menu works; everything else
 * that writes is refused, and links go nowhere.
 *
 * States: ?state=empty | talk | working | branch | elsewhere | unsent | ended | phone-list | phone-chat.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const params = new URLSearchParams(location.search)
const FRAMED = params.get('frame') === 'phone'
const PAGE_PATH = location.pathname
// AppAt clears storage as it mounts: read the theme first, put it back after.
const savedTheme = localStorage.getItem(THEME_STORAGE_KEY)

type StateKey = 'empty' | 'talk' | 'working' | 'branch' | 'elsewhere' | 'unsent' | 'ended' | 'phone-list' | 'phone-chat'
const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'empty', label: 'Nothing said yet', hint: 'Today’s home, until the first message.' },
  { key: 'talk', label: 'A conversation', hint: 'Replies link the work they start.' },
  { key: 'working', label: 'Working', hint: 'The box says so from anywhere.' },
  { key: 'branch', label: 'Needs a branch', hint: 'Answer, or pick in the top bar.' },
  { key: 'elsewhere', label: 'Waiting, from an epic', hint: 'The box has a dot and says why.' },
  { key: 'unsent', label: 'Words not sent', hint: 'The box shows what you left.' },
  { key: 'ended', label: 'An old New chat', hint: 'Readable, but closed.' },
  { key: 'phone-list', label: 'Phone: list', hint: 'The box on the phone’s list.' },
  { key: 'phone-chat', label: 'Phone: chat', hint: '“…”: branch and Overview.' },
]

const MIN = 60_000
const HOUR = 60 * MIN
const CHAT = 'chat_orchestrator'
const OLD = 'chat_old'
const EPIC = 'chat_3'
const IDLE = { items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], questions: [], process: 'stopped', cursor: -1 }
const MODELS = { runtime: 'claude-code', models: [{ id: 'claude-opus-5-6', label: 'Opus 5.6' }], current: 'claude-opus-5-6' }

const merge = (id: number, title: string, ago: number, got: string): CatchUpMerge =>
  ({
    eventId: id,
    projectId: PROJECT_ID,
    projectName: 'runcastle',
    featureId: `merged_${id}`,
    slug: title.toLowerCase().replace(/ /g, '-'),
    title,
    at: now - ago,
    sha: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
    base: 'main',
    summary: { got, worthKnowing: [], leftUndone: [] },
    decidedWithoutYou: [],
  }) as unknown as CatchUpMerge

const MERGED = [
  merge(1, 'Export all notes', 2 * HOUR, 'A button on the Notes page saves every note as one Markdown file.'),
  merge(2, 'Keyboard shortcuts page', 7 * HOUR, 'Settings lists every shortcut.'),
]

const typo = LONE.typo
const copy = LONE.copy

type Line = Record<string, unknown>
const said = (id: string, text: string, ago: number): Line => ({ at: now - ago, type: 'prompt', id, text, source: 'human' })
const turn = (id: string, text: string, ago: number, more: Line[] = [], end = true): Line[] => [
  { at: now - ago, type: 'turn_started' },
  ...more.map((l) => ({ at: now - ago + 20_000, ...l })),
  ...(text ? [{ at: now - ago + 40_000, type: 'agent_text', messageId: id, text }] : []),
  ...(end ? [{ at: now - ago + 41_000, type: 'turn_ended', reason: 'end_turn' }] : []),
]

const TALK: Line[] = [
  said('p1', 'Why does the drive take so long to start on this project?', 26 * HOUR),
  ...turn(
    'm1',
    'It reinstalls every package on each start, which takes about 40 seconds of the 55. The setup command is `bun install --force`; without `--force` it would take 2.\n\nWant me to start a quick feature that drops the flag?',
    26 * HOUR,
  ),
  said('p2', 'Yes. Also the settings page says "Recieve notifications", fix that, and let that one merge itself.', 25 * HOUR),
  ...turn(
    'm2',
    `Both are started:\n\n- [Drive start timeout is too short](feature:${LONE.timeout.slug}) drops the flag, and you try it before it merges.\n- [${typo.title}](feature:${typo.slug}) merges itself once its checks and review pass.`,
    25 * HOUR,
  ),
  said('p3', 'Search in the sidebar should also match slugs. And bigger: I want people to be able to share a project, invite someone by email, give them a role.', 3 * HOUR),
  ...turn(
    'm3',
    `- Search on slugs fits [Sidebar Cut](epic:${EPIC}), which is reworking those rows, so I sent it there in your words.\n- Sharing is its own epic: [Shared Projects](epic:chat_4). It will ask you what a role can do before it cuts any features.`,
    3 * HOUR,
  ),
  said('p4', 'How is billing going?', 12 * MIN),
  ...turn(
    'm4',
    '[Billing Export](epic:chat_5) is quiet: nothing in progress, two features parked. On Monday you parked them until you have chosen between Stripe and Paddle.',
    12 * MIN,
  ),
]

const ASKED = 'Add a copy link button to feature rows.'
const BRANCH: Line[] = [
  said('p1', ASKED, 2 * MIN),
  ...turn('m1', 'That is one small change, so I will start it as a quick feature. First I need the branch it starts from.', 2 * MIN, [
    {
      type: 'question_pushed',
      id: 'q1',
      title: 'Pick a branch',
      question: 'Which branch should new work start from and merge back to?',
      context:
        'This project has no branch settled yet. Its main line is `main`, and your checkout is on `dev`. I would take `dev`, since that is where you are working. You can change it later in the bar above.',
      pick: { answer: 'dev' },
      options: [
        { label: 'dev', description: 'The branch your checkout is on' },
        { label: 'main', description: 'The main line' },
      ],
    },
  ]),
]

/** What a pick lets go: the question is answered and the waiting work starts. */
const picked = (branch: string): Line[] => {
  const at = Date.now()
  return [
    { at, type: 'question_answered', id: 'q1', answer: { kind: 'words', text: branch } },
    { at, type: 'turn_started' },
    { at, type: 'agent_text', messageId: 'm2', text: `Started: [${copy.title}](feature:${copy.slug}), from \`${branch}\`. You try it before it merges.` },
    { at, type: 'turn_ended', reason: 'end_turn' },
  ]
}

const WORKING: Line[] = [
  ...TALK,
  said('p5', 'What did we decide about offline mode?', 40_000),
  ...turn('m5', '', 35_000, [{ type: 'tool', call: { id: 't1', title: 'Read docs/adr/0014-offline-mode.md', kind: 'read', status: 'in_progress' } }], false),
]

const OLD_LOG: Line[] = [
  said('p1', 'Could the rail remember its width per project?', 9 * 24 * HOUR),
  ...turn('m1', 'That fits **Epic Rail Polish**, which is tuning the rail.', 9 * 24 * HOUR),
]

const EPIC_LOG: Line[] = [
  said('p1', 'Rows need less in them. Which features are left?', 40 * MIN),
  ...turn(
    'm1',
    'Two. **Epics hold their own work** is being built now. **Close and delete epics** starts after it, since both change the same rows.',
    40 * MIN,
  ),
]

const numbered = (log: Line[]) => log.map((l, i) => ({ i, ...l }))

function fakes(state: StateKey): TrpcFakes {
  const p = withLone('many')
  const owes = state === 'branch' || state === 'elsewhere'
  let owesBranch = owes
  // The chat's own work, as the chat tells it: the typo fix is under way, and the copy link is not asked for yet.
  const features = () => p.features
    .filter((f) => f.id !== copy.id || !owesBranch)
    .map((f) => f.id === copy.id && owes ? { ...f, working: true, createdAt: Date.now() } : (f.id === typo.id ? { ...f, status: 'active' as const, upNext: false, working: true, createdAt: now - 25 * HOUR } : f))
  const need = { why: 'Pick a branch', since: now - MIN, threadId: CHAT, by: 'agent' as const, ...(state === 'branch' ? { seen: true } : {}) }
  const orchestrator = (): ThreadEntry => ({
    id: CHAT,
    title: 'Orchestrator',
    role: 'project',
    orchestrator: true,
    state: state === 'working' ? 'working' : owesBranch ? 'waiting' : 'idle',
    createdAt: now - 26 * HOUR,
    updatedAt: now - 12 * MIN,
    lastHumanAt: now - 12 * MIN,
    runtime: 'claude-code',
    need: owesBranch ? need : null,
  })
  const old: ThreadEntry = {
    id: OLD,
    title: 'Could the rail remember its width',
    role: 'project',
    state: 'idle',
    createdAt: now - 9 * 24 * HOUR,
    updatedAt: now - 9 * 24 * HOUR,
    closedAt: now - 24 * HOUR,
    runtime: 'claude-code',
    need: null,
  }
  const chats = () => [...(state === 'empty' ? [] : [orchestrator()]), ...(state === 'ended' ? [old] : []), ...p.chats]
  let log = state === 'branch' || state === 'elsewhere' ? BRANCH : state === 'working' ? WORKING : TALK
  let branch: string | null = owes ? null : 'main'
  return withShell({
    project: {
      catchUp: () => (state === 'branch' ? [] : MERGED),
      newWorkBranch: () => ({ value: branch, stored: branch, detected: 'main', checkout: 'dev', branches: ['main', 'dev', 'release/2.4'], remoteBranches: ['origin/next'] }),
      fetchBranches: () => null,
      chooseNewWorkBranch: (input: unknown) => {
        branch = (input as { branch: string }).branch
        if (owesBranch) {
          owesBranch = false
          log = [...log, ...picked(branch)]
        }
        return { branch }
      },
    } as unknown as NonNullable<TrpcFakes['project']>,
    settings: { get: () => ({}) } as unknown as NonNullable<TrpcFakes['settings']>,
    feature: { list: features, driveInfo: () => null },
    projectNotes: { list: () => busyNotes, openCount: () => busyNotes.filter((n) => n.status === 'open').length },
    thread: {
      view: () => IDLE,
      models: () => MODELS,
      list: chats,
      events: (input: unknown) => {
        const id = (input as { threadId: string }).threadId
        return { events: id === CHAT ? numbered(log) : id === OLD ? numbered(OLD_LOG) : id === EPIC ? numbered(EPIC_LOG) : [] }
      },
    } as unknown as NonNullable<TrpcFakes['thread']>,
  } as unknown as TrpcFakes)
}

const chatPath = (id: string) => `/p/${PROJECT_ID}/chat?thread=${id}`
const PATHS: Record<StateKey, string> = {
  empty: `/p/${PROJECT_ID}/chat`,
  talk: chatPath(CHAT),
  working: chatPath(CHAT),
  branch: chatPath(CHAT),
  elsewhere: chatPath(EPIC),
  unsent: chatPath(EPIC),
  ended: chatPath(OLD),
  'phone-list': `/p/${PROJECT_ID}`,
  'phone-chat': chatPath(CHAT),
}

function Preview({ state }: { state: StateKey }) {
  const [queryClient] = useState(
    () => new QueryClient({ mutationCache: new MutationCache(), defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes(state))) }))
  useEffect(() => {
    if (savedTheme) localStorage.setItem(THEME_STORAGE_KEY, savedTheme)
    if (state === 'unsent') writeDraft(newChatDraftKey(PROJECT_ID), 'Export the feed as CSV, with dates', true)
    // The address is the page's own again once the app has read it.
    const t = setTimeout(() => window.history.replaceState(null, '', `${PAGE_PATH}?${params}`), 1200)
    return () => clearTimeout(t)
  }, [state])
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <AppAt path={PATHS[state]} />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

const asked = (): StateKey => STATES.find((s) => s.key === params.get('state'))?.key ?? 'talk'

function Page() {
  const [state, setState] = useState<StateKey>(asked)
  useDesignReport(state)
  const pick = (k: StateKey) => {
    setState(k)
    params.set('state', k)
    window.history.replaceState(null, '', `${PAGE_PATH}?${params}`)
  }
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar states={STATES} state={state} onPick={pick} hint={STATES.find((s) => s.key === state)!.hint} />
      <style>{'[data-preview-app] > div { height: 100% !important }'}</style>
      {state.startsWith('phone') ? (
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] place-items-center overflow-auto bg-canvas p-6">
          <iframe
            key={state}
            title="On a phone"
            src={`${PAGE_PATH}?frame=phone&state=${state}`}
            className="h-[844px] max-h-full w-[390px] shrink-0 rounded-[28px] border border-border-strong bg-surface shadow-popover"
          />
        </div>
      ) : (
        <div data-preview-app="" className="relative min-h-0 flex-1">
          <Preview key={state} state={state} />
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>{FRAMED ? <Preview state={asked()} /> : <Page />}</TooltipProvider>
  </StrictMode>,
)
