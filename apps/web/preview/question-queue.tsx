import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx } from '../src/ui'
import { THEME_STORAGE_KEY, applyStoredTheme, useTheme } from '../src/lib/theme'
import { designTweak, type WaitingQuestion } from '../src/components/QuestionQueue'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { ARRIVING, ELSEWHERE, EPIC_LONG, EPICS, FEATURES, SITE_FEATURE, WAITING, epicLog } from './question-queue-data'

/**
 * One queue for every waiting question (one-queue-for-every-waiting-question):
 * the real app on a busy project, six questions waiting across three feature
 * leads and an epic. The sidebar's line and G open the questions page, a full
 * page beside the sidebar (`/p/<id>/questions`; `/questions` from the projects
 * page); each answer is "sent" (the fake drops it from the waiting list) and
 * the next comes up.
 *
 * A chat's own questions open in the panel beside it, like the Design tab
 * (`chat`, `chat-panel`); on a phone, over the whole chat (`phone-chat`).
 *
 * States: ?state=sidebar | queue | arriving | clear | portfolio | portfolio-queue | phone | chat | chat-panel | phone-chat.
 * `&frame=1` is the phone frame's own inner page.
 */

applyStoredTheme()
installSilentEventSource()
document.addEventListener(
  'click',
  (e) => {
    if ((e.target as Element | null)?.closest?.('a[href]')) e.preventDefault()
  },
  true,
)

type StateKey = 'sidebar' | 'queue' | 'arriving' | 'clear' | 'portfolio' | 'portfolio-queue' | 'phone' | 'chat' | 'chat-panel' | 'phone-chat'
const CHAT_STATES: StateKey[] = ['chat', 'chat-panel', 'phone-chat']

const STATES: { key: StateKey; label: string; hint: string }[] = [
  { key: 'sidebar', label: 'Sidebar card', hint: 'Six questions wait across four chats. One line in the sidebar’s foot: the count and G. Click it, or press G anywhere outside a field. Tweaks moves it to the top to compare.' },
  { key: 'queue', label: 'Questions page', hint: 'One column at the chat’s width, with no page title. The bar of questions on top: one piece per question, a gap between chats. The answer box at the foot, where the message box sits in every chat, and the question right over it with the line that says where it came from. Tweaks moves the question to the top to compare.' },
  { key: 'arriving', label: 'A question arrives', hint: 'The invoices lead pushes a new question 2 s in: it joins the end of the bar, and the cursor stays where it is.' },
  { key: 'clear', label: 'All caught up', hint: 'Every question answered: what was sent, and Back (Esc) to where you were.' },
  { key: 'portfolio', label: 'Projects page', hint: 'The page of every open project: the same card over the project cards, counting the questions in all of them. Click it, or press G.' },
  { key: 'portfolio-queue', label: 'Questions, every project', hint: 'Opened from the projects page: the same page in place of the cards, across every open project, the line over each question naming its project too. Clicking it enters that project, on that chat.' },
  { key: 'phone', label: 'Phone', hint: 'At 390 px: the questions page fills the screen, with Back in its bar. Tap a choice, or type and send.' },
  { key: 'chat', label: 'Chat’s questions', hint: 'The questions are back over the message box, where they were, but shorter: at most about half the window, and a long question scrolls inside. Esc folds them into one line on the message box; Ctrl/⌘+↑ or a click brings them back.' },
  { key: 'chat-panel', label: 'The side panel instead', hint: 'The other way, kept to compare: the chat’s questions beside the chat, with no tabs and no title. Not what ships unless you pick it.' },
  { key: 'phone-chat', label: 'Phone chat', hint: 'On a phone the chat’s questions sit over the message box too, as they did.' },
]

const params = new URLSearchParams(location.search)
const inFrame = params.get('frame') === '1'
const asked = params.get('state') as StateKey | null
const entryAtTop = params.get('entry') === 'top'
designTweak.entryAtTop = entryAtTop
const questionAtTop = params.get('q') === 'top'
designTweak.questionAtTop = questionAtTop
designTweak.chatPanel = params.get('state') === 'chat-panel'
const initial: StateKey = STATES.some((s) => s.key === asked) ? asked! : 'sidebar'
const PAGE_PATH = location.pathname
// AppAt clears storage as it mounts: read the theme first, put it back after.
const savedTheme = localStorage.getItem(THEME_STORAGE_KEY)

/** Find an element once the app has drawn it. */
function whenThere<T extends Element>(find: () => T | null | undefined, then: (el: T) => void, tries = 60): void {
  const el = find()
  if (el) then(el)
  else if (tries > 0) setTimeout(() => whenThere(find, then, tries - 1), 100)
}

const IDLE = { items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }
const MODELS = { runtime: 'claude-code', models: [{ id: 'claude-opus-5-5', label: 'Opus 5.5' }], current: 'claude-opus-5-5' }

/** The epic's row in the sidebar. */
const epicRow = () => [...document.querySelectorAll<HTMLElement>('nav button, nav a, aside button, aside a')].find((b) => b.textContent?.trim().startsWith('Launch features'))

/** The chat's slim "2 questions for you" line. */
const questionsLine = () =>
  [...document.querySelectorAll<HTMLButtonElement>('section[data-thread-column] button')].find((b) => b.textContent?.includes('for you'))

const answerField = () => document.querySelector<HTMLTextAreaElement>('section[aria-label="Questions waiting"] textarea')

function pressEnter(field: HTMLTextAreaElement, times: number): void {
  if (times === 0) return
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  setTimeout(() => whenThere(answerField, (f) => pressEnter(f, times - 1), 10), 180)
}

function App({ state }: { state: StateKey }) {
  const [setup] = useState(() => {
    // As the server orders them: the chat waiting longest first.
    const inChat = CHAT_STATES.includes(state)
    const waiting: WaitingQuestion[] = [...ELSEWHERE, ...WAITING, ...(inChat ? [EPIC_LONG] : [])]
    const askedHere = waiting.filter((q) => q.threadId === 'epic_launch')
    // In the chat states the epic that asked is the newest chat, so the chat page opens it.
    const site = { ...project, id: 'proj_site', name: 'marketing-site', repoPath: '/home/you/code/marketing-site' }
    const fakes = withShell({
      project: { list: () => [{ ...project, name: 'notes-app' }, site] },
      feature: {
        list: () => FEATURES,
        driveInfo: () => null,
        overview: (input) => {
          const mine = (input as { projectId: string }).projectId === PROJECT_ID
          return { total: mine ? 9 : 3, shipped: mine ? 5 : 2, active: mine ? FEATURES : [SITE_FEATURE], chatsNeedYou: mine ? 1 : 0 }
        },
      },
      thread: {
        list: () => EPICS,
        ...({
          view: () => ({ ...IDLE, questions: askedHere }),
          page: () => ({ seed: null, events: epicLog(askedHere) }),
          events: () => ({ events: [] }),
          models: () => MODELS,
        } as unknown as Pick<NonNullable<TrpcFakes['thread']>, 'view' | 'page' | 'events' | 'models'>),
        waitingQuestions: (input) => {
          const { projectId } = (input ?? {}) as { projectId?: string }
          return waiting.filter((q) => !projectId || q.projectId === projectId)
        },
        answerQuestion: (input) => {
          const { questionId } = input as { questionId: string }
          const i = waiting.findIndex((q) => q.id === questionId)
          if (i >= 0) waiting.splice(i, 1)
          return { changed: false, delivered: true }
        },
      },
      projectNotes: { openCount: () => 0, list: () => [] },
    })
    const queryClient = new QueryClient({
      mutationCache: new MutationCache(),
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    })
    const client = trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', fakes)) })
    return { waiting, queryClient, client }
  })

  useEffect(() => {
    // React's dev mode runs this twice: only the run still mounted acts.
    let live = true
    const timers: number[] = []
    if (savedTheme) localStorage.setItem(THEME_STORAGE_KEY, savedTheme)
    // The app read its address as it mounted; now the page's own comes back.
    const own = `${PAGE_PATH}?state=${inFrame ? `${state}&frame=1` : state}${designTweak.entryAtTop ? '&entry=top' : ''}${designTweak.questionAtTop ? '&q=top' : ''}`
    timers.push(window.setTimeout(() => history.replaceState(null, '', own), 600))
    if (state === 'arriving') timers.push(window.setTimeout(() => live && setup.waiting.push(ARRIVING), 2000))
    if (state === 'clear') whenThere(answerField, (f) => live && pressEnter(f, WAITING.length))
    // The chat states open the epic that asked from its row in the sidebar (on a phone, the list).
    if (CHAT_STATES.includes(state))
      whenThere(epicRow, (row) => {
        if (!live) return
        row.click()
        if (state === 'chat-panel' || state === 'phone-chat') whenThere(questionsLine, (b) => live && b.click())
      })
    return () => {
      live = false
      timers.forEach(clearTimeout)
    }
  }, [state, setup])

  return (
    <trpc.Provider client={setup.client} queryClient={setup.queryClient}>
      <QueryClientProvider client={setup.queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <AppAt path={pathOf(state)} />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

/** Where the app opens for a state: the questions page's own address, or what leads to it. */
function pathOf(state: StateKey): string {
  if (state === 'portfolio') return '/'
  if (state === 'portfolio-queue') return '/questions'
  if (state === 'sidebar') return `/p/${PROJECT_ID}`
  if (CHAT_STATES.includes(state)) return `/p/${PROJECT_ID}`
  return `/p/${PROJECT_ID}/questions`
}

/** "Design · states". */
function DesignPanel({
  state,
  onPick,
  top,
  onTop,
  qTop,
  onQTop,
}: {
  state: StateKey
  onPick: (s: StateKey) => void
  top: boolean
  onTop: (top: boolean) => void
  qTop: boolean
  onQTop: (top: boolean) => void
}) {
  const theme = useTheme()
  const [open, setOpen] = useState(true)
  const pill = (on: boolean) =>
    cx('h-6 cursor-pointer rounded-md px-2 text-left whitespace-nowrap', on ? 'bg-fill-strong text-text' : 'hover:bg-fill hover:text-text-secondary')
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 1000 }}
        className="h-7 cursor-pointer rounded-md border border-dashed border-border-strong bg-surface-raised px-2.5 font-mono text-xs text-text-tertiary shadow-popover"
      >
        Design · states
      </button>
    )
  return (
    <div
      style={{ position: 'fixed', right: 12, bottom: 12, width: 400, zIndex: 1000 }}
      className="flex flex-col gap-1.5 rounded-lg border border-dashed border-border-strong bg-surface-raised p-1.5 text-xs text-text-tertiary shadow-popover"
    >
      <div className="flex items-center px-1.5 pt-0.5">
        <span className="font-mono text-text-secondary">Design · states</span>
        <button type="button" onClick={theme.toggle} className={cx(pill(false), 'ml-auto')}>
          {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={pill(false)}>
          Hide
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {STATES.map((s) => (
          <button key={s.key} type="button" aria-pressed={s.key === state} onClick={() => onPick(s.key)} className={pill(s.key === state)}>
            {s.label}
          </button>
        ))}
      </div>
      <p className="m-0 px-2 leading-4">{STATES.find((s) => s.key === state)!.hint}</p>
      <div role="radiogroup" aria-label="Sidebar card" className="flex items-center gap-1 border-t border-border px-1.5 pt-1.5">
        <span className="mr-1 font-mono text-text-secondary">Tweaks</span>
        <span className="mr-1">Sidebar card</span>
        <button type="button" role="radio" aria-checked={!top} onClick={() => onTop(false)} className={pill(!top)}>
          In the foot
        </button>
        <button type="button" role="radio" aria-checked={top} onClick={() => onTop(true)} className={pill(top)}>
          At the top
        </button>
      </div>
      <div role="radiogroup" aria-label="Question on its page" className="flex items-center gap-1 px-1.5">
        <span className="mr-1 font-mono text-transparent">Tweaks</span>
        <span className="mr-1">Question on its page</span>
        <button type="button" role="radio" aria-checked={!qTop} onClick={() => onQTop(false)} className={pill(!qTop)}>
          Over the answer box
        </button>
        <button type="button" role="radio" aria-checked={qTop} onClick={() => onQTop(true)} className={pill(qTop)}>
          At the top
        </button>
      </div>
    </div>
  )
}

/** The phone: the same page at 390 px in a frame of its own, so the app sees a phone's width. */
function PhoneFrame({ inner }: { inner: StateKey }) {
  return (
    <div className="flex h-dvh items-center justify-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]">
      <iframe
        title="Phone"
        src={`${location.pathname}?state=${inner}&frame=1${designTweak.entryAtTop ? '&entry=top' : ''}${designTweak.questionAtTop ? '&q=top' : ''}`}
        className="h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] border-0 shadow-[0_0_0_1px_var(--color-border)]"
        style={{ width: 390 }}
      />
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(initial)
  const [top, setTop] = useState(entryAtTop)
  const [qTop, setQTop] = useState(questionAtTop)
  useDesignReport(state, { sidebarCard: top ? 'top' : 'foot', question: qTop ? 'top' : 'over the answer box' })
  designTweak.entryAtTop = top
  designTweak.questionAtTop = qTop
  designTweak.chatPanel = state === 'chat-panel'
  const address = (s: StateKey, t: boolean) => history.replaceState(null, '', `?${new URLSearchParams({ state: s, ...(t ? { entry: 'top' } : {}), ...(designTweak.questionAtTop ? { q: 'top' } : {}) }).toString()}`)
  const go = (next: StateKey) => {
    setState(next)
    address(next, top)
  }
  const onTop = (t: boolean) => {
    designTweak.entryAtTop = t
    setTop(t)
    address(state, t)
  }
  const onQTop = (t: boolean) => {
    designTweak.questionAtTop = t
    setQTop(t)
    address(state, top)
  }
  return (
    <>
      {state === 'phone' || state === 'phone-chat' ? (
        <PhoneFrame key={`${state}${top}${qTop}`} inner={state === 'phone' ? 'queue' : 'phone-chat'} />
      ) : (
        <App key={`${state}${top}${qTop}`} state={state} />
      )}
      <DesignPanel state={state} onPick={go} top={top} onTop={onTop} qTop={qTop} onQTop={onQTop} />
    </>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(<StrictMode>{inFrame ? <App state={initial} /> : <Page />}</StrictMode>)
