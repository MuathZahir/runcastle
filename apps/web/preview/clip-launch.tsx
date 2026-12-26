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
import type { SlotDrive } from '../src/lib/use-project-drive'
import { questionAnswerText, type DesignEntry, type DriveScenario, type Involvement, type ThreadEventBody } from '@runcastle/core'
import { AppAt } from '../../../.runcastle/preview/app-at'
import { fakeTrpcFetch, type TrpcFakes } from '../../../.runcastle/preview/fake-api'
import { PROJECT_ID, project, withShell } from '../../../.runcastle/preview/shell-fakes'
import { installClipEventSource, pushSignals, type StreamSignal } from './clip-questions-stream'
import {
  APPROVED_TIMELINE,
  APP_URL,
  ASK_TIMELINE,
  CHANGE_TIMELINE,
  CHARGE,
  DESIGN_PATH,
  DESIGN_TIMELINE,
  DRIVE_STEPS,
  EPIC,
  EPIC_BRANCH,
  FEATURE_OF,
  FOLLOW_UPS,
  FULL,
  INVITE,
  LEVELS,
  MERGED_TIMELINE,
  MODELS,
  OPENING_OF,
  PACKAGE,
  PASS_PORT,
  PIECES,
  PLAN_TIMELINE,
  PROJECT_NAME,
  QUESTIONS,
  RECORDING,
  REPO_PATH,
  REVIEW_TIMELINE,
  SCENARIOS,
  SCENES,
  SEATS,
  SHIPPED,
  WALKTHROUGH,
  design,
  designNeed,
  entryUrl,
  epicChat,
  featureFull,
  leadChat,
  readyNeed,
  row,
  seedOutput,
  type Beat,
  type Scene,
} from './clip-launch-data'

/**
 * The page the launch film's app scenes are filmed on
 * (scripts/social-studio/launch/film.mjs): the whole app, on pagekiln's sample
 * data, standing where `?scene=` says. The human's clicks and keys go through
 * the app's real writes, answered here as the server would; the agents' lines
 * arrive on the timelines in clip-launch-data.ts. Every wait is a
 * `setTimeout`, so the recorder's stopped clock drives it frame by frame.
 *
 *   window.__clip.start()  plays the scene's own timeline (once)
 *   window.__clip.landed   the name of the scenario the test drive last landed on
 *   window.__recording     the review's own recording, picture by picture (film.mjs sets it)
 *   window.__missing       every read the fakes did not answer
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

const asked = new URLSearchParams(location.search).get('scene') as Scene | null
const scene: Scene = asked && SCENES.includes(asked) ? asked : 'say'
const feature = FEATURE_OF[scene]
/** The chat this scene plays in. */
const THREAD = feature?.lead ?? EPIC

type Project = RouterOutputs['project']['list'][number]
const pagekiln = { ...project, name: PROJECT_NAME, repoPath: REPO_PATH, devCommand: 'bun run dev' } as Project

// ---------------------------------------------------------------------------
// The chat's log, and what the scene has changed so far.

const opened = Date.now()
let ids = 0
const filled = (body: ThreadEventBody): ThreadEventBody => {
  const n = ++ids
  if (body.type === 'tool') return { ...body, call: { ...body.call, id: body.call.id || `c${n}` } }
  if (body.type === 'agent_text') return { ...body, messageId: body.messageId || `m${n}` }
  return body
}
const log: ThreadEvent[] = OPENING_OF[scene].map(([ago, body], i) => ({ ...filled(body), i, at: opened - ago }) as ThreadEvent)

const made = new Set<string>(scene === 'say' ? [] : PIECES.map((p) => p.id))
/** The invites merge themselves before the review; you merge the billing just before the Seats page. */
const merged = new Set<string>([...(['review', 'drive', 'merge', 'merged'].includes(scene) ? [INVITE.id] : []), ...(scene === 'merge' || scene === 'merged' ? [CHARGE.id] : [])])
const levels = new Map(Object.entries(LEVELS))
// Past the scene where you set it.
if (scene !== 'say' && scene !== 'levels') levels.set(INVITE.id, 'nothing')
let approved = scene !== 'design'
let isNew = true
let report: DesignEntry['report'] = null
let drive: SlotDrive | null = null

let eventId = 0
/** Push the signals a server write sends: the thread's, the turn's, and a project-wide event. */
function signal(): void {
  pushSignals({ kind: 'thread', threadId: THREAD })
  if (feature) pushSignals({ kind: 'turn', sessionId: THREAD, projectId: PROJECT_ID, featureId: feature.id })
  // No types: the app reads it as touching every read of the project.
  pushSignals({ kind: 'event', projectId: PROJECT_ID, eventId: ++eventId } as unknown as StreamSignal)
}
function append(body: ThreadEventBody): void {
  log.push({ ...filled(body), i: log.length, at: Date.now() } as ThreadEvent)
  signal()
}
function play(beats: readonly Beat[]): void {
  for (const beat of beats)
    setTimeout(() => {
      if (beat.made) made.add(beat.made)
      if (beat.hotUpdate) for (const frame of document.querySelectorAll('iframe')) frame.contentWindow?.postMessage({ type: 'clip-hot-update', version: 2 }, '*')
      append(beat.event)
    }, beat.at)
}

const folded = () => foldThread(log, null)
const working = () => folded().state === 'working'

/** What the scene's feature waits on you for, if anything. */
function need(): FeatureListItem['need'] {
  if (scene === 'ask') {
    const open = folded().questions.find((q) => !q.answer)
    return open ? { why: 'Questions', since: open.at, threadId: THREAD, by: 'agent', quiet: true, seen: true } : null
  }
  if (working()) return null
  if (scene === 'design') return approved || !designs().length ? null : designNeed()
  return feature && log.some((e) => e.type === 'review_package') ? readyNeed(opened) : null
}
const rows = (): FeatureListItem[] => [
  ...PIECES.filter((p) => made.has(p.id)).map((p) => {
    const involvement = levels.get(p.id)!
    if (merged.has(p.id)) return row(p, { status: 'shipped', working: false, involvement })
    if (p.id === feature?.id) return row(p, { working: working() || (scene === 'review' && !need()), need: need(), involvement })
    return row(p, { involvement, ...(scene === 'merged' ? { working: false } : {}) })
  }),
  ...SHIPPED,
]
const one = () => rows().find((f) => f.id === feature?.id)!
const designs = () => (log.some((e) => e.type === 'design_shown') ? [design(approved ? 'approved' : 'waiting', isNew, report)] : [])

// ---------------------------------------------------------------------------
// What you do, as the server answers it.

/** `thread.send`: on the home your message, then the plan; in the Seats page's chat the change you ask for, then the change. */
function send(text: string): { promptId: string } {
  if (scene === 'design') {
    append({ type: 'prompt', id: 'p_change', text, source: 'human' })
    play(CHANGE_TIMELINE)
    return { promptId: 'p_change' }
  }
  append({ type: 'model', model: MODELS.models[0]!.id, label: MODELS.models[0]!.label })
  append({ type: 'process', state: 'running' })
  append({ type: 'prompt', id: 'p_ask', text, source: 'human' })
  play(PLAN_TIMELINE)
  return { promptId: 'p_ask' }
}

function answerQuestion(input: unknown): { changed: boolean; delivered: boolean } {
  const { questionId, answer } = input as { questionId: string; answer: QuestionAnswer }
  const question = QUESTIONS.find((q) => q.id === questionId)!
  const said = answer.kind === 'pick' ? `go with your recommendation ("${question.pick.answer}").` : `${questionAnswerText(question, answer)}.`
  play(FOLLOW_UPS.filter((f) => f.after === questionId))
  setTimeout(() => {
    append({ type: 'question_answered', id: questionId, answer })
    append({
      type: 'prompt',
      id: `p_${questionId}`,
      text: `Answer to your question ${questionId} ("${question.title}"): ${said}`,
      source: 'human',
      display: { question: { id: questionId } },
      steered: true,
    })
  })
  return { changed: false, delivered: true }
}

function approve(): { approved: true } {
  approved = true
  signal()
  play(APPROVED_TIMELINE)
  return { approved: true }
}

const serving = {
  featureId: SEATS.id,
  holderLabel: `the test drive of feature/${SEATS.slug}`,
  purpose: 'human',
  branch: `feature/${SEATS.slug}`,
  devPaneId: 'pane_dev',
  devUrl: `${APP_URL}/settings/seats`,
  devReady: true,
  devConfigured: true,
  state: 'serving',
} as unknown as SlotDrive
function setDrive(next: SlotDrive): void {
  drive = next
  signal()
}
/** A scenario run on the drive, `from` milliseconds from now: it sets the state up, and the drive lands on it. */
function run(file: string, from: number): void {
  const { name } = SCENARIOS.find((s) => s.file === file)!
  const lines = seedOutput(file)
  lines.forEach((_, i) => {
    const running: DriveScenario = { file, name, status: 'running', output: lines.slice(0, i + 1).join('\n') }
    setTimeout(() => setDrive({ ...serving, scenario: running }), from + i * DRIVE_STEPS.seedLine)
  })
  setTimeout(
    () => {
      setDrive({ ...serving, scenario: { file, name, status: 'landed', entryUrl: entryUrl(file), landingId: `land_${file}` } })
      clip.landed = name
    },
    from + lines.length * DRIVE_STEPS.seedLine,
  )
}
/** `feature.testDrive`: the app starts, then the scenario runs. */
function testDrive(): { ok: true; branch: string } {
  setTimeout(() => setDrive({ ...serving, state: 'starting', devUrl: undefined, devReady: false } as SlotDrive))
  run(FULL.file, DRIVE_STEPS.starting)
  return { ok: true, branch: serving.branch! }
}

const clip = {
  started: false,
  /** The scenario the drive last landed on. */
  landed: '',
  start(): void {
    if (clip.started) return
    clip.started = true
    if (scene === 'ask') play(ASK_TIMELINE)
    if (scene === 'design') play(DESIGN_TIMELINE)
    if (scene === 'review') play(REVIEW_TIMELINE)
    if (scene === 'merged') {
      play(MERGED_TIMELINE)
      setTimeout(() => merged.add(SEATS.id), MERGED_TIMELINE[0]!.at - 1)
    }
  },
}
;(window as unknown as { __clip: typeof clip }).__clip = clip

// ---------------------------------------------------------------------------
// The app's reads.

const threads = () =>
  feature ? [epicChat(true, 'idle', 2)] : [epicChat(made.size > 0, working() ? 'working' : 'idle', merged.size)]
const lead = () => leadChat(feature!, folded().state, need(), log.at(-1)!.at)

const fakes: TrpcFakes = withShell({
  project: { list: () => [pagekiln], drivePrerequisites: () => ({ missing: [] }) as never, catchUp: () => [] as never },
  feature: {
    list: () => rows(),
    listRows: (input) => rows().filter((f) => (input as { ids: string[] }).ids.includes(f.id)),
    get: () => featureFull(one()),
    overview: () => ({ total: rows().length, shipped: SHIPPED.length + merged.size, active: rows(), chatsNeedYou: 0, epicOffers: [], chatsWorking: false }) as never,
    readyDeclarations: () =>
      (feature?.id === SEATS.id && log.some((e) => e.type === 'review_package') ? [{ id: 'rd1', featureId: SEATS.id, runId: null, scenario: FULL.name, scenarios: SCENARIOS.map((s) => ({ file: s.file, name: s.name, check: s.handed.check })), createdAt: opened }] : []) as never,
    driveInfo: () => drive as never,
    driveScenarios: () => ({ scenarios: feature?.id === SEATS.id ? SCENARIOS : [], runnerConfigured: true, handedAtReady: true }) as never,
    testDrive,
    runScenario: (input) => {
      run((input as { file: string }).file, 0)
      return { ok: true } as never
    },
    setInvolvement: (input) => {
      const { featureId, level } = input as { featureId: string; level: Involvement }
      levels.set(featureId, level)
      signal()
      return { ok: true } as never
    },
    sessions: () => [] as never,
    mergeDelta: () => ({ commits: 14, files: 9, base: EPIC_BRANCH }) as never,
    commitCount: () => ({ count: 14 }) as never,
    merge: () => ({ ok: true, base: EPIC_BRANCH }) as never,
  },
  worker: { listLive: () => [] as never, list: () => [] as never, listProject: () => [] as never },
  docs: { read: () => ({ content: '' }) },
  findings: {
    listByFeature: () =>
      ({ findings: [], openDefects: [], carriedFindings: [], summary: { found: 0, fixed: 0, open: 0, observations: 0 } }) as never,
  },
  projectNotes: { list: () => [] as never, openCount: () => 0 },
  notes: { list: () => [] as never, delivery: () => ({ waitingSince: null, lastFailure: null }) as never },
  design: {
    status: () =>
      (scene === 'design'
        ? { running: true, passPort: PASS_PORT, url: `http://localhost:${PASS_PORT}`, lastPath: DESIGN_PATH, hasRecordedCommand: true, paneId: null }
        : { running: false }) as never,
    list: () => ({ designs: scene === 'design' ? designs() : [] }) as never,
    seen: () => {
      isNew = false
      signal()
      return designs()[0] as never
    },
    report: (input) => {
      report = (input as { report: DesignEntry['report'] }).report
      return { ok: true } as never
    },
    heartbeat: () => ({ running: true }) as never,
    start: () => ({ running: true }) as never,
    stamp: () => ({ stamp: 'v1' }) as never,
    showPath: () => ({ ok: true }) as never,
    approve: () => approve() as never,
  },
  settings: { get: () => ({ fields: [] }) as never },
  thread: {
    usage: () => ({ limits: [] }),
    need: () => null,
    list: (input) => {
      const { featureId } = input as { featureId?: string }
      return (featureId ? (featureId === feature?.id ? [lead()] : []) : threads()) as never
    },
    entry: (input) => ((input as { threadId: string }).threadId === feature?.lead ? lead() : threads()[0]) as never,
    events: (input) => {
      const { threadId, after = -1 } = input as { threadId: string; after?: number }
      return { events: threadId === THREAD ? log.filter((e) => e.i > after) : [] } as never
    },
    models: () => MODELS as never,
    working: () =>
      (feature && working()
        ? [{ threadId: THREAD, role: 'lead', name: feature.title, featureId: feature.id, featureSlug: feature.slug, featureTitle: feature.title, projectId: PROJECT_ID, projectName: PROJECT_NAME, since: log.findLast((e) => e.type === 'turn_started')!.at }]
        : []) as never,
    seen: () => ({ ok: true }) as never,
    new: () => ({ threadId: EPIC }) as never,
    send: (input) => send((input as { text: string }).text) as never,
    waitingQuestions: () => [] as never,
    answerQuestion,
  },
  pullRequest: { support: () => ({ ok: false, repo: null, reason: 'no-github-remote' }) as never },
  // The drive you just took, which the merge dialog looks back on.
  events: { list: () => (scene === 'merge' ? [{ id: 1, ts: opened - 60_000, projectId: PROJECT_ID, featureId: SEATS.id, type: 'testdrive.started', message: '', data: {} }] : []) as never },
} as TrpcFakes)

/** Every call the fakes do not answer, for the check before filming. */
const missing = new Set<string>()
;(window as unknown as { __missing: Set<string> }).__missing = missing
const answer = fakeTrpcFetch('/api/trpc', fakes)
const trpcFetch: typeof fetch = async (input, init) => {
  const res = await answer(input, init)
  const body = (await res.clone().json()) as unknown
  for (const a of Array.isArray(body) ? body : [body]) {
    const path = (a as { error?: { data?: { path?: string } } }).error?.data?.path
    if (path) missing.add(path)
  }
  return res
}

// Read over plain fetch: the design pass-through's probe, the review package and its walkthrough.
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url.includes('/__runcastle/ping')) return Promise.resolve(new Response('ok'))
  if (url.includes('/package.json')) return Promise.resolve(Response.json(PACKAGE))
  if (url.includes('/api/reviews/')) return Promise.resolve(Response.json(feature?.id === SEATS.id && scene !== 'design' ? [WALKTHROUGH] : []))
  return realFetch(input, init)
}

/**
 * The review's recording plays in the app's own player, but a browser plays a
 * video on the real clock, which stands still here. So the player's element is
 * driven by hand: its time moves with `setTimeout`, and a picture of the
 * recording at that time lies over it.
 */
if (scene === 'review') {
  const pictures = () => (window as unknown as { __recording?: string[] }).__recording ?? []
  let time = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const draw = (video: HTMLVideoElement) => {
    const all = pictures()
    if (!all.length) return
    let cover = video.parentElement!.querySelector<HTMLImageElement>('img[data-recording]')
    if (!cover) {
      cover = new Image()
      cover.dataset.recording = ''
      cover.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none'
      video.after(cover)
    }
    cover.src = all[Math.min(all.length - 1, Math.floor(time * RECORDING.fps))]!
  }
  Object.defineProperties(HTMLMediaElement.prototype, {
    duration: { get: () => RECORDING.seconds },
    currentTime: {
      get: () => time,
      set(this: HTMLVideoElement, t: number) {
        time = t
        draw(this)
        this.dispatchEvent(new Event('timeupdate'))
      },
    },
    paused: { get: () => timer === undefined },
  })
  HTMLMediaElement.prototype.play = function () {
    const step = () => {
      this.currentTime = time + 1 / RECORDING.fps
      timer = setTimeout(step, 1000 / RECORDING.fps / RECORDING.speed)
    }
    timer = setTimeout(step, 1000 / RECORDING.fps / RECORDING.speed)
    this.dispatchEvent(new Event('play'))
    return Promise.resolve()
  }
}

/** `AppAt` clears storage as it mounts; the sidebar is folded straight after, so the film shows one thing at a time. */
const clearStorage = localStorage.clear.bind(localStorage)
localStorage.clear = () => {
  clearStorage()
  localStorage.setItem('runcastle.sidebar.collapsed', '1')
  // The design and the drive fill their panel, so pagekiln reads at the size it is filmed.
  localStorage.setItem('runcastle.preview.width', 'fit')
}

function Root() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        mutationCache: new MutationCache(),
        defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
      }),
  )
  const [client] = useState(() => trpc.createClient({ links: trpcLinks('/api/trpc', trpcFetch) }))
  return (
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <GlossaryProvider>
              <AppAt path={feature ? `/p/${PROJECT_ID}/f/${feature.slug}` : `/p/${PROJECT_ID}${scene === 'merged' || scene === 'levels' ? `/chat?thread=${EPIC}` : ''}`} />
            </GlossaryProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
