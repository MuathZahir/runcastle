import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { RoutePiece, RouteResult, ThreadEntry } from '@runcastle/core'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { cx } from '../src/ui'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, withShell } from '../../../.runcastle/preview/shell-fakes'
import { now } from './epics-hold-work-data'
import { withLone } from './lone-features-data'

/**
 * New work finds its own home, built: the real app on sample data, to check
 * against the approved designs (`lone-features.html`, `routing-reply.html`).
 * A New chat with its routing card docked; Route answers as the server will,
 * and the app lands where the work went. Writes other than Route are refused.
 */

applyStoredTheme()
installSilentEventSource()

const PREVIEW_ADDRESS = location.pathname + location.search
const asked = new URLSearchParams(location.search).get('sample')

const P = withLone('mixed')
// chat_1 Agent Status Display, chat_2 Worker Handoff Visibility, chat_3 Sidebar Cut, chat_4 Onboarding Tour, chat_6 Epic Rail Polish.
const NEW_CHAT = 'chat_new'

const piece = (p: Partial<RoutePiece> & Pick<RoutePiece, 'id' | 'title' | 'words' | 'home'>): RoutePiece => ({
  why: '',
  brief: p.words,
  oneLiner: p.title,
  epicName: p.title,
  ...p,
})

const SLUGS = piece({
  id: 'slugs',
  title: 'Sidebar search matches slugs',
  why: 'Sidebar Cut is reworking the rows search looks through.',
  words: 'The sidebar search should also match feature slugs, not just titles. I keep typing the branch name and getting nothing.',
  brief: '## Purpose\n\nSidebar search also matches a feature’s slug and branch name, not just its title. Same ranking: a title match still comes first.',
  epicName: 'Sidebar Search',
  home: { kind: 'epic', chatId: 'chat_3' },
})
const TYPOS = piece({
  id: 'typos',
  title: 'Fix the settings typos',
  why: 'One small change, and no open epic is about settings.',
  words: 'Settings page has typos: "Recieve notifications" and "Seperate worktrees".',
  brief: 'Fix "Recieve notifications" and "Seperate worktrees" on the settings page. Nothing else on the page changes.',
  epicName: 'Settings Copy',
  home: { kind: 'quick' },
})
const SHARED = piece({
  id: 'shared',
  title: 'Shared projects',
  why: 'Invites, roles, and who is where each need their own work. No open epic covers it.',
  words: 'Let people work on one project together: invite someone by email, give them a role (can drive, can only read), and show who is in which chat.',
  epicName: 'Shared Projects',
  home: { kind: 'new' },
})
const NOTES: RoutePiece[] = [
  piece({ id: 'n1', title: 'Header says “Working” with no name', words: 'header just says Working while a worker runs — which one??', why: 'Agent Status Display is settling what the header says.', home: { kind: 'epic', chatId: 'chat_1' } }),
  piece({ id: 'n2', title: 'Handoff summary cut off', words: 'worker handoff summary gets cut off after 2 lines on the card, can’t read the end', why: 'Worker Handoff Visibility owns the handoff card.', home: { kind: 'epic', chatId: 'chat_2' } }),
  piece({ id: 'n3', title: 'Tour skips the drive step', words: 'onboarding tour never shows the test drive, new people won’t find it', why: 'Onboarding Tour is choosing the tour’s steps.', home: { kind: 'epic', chatId: 'chat_4' } }),
  piece({ id: 'n4', title: 'Rail colours too close', words: 'violet and blue epics look the same on the rail in dark mode', why: 'Epic Rail Polish is tuning the rail’s colours.', home: { kind: 'epic', chatId: 'chat_6' } }),
  piece({ id: 'n5', title: 'Copy link on note rows', words: 'want a copy link on note rows like features have', why: 'One small change, and no open epic is about notes.', home: { kind: 'quick' } }),
  piece({ id: 'n6', title: 'Test note', words: 'test from phone', why: 'A test of capture from the phone; nothing to build.', home: { kind: 'dismiss' } }),
]

type Sample = { key: string; label: string; chat: string; asked: string; reply: string; pieces: RoutePiece[]; notes?: boolean; result: RouteResult }

const SAMPLES: Sample[] = [
  {
    key: 'one',
    label: 'One piece → an epic',
    chat: 'Search should match slugs too',
    asked: SLUGS.words,
    reply: 'This fits **Sidebar Cut**, which is reworking the rows search looks through. Open the row to see what I’d send.',
    pieces: [SLUGS],
    result: { landing: { kind: 'chat', chatId: 'chat_3' }, notes: false, routed: [{ pieceId: 'slugs', title: SLUGS.title, home: SLUGS.home, chatId: 'chat_3' }] },
  },
  {
    key: 'quick',
    label: 'One piece → quick feature',
    chat: 'Fix the settings typos',
    asked: TYPOS.words,
    reply: 'That’s one small change, and no open epic is about settings: a quick feature.',
    pieces: [TYPOS],
    result: { landing: { kind: 'feature', featureId: 'lone_copy' }, notes: false, routed: [{ pieceId: 'typos', title: TYPOS.title, home: TYPOS.home, featureId: 'lone_copy' }] },
  },
  {
    key: 'split',
    label: 'Split three ways',
    chat: 'Search should match slugs too',
    asked: `${SLUGS.words}\n\nAlso: ${TYPOS.words}\n\nAnd bigger, for later: ${SHARED.words}`,
    reply: 'That’s three separate pieces of work, so I’d send each one somewhere different.',
    pieces: [SLUGS, TYPOS, SHARED],
    result: {
      landing: { kind: 'new' },
      notes: false,
      routed: [
        { pieceId: 'slugs', title: SLUGS.title, home: SLUGS.home, chatId: 'chat_3' },
        { pieceId: 'typos', title: TYPOS.title, home: TYPOS.home, featureId: 'lone_search' },
        { pieceId: 'shared', title: 'Shared Projects', home: { kind: 'new' }, chatId: 'chat_4' },
      ],
    },
  },
  {
    key: 'notes',
    label: 'Notes triage',
    chat: '6 open notes',
    asked: 'Triage my 6 open notes.',
    reply: 'Four notes fit open epics, one is a small change on its own, and one is a test from your phone.',
    pieces: NOTES,
    notes: true,
    result: {
      landing: { kind: 'new' },
      notes: true,
      routed: NOTES.map((n) => ({
        pieceId: n.id,
        title: n.title,
        home: n.home,
        ...(n.home.kind === 'epic' ? { chatId: n.home.chatId } : n.home.kind === 'quick' ? { featureId: 'lone_timeout' } : {}),
      })),
    },
  },
]

const MIN = 60_000
const IDLE = { items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }
const MODELS = { runtime: 'claude-code', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }], current: 'claude-opus-5-5' }

function fakes(s: Sample): TrpcFakes {
  let routed = false
  const newChat: ThreadEntry = {
    id: NEW_CHAT,
    title: s.chat,
    role: 'project',
    state: 'waiting',
    createdAt: now - 2 * MIN,
    updatedAt: now - MIN,
    runtime: 'claude-code',
    // An open card waits on the human (the server's routing need).
    need: { why: 'Where the work goes', since: now - MIN, threadId: NEW_CHAT, by: 'agent' },
  }
  const log = [
    { i: 0, at: now - 2 * MIN, type: 'prompt', id: 'p1', text: s.asked, source: 'human' },
    { i: 1, at: now - 2 * MIN, type: 'turn_started' },
    { i: 2, at: now - MIN, type: 'agent_text', messageId: 'm1', text: s.reply },
    { i: 3, at: now - MIN, type: 'routing_proposed', routingId: 'r1', pieces: s.pieces, notes: !!s.notes },
    { i: 4, at: now - MIN, type: 'turn_ended', reason: 'end_turn' },
  ]
  return withShell({
    feature: { list: () => P.features, driveInfo: () => null },
    thread: {
      view: () => IDLE,
      models: () => MODELS,
      list: () => (routed ? P.chats : [newChat, ...P.chats]),
      events: (input: unknown) => ({ events: (input as { threadId: string }).threadId === NEW_CHAT && !routed ? log : [] }),
      route: () => {
        routed = true
        return s.result
      },
    } as unknown as NonNullable<TrpcFakes['thread']>,
  })
}

function Preview({ sample }: { sample: Sample }) {
  const [queryClient] = useState(
    () => new QueryClient({ mutationCache: new MutationCache(), defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes(sample))) }))
  useEffect(() => {
    const restore = setTimeout(() => window.history.replaceState(null, '', PREVIEW_ADDRESS), 1000)
    return () => clearTimeout(restore)
  }, [])
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <AppAt path={`/p/${PROJECT_ID}/chat?thread=${NEW_CHAT}`} />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

function Page() {
  const [key, setKey] = useState(asked ?? SAMPLES[0]!.key)
  const [run, setRun] = useState(0)
  const theme = useTheme()
  const sample = SAMPLES.find((s) => s.key === key) ?? SAMPLES[0]!
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <div className="flex h-9 shrink-0 items-center gap-3 border-b border-border-subtle px-3 text-xs text-text-tertiary">
        <span>Sample</span>
        {SAMPLES.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => {
              setKey(s.key)
              setRun((n) => n + 1)
            }}
            className={cx('h-6 cursor-pointer rounded-md px-2', s.key === key ? 'card text-text' : 'hover:bg-surface-hover hover:text-text-secondary')}
          >
            {s.label}
          </button>
        ))}
        <button type="button" onClick={theme.toggle} className="ml-auto h-6 cursor-pointer rounded-md px-2 hover:bg-surface-hover hover:text-text-secondary">
          {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </div>
      <style>{'[data-preview-app] > div { height: 100% !important }'}</style>
      <div data-preview-app="" className="relative min-h-0 flex-1">
        <Preview key={`${sample.key}:${run}`} sample={sample} />
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <Page />
    </TooltipProvider>
  </StrictMode>,
)
