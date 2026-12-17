import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import type { Involvement } from '@runcastle/core'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider, useToast } from '../src/lib/toast'
import { IconButton } from '../src/ui'
import { PageTopbar } from '../src/ui/page'
import { CollapseSidebarButton } from '../src/components/Frame'
import { SidebarBackdrop, SidebarBackdropDrawn, SidebarHead, SidebarStatusLine } from '../src/components/SidebarParts'
import { EpicGlyph, SidebarEpics } from '../src/components/SidebarEpics'
import { DesktopRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { EpicMainStatus, EpicMergeButton, EpicPullRequestButton, type EpicMergeRefusal, type EpicPullRequest } from '../src/components/EpicMainBar'
import { OpenPullRequestDialog } from '../src/components/pull-request/OpenPullRequestDialog'
import { EPIC_PROPOSAL } from './pull-request-data'
import { epicMenu } from '../src/components/epic-actions'
import { ProjectDriveButton } from '../src/components/project/ProjectDriveButton'
import { SetAllMenuLine } from '../src/components/involvement/Involvement'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../src/ui/dropdown-menu'
import { PanelToggle } from '../src/components/workspace/FeaturePanel'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { EpicClosedLine, EpicCompleteOffer } from '../src/components/chat/thread/EpicClose'
import { IconMore, IconPencil, IconSearch } from '../src/icons'
import type { ThreadEntry, ThreadItem } from '../src/lib/chat-thread'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { shortcut } from '../src/lib/platform'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { now, project, sidebarEpics, TOTAL_EPICS } from './epics-hold-work-data'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'

/**
 * An epic's page once each epic has its own branch
 * (docs/features/an-epic-has-its-own-branch): the real sidebar beside the
 * epic's column. The bar is the one "A simpler feature top bar" left, with
 * the epic's place against main in its status slot ("3 not on main", the
 * branch in its tip) and Merge to main quiet beside the Test drive, which
 * drives the epic's branch; "⋯" holds "Set all N features to…". The sidebar's epic card carries "3 not on main" at its tray's
 * far end, beside "shipped"; its "…" holds Complete epic and Archive epic. The
 * chat ends in the Complete card when the epic's agent offers it, and a
 * completed or archived epic shows its line above the composer.
 *
 * Merge to main, Complete, Archive, Reopen and Unarchive change the sample.
 *
 * States: ?state=off-main | notes-only | merging | conflict | dirty | on-main |
 * offer | completed | archived | narrow | slim | pr-open | pr-behind |
 * pr-completes | other-base | no-github.
 *
 * A pull request (open-a-pull-request-instead-of-merging): Merge's caret and
 * the Complete card open the dialog; an open request takes the merge's place
 * on the bar until it merges or closes on GitHub.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const HOUR = 3_600_000
const DAY = 24 * HOUR
const SIDEBAR_W = 360
const BRANCH = 'epic/billing-export'

type StateKey =
  | 'off-main'
  | 'notes-only'
  | 'merging'
  | 'conflict'
  | 'dirty'
  | 'on-main'
  | 'offer'
  | 'completed'
  | 'archived'
  | 'narrow'
  | 'slim'
  | 'pr-open'
  | 'pr-behind'
  | 'pr-completes'
  | 'other-base'
  | 'no-github'

/** What the sample epic is, in one state. */
interface Sample {
  offMain: number
  notes: boolean
  merging?: boolean
  refusal?: EpicMergeRefusal
  offer?: boolean
  closedAt?: number
  archivedAt?: number
  /** A pull request open for the epic's branch. */
  pr?: EpicPullRequest
  /** The project's base branch, when it is not called main. */
  base?: string
  /** The repo is not on GitHub, or `gh` is not signed in: no pull request choice. */
  noGithub?: boolean
}

const PR: EpicPullRequest = {
  number: 128,
  url: 'https://github.com/acme/billing/pull/128',
  unpushed: 0,
}

const STATES: {
  key: StateKey
  label: string
  hint: string
  sample: Sample
  width?: number
  column?: number
}[] = [
  {
    key: 'off-main',
    label: 'Off main',
    hint: 'Three of Billing Export’s features merged into its branch and not yet into main. The bar’s status says "3 not on main", with Merge to main beside the Test drive. Its caret holds "Open pull request into main…", which opens the dialog; try it.',
    sample: { offMain: 3, notes: true },
  },
  {
    key: 'notes-only',
    label: 'Notes only',
    hint: 'Every feature is on main; only the epic’s own notes (its docs commits) are not. Merge to main still brings them.',
    sample: { offMain: 0, notes: true },
  },
  {
    key: 'merging',
    label: 'Merging',
    hint: 'Merge to main pressed: the button works until main has the epic’s branch.',
    sample: { offMain: 3, notes: true, merging: true },
  },
  {
    key: 'conflict',
    label: 'Conflict',
    hint: 'Main moved and conflicts with the epic’s branch: the merge is refused and says why under the button. "Ask the epic" puts the ask in the composer.',
    sample: { offMain: 3, notes: true, refusal: { kind: 'conflict' } },
  },
  {
    key: 'dirty',
    label: 'Dirty checkout',
    hint: 'Your checkout has uncommitted files the merge would overwrite: it names them and stops.',
    sample: {
      offMain: 3,
      notes: true,
      refusal: { kind: 'dirty', files: ['src/a.ts', 'src/b.ts'] },
    },
  },
  {
    key: 'on-main',
    label: 'On main',
    hint: 'Everything the epic holds is on main: the status reads "On main", and Merge to main is gone. The sidebar card has no "not on main".',
    sample: { offMain: 0, notes: false },
  },
  {
    key: 'offer',
    label: 'Complete card',
    hint: 'The epic’s agent judged it finished: runcastle’s card at the chat’s end. Complete epic merges the three to main, then closes the epic. "Open pull request…" sends them as a request; the epic completes when it merges.',
    sample: { offMain: 3, notes: true, offer: true },
  },
  {
    key: 'completed',
    label: 'Completed',
    hint: 'A completed epic opened from All epics → Completed: it left the sidebar; its line sits above the composer with Reopen.',
    sample: { offMain: 0, notes: false, closedAt: now - 3 * DAY },
  },
  {
    key: 'archived',
    label: 'Archived',
    hint: 'An archived epic opened from All epics → Archived: out of the sidebar, everything kept; its line has Unarchive.',
    sample: { offMain: 0, notes: false, archivedAt: now - 2 * HOUR },
  },
  {
    key: 'narrow',
    label: 'Default width',
    hint: 'The sidebar at its default 248px: "3 not on main" keeps its mark and count; the hover says the rest.',
    sample: { offMain: 3, notes: true },
    width: 248,
  },
  {
    key: 'slim',
    label: 'Narrow',
    hint: 'A 500px main column: the bar steps down by its own width, as a feature’s does. The status keeps its count, Merge to main its glyph (the words in its tip); the title keeps its words.',
    sample: { offMain: 3, notes: true },
    width: 248,
    column: 500,
  },
  {
    key: 'pr-open',
    label: 'Request open',
    hint: 'A pull request is open for the epic’s branch: the status names it, and the merge gives way to "View pull request". The caret has "Check now"; runcastle also checks by itself. "Check now" here finds it merged.',
    sample: { offMain: 3, notes: true, pr: PR },
  },
  {
    key: 'pr-behind',
    label: 'Request behind',
    hint: 'Two commits landed on the epic’s branch after the request opened. Nothing is pushed without a click: the status says "2 not pushed" and the button is "Update pull request".',
    sample: { offMain: 3, notes: true, pr: { ...PR, unpushed: 2 } },
  },
  {
    key: 'pr-completes',
    label: 'Completes on merge',
    hint: 'The request was opened from the Complete card: the epic stays open until it merges on GitHub, then completes by itself. The card says so in place of its buttons.',
    sample: {
      offMain: 3,
      notes: true,
      offer: true,
      pr: { ...PR, completes: true },
    },
  },
  {
    key: 'other-base',
    label: 'Base is master',
    hint: 'A project whose base branch is master: every label names it. No "main" anywhere.',
    sample: { offMain: 3, notes: true, base: 'master' },
  },
  {
    key: 'no-github',
    label: 'No GitHub',
    hint: 'The repo has no GitHub remote, or gh is not installed or signed in: the plain Merge to main, as today, and no caret.',
    sample: { offMain: 3, notes: true, noGithub: true },
  },
]

const P = project()
const BILLING = P.chats.find((t) => t.title === 'Billing Export')!
/** Another epic with one feature off main, so the token shows on more than one card. */
const RAIL = P.chats.find((t) => t.title === 'Epic Rail Polish')!

const ITEMS: ThreadItem[] = [
  {
    kind: 'user',
    id: 'u1',
    text: 'Billing needs a CSV export, branded invoice PDFs and tax lines. Can you cut those?',
  },
  {
    kind: 'agent',
    id: 'a1',
    model: 'Opus 5.5',
    text: `Three features, then, each cut from **${BRANCH}** and merging back into it: **Export as CSV**, **Invoice PDF branding** and **Tax lines on invoices**. Starting the CSV one now.`,
  },
  {
    kind: 'user',
    id: 'r1',
    from: 'runcastle',
    text: `Export as CSV merged into ${BRANCH}.`,
  },
  {
    kind: 'user',
    id: 'r2',
    from: 'runcastle',
    text: `Tax lines on invoices merged into ${BRANCH}.`,
  },
  {
    kind: 'user',
    id: 'r3',
    from: 'runcastle',
    text: `Invoice PDF branding merged into ${BRANCH}.`,
  },
  {
    kind: 'agent',
    id: 'a2',
    model: 'Opus 5.5',
    text: 'All three are on the epic’s branch now. When you are happy with them together, **Merge to main** in the header puts them on main; the epic stays open for more.',
  },
]

const RECENT = [
  { title: 'Invoice PDF branding', mergedAt: now - 2 * HOUR },
  { title: 'Tax lines on invoices', mergedAt: now - 26 * HOUR },
  { title: 'Export as CSV', mergedAt: now - 3 * DAY },
]

const LEVELS: Involvement[] = ['designsAndResult', 'designsAndResult', 'resultOnly']

const featureActions = (): FeatureAction[] => [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]

function useRail(): ProjectRailApi {
  const [currentId, setCurrent] = useState<string | null>('proj_1')
  return useMemo(
    () => ({
      tiles: [
        {
          id: 'proj_1',
          name: 'runcastle',
          initials: 'R',
          needsYou: false,
          shortcut: 1,
        },
        {
          id: 'proj_2',
          name: 'JanaLearn',
          initials: 'JL',
          needsYou: true,
          shortcut: 2,
        },
      ],
      currentId,
      enter: setCurrent,
      goHome: () => setCurrent(null),
      open: noop,
      reorder: noop,
    }),
    [currentId],
  )
}

/** The sample epic as it stands, and what its controls do to it. */
interface Epic extends Sample {
  merge: () => void
  complete: () => void
  archive: () => void
  reopen: () => void
  unarchive: () => void
  dismiss: () => void
  completing: boolean
  /** Open the dialog; `completes` when it came from the Complete card. */
  askPullRequest: (completes: boolean) => void
  viewPr: () => void
  updatePr: () => void
  checkPr: () => void
  prBusy: 'updating' | 'checking' | null
}

function DesignSidebar({ epic, onOpen }: { epic: Epic; onOpen: (title: string) => void }) {
  const theme = useTheme()
  const listed = sidebarEpics(P).epics
  // A completed or archived epic leaves the sidebar; the others keep their place.
  const epics = listed
    .filter((e) => e.chat.id !== BILLING.id || (epic.closedAt === undefined && epic.archivedAt === undefined))
    .map((e) => (e.chat.id === BILLING.id ? { ...e, offMain: epic.offMain } : e.chat.id === RAIL.id ? { ...e, offMain: 1 } : e))
  const chatOf = (id: string) => P.chats.find((t) => t.id === id)!
  const epicActions = (t: ThreadEntry) => {
    const mine = t.id === BILLING.id
    const blocked = t.state === 'working' ? 'Working — wait for it or stop it' : null
    return epicMenu(t, blocked, {
      rename: noop,
      look: noop,
      exportMarkdown: noop,
      complete: mine ? epic.complete : noop,
      reopen: noop,
      archive: mine ? epic.archive : noop,
      unarchive: noop,
    })
  }
  return (
    <nav aria-label="Project" className="relative isolate flex h-full min-h-0 flex-col p-2">
      <SidebarBackdrop />
      <SidebarHead name="runcastle" phone={false}>
        <IconButton label="Search or jump to" kbd={shortcut('K')} size="sm" icon={<IconSearch />} tooltipSide="bottom" />
        <IconButton label="Create" size="sm" icon={<IconPencil />} tooltipSide="bottom" />
        <CollapseSidebarButton />
      </SidebarHead>
      <div className="-mx-2 mt-3 flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-2 pt-px pb-2 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
        <SidebarEpics
          epics={epics}
          total={TOTAL_EPICS}
          currentChat={epic.closedAt === undefined && epic.archivedAt === undefined ? BILLING.id : null}
          currentFeature={null}
          onOpenEpic={(id) => onOpen(chatOf(id).title)}
          onSelectFeature={(id) => onOpen(P.features.find((f) => f.id === id)!.title)}
          onAllEpics={() => onOpen('All epics')}
          epicActions={epicActions}
          featureActions={featureActions}
          onNewEpic={noop}
          onShipped={(id) => onOpen(`All features · Shipped · ${chatOf(id).title}`)}
          onMoreParked={(id) => onOpen(`All features · Backlog · ${chatOf(id).title}`)}
          now={now}
        />
      </div>
      <div className="flex shrink-0 flex-col gap-2 pt-2">
        <SidebarStatusLine
          healthTone="success"
          healthTip="Server ok — live updates streaming"
          notify={{ state: 'on', title: '', onToggle: noop }}
          theme={theme.resolved}
          onToggleTheme={theme.toggle}
          onOpenSettings={noop}
        />
      </div>
    </nav>
  )
}

function EpicColumn({ epic, draft, setDraft, column }: { epic: Epic; draft: string; setDraft: (v: string) => void; column?: number | undefined }) {
  const toast = useToast()
  const [items, setItems] = useState(ITEMS)
  const finished = epic.closedAt !== undefined || epic.archivedAt !== undefined
  const send = () => {
    if (!draft.trim()) return
    setItems((is) => [...is, { kind: 'user', id: `u${is.length}`, text: draft }])
    setDraft('')
    if (epic.archivedAt !== undefined) epic.unarchive()
    else if (epic.closedAt !== undefined) epic.reopen()
  }
  return (
    <section
      aria-label={BILLING.title}
      className="my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface"
      {...(column ? { style: { maxWidth: column } } : {})}
    >
      {/* What ProjectWorkspace renders for an epic: its crumb and its place
          against main, then the Test drive with Merge to main quiet beside it,
          "⋯" and the panel toggle. */}
      <PageTopbar
        crumbs={[
          {
            label: BILLING.title,
            icon: <EpicGlyph small color={BILLING.color} icon={BILLING.icon} />,
            shrink: true,
            floor: 'min-w-22',
          },
        ]}
        trail
        actionsGiveWay
        {...(!finished
          ? {
              status: (
                <EpicMainStatus branch={BRANCH} base={epic.base ?? 'main'} features={epic.offMain} notes={epic.notes} pullRequest={epic.pr ?? null} />
              ),
            }
          : {})}
        actions={
          <>
            <ProjectDriveButton
              card={{ state: 'ready' }}
              starting={false}
              scenarios={{
                own: [],
                others: [],
                othersLabel: 'Scenarios',
                defaultScenario: null,
              }}
              onStart={() => toast.push(`A test drive of ${BRANCH} would start here`)}
              onSetUp={noop}
              onReturn={noop}
              branch={BRANCH}
            />
            {!finished && epic.pr && (
              <span className="mr-1 flex">
                <EpicPullRequestButton
                  pullRequest={epic.pr}
                  busy={epic.prBusy}
                  onView={epic.viewPr}
                  onUpdate={epic.updatePr}
                  onCheck={epic.checkPr}
                />
              </span>
            )}
            {!finished && !epic.pr && (
              <span className="mr-1 flex">
                <EpicMergeButton
                  base={epic.base ?? 'main'}
                  {...(!epic.noGithub ? { onOpenPullRequest: () => epic.askPullRequest(false) } : {})}
                  features={epic.offMain}
                  notes={epic.notes}
                  merging={epic.merging ?? false}
                  refusal={epic.refusal ?? null}
                  onMerge={epic.merge}
                  onDismissRefusal={epic.dismiss}
                  onAskEpic={() => {
                    setDraft('Main has moved and conflicts with this epic. Please bring main into the epic’s branch and sort out the conflicts.')
                    epic.dismiss()
                  }}
                />
              </span>
            )}
            {!finished && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton label="Epic actions" size="md" icon={<IconMore />} className="shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-80 font-sans">
                  <SetAllMenuLine levels={LEVELS} onSetAll={() => toast.push('All 3 open features: set', 'success')} />
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <PanelToggle open={false} views={['details']} onToggle={noop} />
          </>
        }
      />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ChatThread
          items={items}
          state="idle"
          tail={
            epic.offer && !finished ? (
              <EpicCompleteOffer
                epic={{
                  title: BILLING.title,
                  color: BILLING.color ?? null,
                  icon: BILLING.icon ?? null,
                }}
                startedAt={now - 23 * DAY}
                recent={RECENT}
                shipped={12}
                drafts={2}
                offMain={epic.offMain}
                base={epic.base ?? 'main'}
                busy={epic.completing}
                {...(epic.pr ? { pullRequest: epic.pr } : {})}
                {...(!epic.noGithub && !epic.pr ? { onOpenPullRequest: () => epic.askPullRequest(true) } : {})}
                onComplete={epic.complete}
                onLater={epic.dismiss}
              />
            ) : undefined
          }
          footer={
            <div className="flex flex-col gap-1">
              {finished && (
                <EpicClosedLine
                  {...(epic.closedAt !== undefined ? { closedAt: epic.closedAt } : {})}
                  {...(epic.archivedAt !== undefined ? { archivedAt: epic.archivedAt } : {})}
                  onReopen={epic.reopen}
                  onUnarchive={epic.unarchive}
                />
              )}
              <Composer value={draft} onChange={setDraft} state="idle" onSend={send} placeholder="Message the epic" />
            </div>
          }
        />
      </div>
    </section>
  )
}

/** Where a sidebar click would go: the page is a dead end, so a toast says. */
function useWent() {
  const toast = useToast()
  return (title: string) => toast.push(title === BILLING.title ? 'This is Billing Export’s page' : `Opens ${title}`)
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const s = STATES.find((x) => x.key === state)!
  const [sample, setSample] = useState<Sample>(s.sample)
  const [completing, setCompleting] = useState(false)
  const [asking, setAsking] = useState<{ completes: boolean } | null>(null)
  const [opening, setOpening] = useState(false)
  const [prBusy, setPrBusy] = useState<'updating' | 'checking' | null>(null)
  const [draft, setDraft] = useState('')
  const toast = useToast()
  const went = useWent()
  const rail = useRail()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const later = (fn: () => void) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(fn, 1400)
  }
  const go = (next: StateKey) => {
    clearTimeout(timer.current)
    setState(next)
    setSample(STATES.find((x) => x.key === next)!.sample)
    setCompleting(false)
    setAsking(null)
    setOpening(false)
    setPrBusy(null)
    setDraft('')
    writeState(next)
  }
  const n = sample.offMain
  const epic: Epic = {
    ...sample,
    completing,
    merge: () => {
      // The refusal states refuse again on a retry; the rest land.
      const refusal = STATES.find((x) => x.key === state)!.sample.refusal
      setSample((x) => ({ ...x, merging: true, refusal: undefined }))
      later(() => {
        if (refusal) return setSample((x) => ({ ...x, merging: false, refusal }))
        setSample((x) => ({ ...x, merging: false, offMain: 0, notes: false }))
        toast.push(n > 0 ? `${n} ${n === 1 ? 'feature' : 'features'} merged to main` : 'The epic’s notes merged to main', 'success')
      })
    },
    complete: () => {
      setCompleting(true)
      later(() => {
        setCompleting(false)
        setSample((x) => ({
          ...x,
          offer: false,
          offMain: 0,
          notes: false,
          closedAt: Date.now(),
        }))
        toast.push(
          n > 0 ? `${n} ${n === 1 ? 'feature' : 'features'} merged to main; Billing Export completed` : 'Billing Export completed',
          'success',
        )
      })
    },
    archive: () => {
      setSample((x) => ({ ...x, offer: false, archivedAt: Date.now() }))
      toast.push('Billing Export archived — All epics → Archived has it')
    },
    reopen: () => setSample((x) => ({ ...x, closedAt: undefined })),
    unarchive: () => setSample((x) => ({ ...x, archivedAt: undefined })),
    dismiss: () => setSample((x) => ({ ...x, refusal: undefined, offer: false })),
    prBusy,
    askPullRequest: (completes) => setAsking({ completes }),
    viewPr: () => toast.push('Opens github.com/acme/billing/pull/128'),
    updatePr: () => {
      setPrBusy('updating')
      later(() => {
        setPrBusy(null)
        setSample((x) => (x.pr ? { ...x, pr: { ...x.pr, unpushed: 0 } } : x))
        toast.push('2 commits pushed to pull request #128', 'success')
      })
    },
    checkPr: () => {
      setPrBusy('checking')
      later(() => {
        setPrBusy(null)
        const completes = sample.pr?.completes
        setSample((x) => ({
          ...x,
          pr: undefined,
          offMain: 0,
          notes: false,
          offer: false,
          ...(completes ? { closedAt: Date.now() } : {}),
        }))
        toast.push(
          completes ? 'Pull request #128 merged; Billing Export completed' : `Pull request #128 merged: ${n} features on ${sample.base ?? 'main'}`,
          'success',
        )
      })
    },
  }
  return (
    <ProjectRailContext.Provider value={rail}>
      <div className="flex h-dvh bg-canvas">
        <div className="relative isolate flex h-full shrink-0">
          <SidebarBackdrop />
          <DesktopRail />
          <SidebarBackdropDrawn.Provider value>
            <div className="flex h-full shrink-0 flex-col" style={{ width: s.width ?? SIDEBAR_W }}>
              <DesignSidebar key={state} epic={epic} onOpen={went} />
            </div>
          </SidebarBackdropDrawn.Provider>
        </div>
        <EpicColumn key={state} epic={epic} draft={draft} setDraft={setDraft} column={s.column} />
      </div>
      {asking && (
        <OpenPullRequestDialog
          proposal={{ ...EPIC_PROPOSAL, base: sample.base ?? 'main' }}
          busy={opening}
          {...(opening ? { step: 'Pushing the branch…' } : {})}
          onCancel={() => setAsking(null)}
          onOpen={() => {
            setOpening(true)
            later(() => {
              setOpening(false)
              setSample((x) => ({
                ...x,
                pr: { ...PR, ...(asking.completes ? { completes: true } : {}) },
              }))
              setAsking(null)
              toast.push('Pull request #128 opened', 'success')
            })
          }}
        />
      )}
      <StatesPanel states={STATES} state={state} onPick={go} />
    </ProjectRailContext.Provider>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Page />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
