import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { GlossaryProvider } from '../src/components/GlossaryDialog'
import { applyStoredTheme } from '../src/lib/theme'
import { foldThread, type QuestionAnswer, type ThreadEvent } from '../src/lib/chat-thread'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import { questionAnswerText, type ThreadEventBody } from '@runcastle/core'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { installClipEventSource, pushSignals } from './clip-questions-stream'
import {
  FOLLOW_UPS,
  LEAD,
  MODELS,
  OPENING,
  PDF,
  PROJECT_NAME,
  QUESTIONS,
  REPO_PATH,
  SHARED,
  TIMELINE,
  WORKERS,
  features,
  leadChat,
  pdfFull,
  type Beat,
} from './clip-questions-data'

/**
 * The page the questions clip is filmed on (scripts/social-studio): the whole
 * app, on inkwell's sample data, with "Notes export to PDF" open and its agent
 * at work. Nothing moves until `window.__clip.start()`; then the agent's log
 * grows on the timeline in clip-questions-data.ts, each line pushed to the app
 * over its own live stream, so the app's own fold draws the work, the
 * questions, the answered lines and the end. Answering in the questions sheet
 * calls the app's real mutation, which this page's fake accepts and logs as the
 * server would. Every wait is a `setTimeout`, so the recorder's stopped clock
 * drives it frame by frame. Works at desktop size (filmed at 1280x720) and in the phone
 * layout (430x640) alike.
 *
 * On desktop the app hands the focus back to the message box after an answer,
 * and a question that arrives while the box has the focus waits in a pill
 * instead of sliding in. The clip never meets that: another question is always
 * waiting when it answers, so the sheet stays up until the last one. The phone never focuses
 * the box. The clip itself (scripts/social-studio/clips/questions.mjs) plays
 * the whole story both ways, and stops if a step never shows.
 *
 *   window.__clip.start()   starts the story (once)
 *   window.__clip.done      true once the closing line is on screen
 *   window.__clip.finished  a promise of the same
 *   window.__clip.ready     true once the chat is drawn
 */

applyStoredTheme()
installClipEventSource()
document.addEventListener(
  'click',
  (e) => {
    if ((e.target as Element | null)?.closest?.('a[href]')) e.preventDefault()
  },
  true,
)

type Project = RouterOutputs['project']['list'][number]
const inkwell = { ...project, name: PROJECT_NAME, repoPath: REPO_PATH, devCommand: 'bun run dev' } as Project

// ---------------------------------------------------------------------------
// The lead's log, which grows.

const opened = Date.now()
const log: ThreadEvent[] = OPENING.map(([ago, body], i) => ({ ...body, i, at: opened - ago }) as ThreadEvent)
let ids = 0

/** Log one line, as the server does, and push the signals its write sends. */
function append(body: ThreadEventBody): void {
  const n = ++ids
  const filled =
    body.type === 'tool'
      ? { ...body, call: { ...body.call, id: body.call.id || `clip_c${n}` } }
      : body.type === 'agent_text'
        ? { ...body, messageId: body.messageId || `clip_m${n}` }
        : body
  log.push({ ...filled, i: log.length, at: Date.now() } as ThreadEvent)
  pushSignals({ kind: 'thread', threadId: LEAD }, { kind: 'turn', sessionId: LEAD, projectId: PROJECT_ID, featureId: PDF.id })
}

/** The log folded as the app folds it: its state and its questions. */
const folded = () => foldThread(log, null)

/** The feature's need while questions are open, as the server reads it (threads/read.ts `questionsNeed`). */
function pdfNeed(): FeatureListItem['need'] {
  const open = folded().questions.filter((q) => !q.answer)
  if (open.length === 0) return null
  return {
    why: open.length === 1 ? '1 question' : `${open.length} questions`,
    since: Math.max(...open.map((q) => q.at)),
    threadId: LEAD,
    by: 'agent',
    quiet: true,
    // Its chat is on screen.
    seen: true,
  }
}

const working = () => folded().state === 'working'
const rows = () => features({ working: working(), need: pdfNeed() })
const pdfRow = () => rows().find((f) => f.id === PDF.id)!

// ---------------------------------------------------------------------------
// The story.

let finale = false
const pending: ReturnType<typeof setTimeout>[] = []

function play(beats: readonly Beat[]): void {
  for (const beat of beats) pending.push(setTimeout(() => append(beat.event), beat.at))
}

/** The last open question was answered: drop the work still to come and play the finish. */
function finish(): void {
  if (finale) return
  finale = true
  for (const t of pending.splice(0)) clearTimeout(t)
  // A command still running finishes, as its dropped `ran` row would have said.
  const status = new Map<string, string>()
  for (const e of log) if (e.type === 'tool' && e.call.status) status.set(e.call.id, e.call.status)
  for (const [id, s] of status) if (s === 'in_progress' || s === 'pending') append({ type: 'tool', call: { id, status: 'completed' } })
  play(TIMELINE.filter((b) => b.from === 'answers'))
}

const deliveryText = (id: string, answer: QuestionAnswer): string => {
  const q = QUESTIONS.find((x) => x.id === id)!
  const said = answer.kind === 'pick' ? `go with your recommendation ("${q.pick.answer}").` : `${questionAnswerText(q, answer)}.`
  return `Answer to your question ${q.id} ("${q.title}"): ${said}`
}

/** `thread.answerQuestion`, as the server's (services/questions.ts): the answered line, then the answer told to the running turn. */
function answerQuestion(input: unknown): { changed: boolean; delivered: boolean } {
  const { questionId, answer } = input as { questionId: string; answer: QuestionAnswer }
  const before = folded().questions.find((q) => q.id === questionId)
  if (!before) throw new Error('that question is gone')
  // The first answer to a question brings the ones that follow from it.
  if (!before.answer) for (const next of FOLLOW_UPS) if (next.after === questionId) pending.push(setTimeout(() => append(next.event), next.at))
  setTimeout(() => {
    append({ type: 'question_answered', id: questionId, answer, ...(before.answer ? { changed: true } : {}) })
    append({
      type: 'prompt',
      id: `p_${questionId}`,
      text: deliveryText(questionId, answer),
      source: 'human',
      display: { question: { id: questionId } },
      steered: true,
    })
    const all = folded().questions
    if (all.length === QUESTIONS.length && all.every((q) => q.answer)) finish()
  })
  return { changed: before.answer !== undefined, delivered: true }
}

const CLOSING = (TIMELINE.find((b) => b.from === 'answers' && b.event.type === 'agent_text')?.event as { text: string } | undefined)?.text ?? ''

let resolveDone: () => void = () => undefined
const clip = {
  started: false,
  ready: false,
  done: false,
  finished: new Promise<void>((r) => (resolveDone = r)),
  start(): void {
    if (clip.started) return
    clip.started = true
    play(TIMELINE.filter((b) => (b.from ?? 'start') === 'start'))
    watchForEnd()
  },
}
declare global {
  interface Window {
    __clip: typeof clip
  }
}
window.__clip = clip

/** On the page's own clock: the closing line is drawn once its first words are in the chat. */
function watchForEnd(): void {
  const words = CLOSING.slice(0, 40)
  const look = () => {
    const ended = finale
    if (ended && document.body.innerText.includes(words)) {
      clip.done = true
      resolveDone()
      return
    }
    setTimeout(look, 16)
  }
  look()
}

/** The chat is drawn once the agent's opening words are. */
const opening = (OPENING.find(([, b]) => b.type === 'agent_text')?.[1] as { text: string }).text.slice(0, 30)
const readyCheck = () => {
  if (document.body.innerText.includes(opening)) clip.ready = true
  else setTimeout(readyCheck, 50)
}
readyCheck()

// ---------------------------------------------------------------------------
// The app's reads, answered from the log.

const fakes: TrpcFakes = withShell({
  project: { list: () => [inkwell] },
  feature: {
    list: () => rows(),
    listRows: (input) => rows().filter((f) => (input as { ids: string[] }).ids.includes(f.id)),
    get: () => pdfFull(pdfRow()),
    readyDeclarations: () => [] as never,
    driveInfo: () => null,
    driveScenarios: () => ({ scenarios: [], runnerConfigured: false }) as never,
    sessions: () => [] as never,
    mergeDelta: () => ({ commits: 0, files: 0 }) as never,
    commitCount: () => ({ count: 0 }) as never,
  },
  worker: {
    listLive: () => WORKERS as never,
    list: (input) => WORKERS.filter((w) => w.featureId === (input as { featureId: string }).featureId) as never,
  },
  docs: { read: () => ({ content: '' }) },
  findings: {
    listByFeature: () =>
      ({ findings: [], openDefects: [], carriedFindings: [], summary: { found: 0, fixed: 0, open: 0, observations: 0 } }) as never,
  },
  notes: { list: () => [] as never, delivery: () => null as never },
  design: { status: () => ({ running: false }) as never },
  settings: { get: () => ({ fields: [] }) as never },
  thread: {
    list: (input) => {
      const i = input as { featureId?: string }
      if (i.featureId !== PDF.id) return [] as never
      const f = folded()
      return [leadChat(f.state, pdfNeed(), log.at(-1)!.at)] as never
    },
    events: (input) => {
      const after = (input as { after?: number }).after ?? -1
      return { events: log.filter((e) => e.i > after) } as never
    },
    models: () => MODELS as never,
    working: () =>
      [
        ...(working() ? [{ threadId: LEAD, role: 'lead', name: PDF.title, featureId: PDF.id, featureSlug: PDF.slug, featureTitle: PDF.title, projectId: PROJECT_ID, projectName: PROJECT_NAME, since: log.findLast((e) => e.type === 'turn_started')!.at }] : []),
        ...WORKERS.map((w) => ({ threadId: w.id, role: 'worker', name: w.label, featureId: SHARED.id, featureSlug: SHARED.slug, featureTitle: SHARED.title, projectId: PROJECT_ID, projectName: PROJECT_NAME, since: opened - 30 * 60_000 })),
      ] as never,
    seen: () => ({ ok: true }) as never,
    answerQuestion,
  },
  events: { list: () => [] as never },
} as TrpcFakes)

/** `AppAt` clears storage as it mounts; the sidebar's width is written straight after. */
const clearStorage = localStorage.clear.bind(localStorage)
localStorage.clear = () => {
  clearStorage()
  localStorage.setItem('runcastle.sidebar.w', '272')
}

function Root() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        mutationCache: new MutationCache(),
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes)) }))
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <GlossaryProvider>
              <AppAt path={`/p/${PROJECT_ID}/f/${PDF.slug}`} />
            </GlossaryProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

/** Put this page's address back once the app has read its own, so a reload comes back here. */
const previewAddress = location.pathname + location.search
setTimeout(() => window.history.replaceState(null, '', previewAddress), 1000)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
