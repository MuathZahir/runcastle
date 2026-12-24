import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RefObject } from 'react'
import { trpc } from '../trpc'
import { useEventLog } from '../lib/events'
import { useLivePoll } from '../lib/live'
import { useToast } from '../lib/toast'
import { relTimeAgo } from '../lib/format'
import { pathFor, type FeatureView } from '../lib/routes'
import { useLandOnChat } from '../lib/land-on-chat'
import { availableViews, PANEL_VIEW_LABEL, panelTabs, type PanelView } from '../lib/feature-ui/panel'
import { Button,
  Spinner,
  DimLine,
  IconButton,
  Page,
  PageTopbar,
  StatusLabel,
  cx,
  type MetaItem,
} from '../ui'
import { IconExternalLink, IconPlay, IconPullRequest, IconRefresh, IconX, ProgressIcon } from '../icons'
import { startPurposeFor, type Involvement } from '@runcastle/core'
import { epicCrumb } from './SidebarEpics'
import { featureInvolvement, involvementOpen, useSetInvolvement } from './involvement/InvolvementControls'
import { InvolvementMenuLine } from './involvement/Involvement'
import { jumpInChat, rowsShown } from '../lib/chat-jump'
import { epicBaseOf, epicNameOf } from '../lib/feature-ui/epics'
import {
  isNewThreadHotkey,
  newThreadShortcut,
  PublishFeatureCommands,
  type FeatureCommand,
  type FeatureCommands,
} from '../lib/feature-commands'
import { neverStarted, type DriveState } from '../lib/workspace'
import {
  activeSession,
  defaultBaseBranch,
  deferredScope,
  dependencyCandidates,
  freshness,
  humanDriving,
  packageDriveAction,
  agentDriveRefusal,
  isSelfPlanRun,
  lastTestDriveAt,
  liveSessionLine,
  mergeSummary,
  nextStep,
  shippedAt,
  specDocPath,
  stampedReview,
  buildShare,
  unresolvedMergeConflict,
  upNextBasesDiffer,
  verificationState,
  driveHookSetting,
  type ActionKind,
  type DraftBaseMissing,
  type NextAction,
} from '../lib/feature-ui'
import { useReviewArtifacts } from '../lib/reviews'
import { useResolveConflict } from '../lib/use-resolve-conflict'
import { usePublishSidebarThreads } from '../lib/sidebar-threads'
import { DeleteFeatureDialog } from './DeleteFeatureDialog'
import { FeatureActionsMenu, type FeatureAction } from './FeatureActionsMenu'
import { MergeFeatureDialog } from './MergeFeatureDialog'
import { DraftBody } from './bodies/DraftBody'
import { HistoryView } from './bodies/history/HistoryView'
import { DesignTab, PhoneDesignView } from './lazy'
import { ThreadCardsContext, type ThreadCardsTarget } from './design/ThreadCards'
import { useDesignRecord } from '../lib/use-designs'
import { useDesignsAhead } from '../lib/use-designs-ahead'
import { newestDesign, oldestWaiting } from '../lib/feature-ui/designs'
import { DocReader } from './DocReader'
import { DetailsView } from './inspector/Inspector'
import { FeatureFacts } from './inspector/FeatureFacts'
import { DriveChatNotice } from './review/DriveChatNotice'
import { FeatureDriveView } from './review/FeatureDriveView'
import { unsentNotes } from './review/SendToAgent'
import { copyText } from './workspace/copy-text'
import { useMoveToEpic } from './move-to-epic'
import { FeatureChat } from './workspace/FeatureChat'
import { useFeatureWorkers, useWorkerHeader, workerInFront } from './workers/WorkerChat'
import { workersAtWork } from '../lib/workers'
import { useStandingNotices } from './workspace/use-standing-notices'
import { ScenarioChatContext } from './chat/ScenarioChat'
import { useFeatureChatColumn } from './chat/use-feature-chat-column'
import { FeaturePanel, PanelSplit, PanelToggle, usePanel } from './workspace/FeaturePanel'
import { HeaderAction } from './workspace/HeaderAction'
import { useFeaturePullRequest, withPullRequest } from './workspace/FeaturePullRequest'
import { EpicPullRequestButton } from './EpicMainBar'
import { DropdownMenuItem } from '../ui/dropdown-menu'
import { usePanelShow } from './workspace/use-panel-show'
import { BlocksLine, DependenciesRow } from './workspace/FeatureDependencies'
import { FeatureHeader } from './workspace/FeatureHeader'
import { FeatureSkeleton } from './workspace/FeatureSkeleton'
import { startingShown, useStartDraft } from './workspace/use-start-draft'
import { cachedFeatureRow } from '../lib/prefetch-feature'
import { ACTION_ICON, NextStepBar } from './workspace/NextStepBar'
import { FeatureStatusLine, StopAgentDialog } from './workspace/FeatureStatusLine'
import { DrivePrerequisitesNotice } from './review/DrivePrerequisitesNotice'
import { featureStatus, headerActions, mainChatWorking, type HeaderActions } from '../lib/feature-ui/status-line'
import { ScenarioPickerContent } from './review/ScenarioPicker'
import { scenarioMenu, testDriveLabel } from '../lib/feature-ui/scenarios'
import { useResumeFailedAlert } from './workspace/use-resume-failed-alert'
import { useIsPhone } from '../lib/use-phone'
import { PhoneChatBar, PhoneViewScreen } from './phone/PhoneChatBar'
import { backInApp } from '../lib/use-history-sync'
import { rememberWorkerInFront } from '../lib/last-place'
import { featurePhoneStatus, phoneViewChoices, phoneViewOf } from './phone/phone-views'

export { FeatureCrash } from './workspace/FeaturePanes'

/** The page's root: a column filling the content panel. */
const FRAME = 'flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface'

/**
 * The feature page — the page every feature lives on (DESIGN.md §Frame, §Page
 * anatomy), chat-first (design-mode decisions 4, 5), rendered inside the
 * shell's content panel:
 *
 *   the one header row (decision 12) — progress glyph + title · the quiet
 *              status line, then the need's button (or Stop while
 *              something runs), Merge & ship quiet beside it, the New
 *              thread "+", "…" with everything else, and the panel toggle
 *              (you-always-know-what-s-waiting decisions 1, 6, 7)
 *   the chat — the feature's live session (`FeatureChat`), filling the page,
 *              with the page's notices atop it and its standing warnings on
 *              the composer's notice strip
 *   one panel — on the right when open, one view at a time: History
 *              (old tickets, read only), Details, and Design or Drive while
 *              they run (the-feature-s-right-panel decisions 14, 17)
 *
 * There is no Go and no phase: the agent starts workers from the chat. The
 * panel opens from the header's toggle (at its last view), from the agent's
 * `panel.show` (`show_panel`), and from runcastle only as the
 * result of the human's own Test drive click. A draft has no chat, so its body
 * is the page, its next step in its header.
 */
export function Workspace({
  featureId,
  view: viewProp,
  onViewChange,
  guidance,
  driving,
  onDriveChange,
  onOpenThread,
  onDeleted,
  onBackToList,
  workerRequest = null,
  onConsumeWorkerRequest,
  onOpenWorkerChat,
}: {
  featureId: string
  /** The panel view beside the chat, or `chat` for none — the shell's, so the address bar can name it. */
  view: FeatureView
  onViewChange: (view: FeatureView) => void
  guidance: boolean
  driving: DriveState | null
  onDriveChange: (d: DriveState | null) => void
  /** Open an Orchestrator thread: the header's first crumb, the thread holding this feature. */
  onOpenThread?: (threadId: string) => void
  /**
   * The feature was deleted from this page's own menu: leave it. Without one,
   * the page's menu offers no Delete (the sidebar's still does).
   */
  onDeleted?: () => void
  /** On a phone, the chat bar's Back: the list. */
  onBackToList?: () => void
  /** A worker's chat the shell asked for (the drive slot's agent card): brought to the front once listed. */
  workerRequest?: { featureId: string; workerId: string } | null
  onConsumeWorkerRequest?: () => void
  /** Open a worker's chat on its feature's page, this one or another (triage-batch decision 16). */
  onOpenWorkerChat?: (featureId: string, workerId: string) => void
}) {
  const phone = useIsPhone()
  const utils = trpc.useUtils()
  const queryClient = useQueryClient()
  const toast = useToast()
  const q = trpc.feature.get.useQuery({ id: featureId }, { refetchInterval: useLivePoll(), select: startingShown })
  const resumeFailed = useResumeFailedAlert(featureId)
  // The merge confirmation has to know two things the feature row cannot tell
  // it: whether a merge conflict is standing (findings F8) and when this
  // branch was last test-driven (F21, decision 8a). Both live in the event
  // feed, same query key as every other reader, so this shares one poll.
  const events = useEventLog(featureId)
  const conflict = unresolvedMergeConflict(events)
  const drivenAt = lastTestDriveAt(events)
  const poll = useLivePoll()
  // What the merge confirmation reports, read only while it is open: commit
  // and file scale from git for its "what lands" row (decision 31a), the
  // human's open notes, the review's freshness (decision 19d) and the scope the
  // spec deliberately deferred (decisions #7). The same query keys the review
  // view reads, so a dialog over that view shares its fetches.
  const [confirmMerge, setConfirmMerge] = useState(false)
  const delta = trpc.feature.mergeDelta.useQuery(
    { featureId },
    { refetchInterval: useLivePoll(5000), enabled: confirmMerge },
  )
  const notes = trpc.notes.list.useQuery({ featureId }, { enabled: confirmMerge })
  // Every note is `open` now; what is worth a warning is a note never sent to the agent.
  const openNotes = notes.data ? unsentNotes(notes.data).length : undefined
  const artifacts = useReviewArtifacts(featureId, confirmMerge)
  const stamped = stampedReview(artifacts.data ?? [], q.data?.tickets ?? [])
  const reviewFreshness = freshness(
    stamped,
    { landedSince: stamped?.landedSince ?? 0 },
    verificationState(q.data?.tickets ?? []),
  )
  const specRelPath = q.data ? specDocPath(q.data) : undefined
  const specQ = trpc.docs.read.useQuery(
    { featureId, relPath: specRelPath ?? 'spec.md' },
    { enabled: confirmMerge && !!specRelPath },
  )
  const laterLaps = deferredScope(specQ.data?.content)
  // A preparation dry run or another feature's drive can hold this project's
  // drive slot (decision 9), which only the server's drive info knows; the
  // chat's standing warnings read this same answer.
  const projectId = q.data?.feature.projectId
  // Same key the sidebar polls: the name of the epic this feature came from.
  const projectThreads = trpc.thread.list.useQuery(
    { projectId: projectId ?? '' },
    { enabled: !!projectId, refetchInterval: poll },
  )
  // "Move to an epic" in the "⋯" menu, for a feature with no epic (an-epic-can-take-a-feature-that-has-no-epic).
  const moveToEpic = useMoveToEpic(projectId)
  const driveQ = trpc.feature.driveInfo.useQuery(
    { projectId: projectId ?? '' },
    { enabled: !!projectId, refetchInterval: poll },
  )
  // The status line's inputs (`the-feature-lead-runs-rounds` decision 21): the
  // agent's ready declarations, and the workers at work (Stop cancels their turns).
  const workers = useFeatureWorkers(featureId)
  const workersWorking = workersAtWork(workers)
  const declarationsQ = trpc.feature.readyDeclarations.useQuery({ featureId }, { refetchInterval: poll })
  const declared = (declarationsQ.data?.length ?? 0) > 0
  // A lone feature's pull request (open-a-pull-request-instead-of-merging): while
  // it is open it is the feature's state, and Merge gives it its place. Above
  // the page's early returns, as every hook is.
  const pr = useFeaturePullRequest({
    projectId,
    feature: q.data?.feature,
    pullRequest: q.data?.pullRequest,
    inEpic: !!q.data && !!epicBaseOf(q.data.feature, projectThreads.data ?? []),
    step: q.data?.busy?.kind === 'opening' ? q.data.busy.step : null,
    onChanged: () => {
      void utils.feature.get.invalidate({ id: featureId })
      void utils.feature.list.invalidate()
      void utils.events.invalidate()
    },
  })
  // What a drive of this feature can land on (drive-scenarios decision 7), for
  // the Test drive split button. A drive is offered once the agent declared
  // ready, and the list is two git reads, so it waits for a declaration.
  const scenariosQ = trpc.feature.driveScenarios.useQuery(
    { projectId: projectId ?? '', featureId },
    { enabled: !!projectId && declared, refetchInterval: useLivePoll(5000) },
  )
  const startMenu = scenarioMenu(scenariosQ.data?.scenarios ?? [], {
    withOwnSection: true,
    runnerConfigured: scenariosQ.data?.runnerConfigured ?? false,
    handedAtReady: scenariosQ.data?.handedAtReady ?? false,
  })
  // What this host is missing to record a drive's walkthrough — said where a
  // drive starts, and only then (decision 24). The server caches the probe.
  const drivePrereqs = trpc.project.drivePrerequisites.useQuery(
    { projectId: projectId ?? '' },
    { enabled: !!projectId },
  )
  // A parked draft picks its base at Start, not at creation (decision 3), so the
  // branch list is read HERE — Start fires from the next-step bar, and the base
  // has to be readable at that click, not buried in the body that shows the
  // picker beside it. Only fetched for a draft; every other feature already has a branch.
  // One archived as a draft keeps the draft's page, its next step Unarchive.
  const isDraft = neverStarted(q.data?.feature)
  const shipped = q.data?.feature.status === 'shipped'
  const branchesQ = trpc.project.branches.useQuery(
    { projectId: projectId ?? '' },
    { enabled: !!projectId && isDraft },
  )
  // An explicit pick from the bar's branch menu, stamped with the
  // feature it was made on — this component is not remounted between features,
  // so an unstamped pick would follow the user to the next draft and quietly
  // fork it off a branch they chose for a different idea. No pick (or a stale
  // one) means the client default: the current checkout, and nothing at all when
  // that checkout is not a base a feature can fork from (decision 8). An
  // up-next draft whose dependencies merged into different branches gets no
  // default either: there is no safe guess (waiting-is-not-backlog decision 4).
  const [draftPick, setDraftPick] = useState<{ featureId: string; base: string } | null>(null)
  const noDefaultBase = upNextBasesDiffer(q.data?.upNextProblem ?? null)
  const effectiveDraftBase =
    (draftPick?.featureId === featureId ? draftPick.base : '') ||
    (branchesQ.data && !noDefaultBase ? defaultBaseBranch(branchesQ.data) : '')
  // Why Start has no base to send, when it has none — read by the bar, which
  // warns on the picker and says so on the disabled button.
  const draftBaseMissing: DraftBaseMissing | undefined =
    !isDraft || effectiveDraftBase ? undefined : branchesQ.data ? 'unpicked' : 'loading'
  // The feature's design record: the dots on the panel toggle and the Design
  // tab (designs-and-the-plan-get-their-own-place decision 11), and the
  // designs the merge dialog names as still waiting (decision 21).
  const record = useDesignRecord(featureId, !!q.data && !isDraft)

  // The panel (decision 8): the views the feature's facts offer, and the one
  // open — the shell's, shown only while it is still offered (a drive that
  // stopped takes its view with it). Design is offered on every feature not
  // shipped, its home the list; opening a design starts its server.
  // Only the human's own drive (triage-batch decisions 5, 15): during the Review
  // worker's drive the feature reads as a worker at work, with no Stop drive and
  // no "the agent can't land its own edits" line.
  const isDriving = humanDriving(driving, featureId)
  // A Test drive click is the drive's page at once, before the server answers.
  const [driveStarting, setDriveStarting] = useState(false)
  const requested = viewProp === 'chat' ? null : viewProp
  const driveActive = isDriving || driveStarting || (driveQ.data?.featureId === featureId && driveQ.data.state !== 'idle')
  const views = q.data
    ? availableViews({
        isDraft,
        hasTickets: q.data.tickets.length > 0,
        shipped,
        driveActive,
      })
    : []
  const panel = usePanel(requested && views.includes(requested) ? requested : null, onViewChange)
  const tabs = panelTabs(views)
  // The designs waiting for the human are made ready while they are here (designs-open-ready).
  useDesignsAhead({
    featureId,
    designs: record.designs,
    active: q.data?.feature.status === 'active',
    phone,
    designOpen: panel.state.view === 'design' && panel.state.path !== undefined,
  })
  // What is new to the human: a design not opened since it was last shown (decision 11).
  const fresh = tabs.filter((v) => v === 'design' && !!record.designs?.some((d) => d.isNew))
  // The agent's `show_panel`, for a view this feature offers.
  usePanelShow(events, featureId, (request) => {
    const offered = views.includes(request.view)
    // A drive is the page: the agent does not take the human away from it.
    if (offered && panel.state.view !== 'drive') panel.dispatch({ type: 'open', ...request, origin: 'agent' })
  })
  // What the plan and design cards in the chat open. One value while nothing
  // it names changes: a fresh object each render changed this context above
  // the whole chat, and React walked every message for its readers on each
  // streamed chunk (a-faster-web-app).
  const dispatchPanel = useRef(panel.dispatch)
  dispatchPanel.current = panel.dispatch
  // "Drive this" on a review package in the chat; set once the drive's start is known, below.
  const driveScenarioRef = useRef<(file: string) => void>(() => {})
  const cardsTarget = useMemo<ThreadCardsTarget>(
    () => ({
      featureId,
      onOpenDetails: () => dispatchPanel.current({ type: 'open', view: 'details', origin: 'human' }),
      onOpenDesign: (path) => dispatchPanel.current({ type: 'open', view: 'design', path, origin: 'human' }),
      // The phone has no design list (decision 16): its cards open designs only.
      ...(phone ? {} : { onOpenDesignList: () => dispatchPanel.current({ type: 'designList' }) }),
      onDriveScenario: (file) => driveScenarioRef.current(file),
    }),
    [featureId, phone],
  )
  // The chat column (chat-as-web-components decision 7): every thread of the
  // feature, one in front — the drive errand's scenario chat comes to the
  // front when an errand opens it.
  const column = useFeatureChatColumn({
    featureId,
    sessions: q.data?.sessions ?? [],
    driveSessionId: driveQ.data?.featureId === featureId ? driveQ.data.scenarioSessionId : undefined,
  })
  // The feature's threads live in the sidebar, under its row
  // (threads-in-the-sidebar); a draft has none to show.
  usePublishSidebarThreads(
    isDraft || !q.data
      ? null
      : {
          scope: { featureId },
          threads: column.threads,
          current: column.current,
          pick: column.pick,
          newThread: column.newThread,
          ...(column.scenario.sessionId && column.scenario.listed
            ? { errand: { threadId: column.scenario.sessionId, close: column.scenario.close } }
            : {}),
        },
  )
  const inFrontTitle = column.threads.find((t) => t.id === column.current)?.title
  // A worker's chat in front: the header shows its status and actions in place of the feature's own.
  const workerHeader = useWorkerHeader(
    workerInFront(workers, column.threads, column.inFront !== column.main ? column.inFront : null),
  )
  // Which worker's chat is in front, so switching back to this project brings
  // it forward again (each-project-reopens-where-you-left-it decision 2).
  const frontWorkerId =
    column.inFront !== column.main ? (workers.find((w) => w.id === column.inFront)?.id ?? null) : null
  const slug = q.data?.feature.slug
  useEffect(() => {
    if (projectId && slug) rememberWorkerInFront(projectId, { id: featureId, slug }, frontWorkerId)
  }, [projectId, slug, featureId, frontWorkerId])
  // The page's root, where Reply finds the composer to put the cursor in.
  const frame = useRef<HTMLElement>(null)
  // A started, unshipped feature takes new workers with no assignment: the
  // feature row's "+", the palette's entry and Ctrl+Shift+O (interactive-workers
  // decision 7). The shortcut works from anywhere on the page, the composer
  // included, so it listens in the capture phase, before any field can keep
  // the key to itself.
  const threadable = q.data?.feature.status === 'active'
  const newThread = column.newThread
  useEffect(() => {
    if (!threadable) return
    const onKey = (e: KeyboardEvent) => {
      if (!isNewThreadHotkey(e)) return
      e.preventDefault()
      newThread()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [threadable, newThread])

  // Settles once the refetches land, for a mutation that must stay pending
  // until the page shows what it caused.
  const refresh = () =>
    Promise.all([
      utils.feature.get.invalidate({ id: featureId }),
      utils.feature.list.invalidate(),
      // The timeline too, and not as an afterthought: the bar's conflict banner and
      // its drive-taken stamp are derived from the event log, so a mutation that
      // refreshed only the feature row would leave the thing it just caused
      // waiting on the push pipe to become visible.
      utils.events.invalidate(),
    ])
  const invalidate = () => {
    void refresh()
  }

  // Every session this page launches lands on the chat once it is up
  // (one-chat-layout-everywhere decision 3) — the bar's Chat, a draft's Start,
  // every road into the next lap and fix drive.
  const landOnChat = useLandOnChat(featureId)
  const launched = () => {
    invalidate()
    landOnChat()
  }
  const launch = trpc.feature.launchSession.useMutation({ onSuccess: launched, onError: (e) => toast.push(e.message) })
  // The main chat's start, by its first message or by Start on a new feature.
  // Already on the chat, so nothing lands; the caller says why it failed.
  const startChat = trpc.feature.launchSession.useMutation({ onSuccess: invalidate, onError: () => undefined })
  // Stop, the status row's primary while workers work (burns-become-workers decision 15).
  const [confirmStop, setConfirmStop] = useState(false)
  const stopAgent = trpc.feature.stop.useMutation({
    onSuccess: () => {
      invalidate()
      void utils.worker.list.invalidate({ featureId })
      toast.push('stopped — nothing new starts until you reply to the agent', 'info')
    },
    onError: (e) => toast.push(e.message),
  })
  // The end half of every end-and-proceed compound (decision 4). No surface
  // refuses a click because a terminal is live any more: the label says the
  // session will be closed, and this is the close it promised.
  const endSession = trpc.feature.endSession.useMutation({
    onError: (e) => toast.push(e.message),
  })
  // The Fix-drive worker, sent at the environment a drive's setup command died
  // in — the stage offers the same press from inside the failure it explains.
  // Its chat comes to the front of the column (drive-chats-become-workers decision 11).
  const fixDrive = trpc.feature.fixDrive.useMutation({
    onSuccess: ({ sessionId }) => {
      launched()
      column.pick(sessionId)
    },
    onError: (e) => toast.push(e.message),
  })
  // Switches this feature's running drive to another scenario: "Drive this" on a package.
  const switchScenario = trpc.feature.runScenario.useMutation({ onError: (e) => toast.push(e.message) })
  const testDrive = trpc.feature.testDrive.useMutation({
    onSuccess: (res, vars) => {
      // A drive takes and releases the branch and stamps the timeline; the bar
      // and the review body read all of it back through these queries.
      invalidate()
      // The project's own setup/teardown command failed. Surfaced first and as
      // an error: everything below is advisory, but a failed setup means the
      // app you are about to open probably is not running. The command's output
      // is in the timeline — the toast names which setting failed, never the
      // command's text (the-drive-s-setup-never-prints-secrets-either decision 4).
      if (res.hookFailure) {
        const f = res.hookFailure
        toast.push(
          `${f.phase === 'setup' ? 'Test drive setup' : 'Test drive teardown'} failed: the “${driveHookSetting(f.phase).label}” command${
            f.timedOut ? ' timed out' : ` exited ${f.exitCode ?? 'without a code'}`
          } — see the timeline for its output`,
        )
      }
      // Git switches files; it cannot switch the dev database. When the drive's
      // branch carried migrations this one does not have, whatever was migrated
      // during the drive is still applied — and the next `migrate` reports drift
      // with nothing to connect it back to the test drive. Say so now, while the
      // cause is still obvious, and hand over the project's own reset command.
      // Never run it: a dev database can hold hand-built state.
      if (res.dbDrift) {
        toast.push(
          res.dbDrift.resetCommand
            ? `Migrations differ between the branches — your dev database may be ahead. Rebuild it with: ${res.dbDrift.resetCommand}`
            : 'Migrations differ between the branches — your dev database may be ahead. Set a database reset command in settings for a one-line fix here.',
          'info',
        )
      }
      if (res.carriedChanges?.length) {
        toast.push(
          `${res.carriedChanges.length} uncommitted file(s) came back with you onto ${res.branch}`,
          'info',
        )
      }
    },
    onError: (e) => toast.push(e.message),
  })
  // Settled, not success: a merge that hits a conflict is a REJECTED call, and
  // the conflict banner is derived from the event the server logged on its way
  // out (`unresolvedMergeConflict`). Invalidating here is what makes the banner
  // appear on the click that caused it, instead of only when the push pipe
  // delivers — the reported "I have to refresh to see the conflict".
  const merge = trpc.feature.merge.useMutation({
    onSettled: invalidate,
    onError: (e) => toast.push(e.message),
  })
  const unarchive = trpc.feature.unarchive.useMutation({
    onSuccess: () => {
      invalidate()
      toast.push('feature unarchived', 'success')
    },
    onError: (e) => toast.push(e.message),
  })
  // Start a parked draft (decision 7): the server cuts the branch, commits the
  // brief and activates the feature, and the grill session is chained after it
  // best-effort — mirroring the New Feature form's create-then-launch. A parked
  // quick change skips the chat: it lands ready to Burn, as a started one does.
  // A failure leaves the draft intact and startable, so the toast is the whole
  // recovery.
  // A draft's Waits-on row (ADR-0013): candidates come from the rail's own list
  // query, and a refusal is rejected back to the row, which says it inline. The
  // Starts-when-this-ships line reads it too, for what else each up-next
  // dependent waits on.
  const startsUpNext = !!q.data?.blocks.some((b) => b.upNext)
  const projectList = trpc.feature.list.useQuery(
    { projectId: projectId ?? '' },
    { enabled: !!projectId && (isDraft || startsUpNext) },
  )
  const setDependencies = trpc.feature.setDependencies.useMutation({
    onSuccess: invalidate,
    // No toast: the row already says the refusal inline, and without a handler
    // here the MutationCache safety net would repeat it raw (backticks and all).
    onError: () => undefined,
  })
  // Start when ready / Move to backlog (waiting-is-not-backlog decision 8): the
  // mark only — nothing starts on this click.
  const setUpNext = trpc.feature.setUpNext.useMutation({
    onSuccess: invalidate,
    onError: (e) => toast.push(e.message),
  })
  // "Involve me in" (how-involved-am-i decision 3): the header's picker saves
  // through it, quietly, since the picker itself shows the new level.
  const involvement = useSetInvolvement()
  // A draft's Start launches its chat at once, landing on the running agent
  // (a-new-feature-waits-for-start decision 4). It holds the chat until the
  // feature reads the new session, so the waiting screen never shows between.
  // A refused launch leaves a started feature that never ran: its chat opens
  // on Start with the refusal under it (decision 11).
  // One Start, and the lead launches as the feature's level says (`startPurposeFor`):
  // at "Everything" it opens and asks first; below it, it plans and builds alone.
  // The page reads as started and lands on the chat on the click; a refused
  // start puts the draft back (clicks-respond-at-once decision 4).
  const level: Involvement | undefined = q.data?.feature.involvement
  const startPurpose = level ? startPurposeFor(level) : undefined
  const asLevel = startPurpose ? { purpose: startPurpose } : {}
  const start = useStartDraft(featureId, { purpose: startPurpose, refresh, report: toast.push })
  // So is one refused after Accept answered (features-start-faster decision 2).
  const launchRefusal = start.refusal ?? (isDraft ? undefined : (q.data?.startFailed ?? undefined))
  // The resolve launch, shared with the conflict card below so the two brief the
  // agent identically (decisions #10) — and so the bar's primary can end a live
  // session on the way in rather than hiding until the human ends it themselves.
  const resolveConflict = useResolveConflict(featureId, q.data?.feature.branch ?? '')
  // What the Review view warned about, standing on the chat's notice strip (decision 21).
  const standing = useStandingNotices({
    full: q.data,
    events,
    conflict,
    drive: driveQ.data,
    driveUp: driveActive,
    resolveConflict,
    openWorkerChat: (owner, workerId) => openWorkerChat(owner, workerId),
  })

  const [deleteOpener, setDeleteOpener] = useState<RefObject<HTMLButtonElement | null> | null>(null)
  const archive = trpc.feature.archive.useMutation({
    onSuccess: () => {
      invalidate()
      toast.push('feature archived', 'success')
    },
    onError: (e) => toast.push(e.message),
  })
  const del = trpc.feature.delete.useMutation({
    onSuccess: () => {
      void utils.feature.list.invalidate()
      setDeleteOpener(null)
      onDeleted?.()
    },
    onError: (e) => toast.push(e.message),
  })

  /**
   * Bring one of the feature's threads to the front of the chat column, giving
   * the column back if the panel or the drive has the whole page.
   */
  const bringForward = (threadId: string) => {
    column.pick(threadId)
    const v = panel.state.view
    if (v === 'drive' || (v && panel.state.share >= 1)) panel.dispatch({ type: 'close' })
  }

  /**
   * The status's click (a-simpler-feature-top-bar decision 10): bring the chat
   * it waits in forward and land on what it refers to there. A jump into
   * another chat waits for that chat's own rows.
   */
  const cancelJump = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelJump.current?.(), [])
  const goToStatus = (threadId: string, lands: 'message' | 'package') => {
    const root = frame.current
    if (!root) return
    cancelJump.current?.()
    const skip = column.current === threadId ? undefined : rowsShown(root)
    bringForward(threadId)
    cancelJump.current = jumpInChat(root, lands, skip ? { skip } : {})
  }

  // The shell asked for one of this feature's workers (the drive slot's agent
  // card): it comes to the front once the thread list holds it. Above the
  // loading return, so the hook runs on every render.
  const requestedWorker = workerRequest?.featureId === featureId ? workerRequest.workerId : null
  const requestedListed = !!requestedWorker && column.threads.some((t) => t.id === requestedWorker)
  useEffect(() => {
    if (!requestedWorker || !requestedListed) return
    bringForward(requestedWorker)
    onConsumeWorkerRequest?.()
    // bringForward is rebuilt each render; the request is what this answers.
  }, [requestedWorker, requestedListed])
  if (q.isLoading) {
    const cached = cachedFeatureRow(queryClient, featureId)
    return (
      <section className={FRAME}>
        {/* Its title from the list row already read, while the page loads (clicks-respond-at-once decision 3). */}
        <FeatureSkeleton
          title={cached?.title}
          epic={cached && onOpenThread ? epicCrumb(cached, projectThreads.data ?? [], onOpenThread) : null}
        />
      </section>
    )
  }
  // Hard error ONLY when there was never data (first load failed). When a
  // refetch fails AFTER data exists (server restart mid-session), TanStack Query
  // keeps the last-good `data` alongside `error` — keep rendering it so the
  // embedded terminal stays MOUNTED (its own reconnect strip + scrollback replay
  // depend on surviving the outage) and show a quiet offline word instead. The
  // 1.5s refetchInterval keeps polling through the error, so it self-clears the
  // moment the server is back.
  if (!q.data) {
    return (
      <section className={FRAME}>
        <PageTopbar />
        <Page>
          <DimLine>Could not load the feature{q.error ? `: ${q.error.message}` : ''}</DimLine>
        </Page>
      </section>
    )
  }
  const offline = !!q.error

  const full = q.data
  const feature = full.feature
  // Its epic first, when it has one to open.
  const epicHeaderCrumb = onOpenThread ? epicCrumb(feature, projectThreads.data ?? [], onOpenThread) : null
  // Only a chat other than the main one is named after the title (a-simpler-feature-top-bar decision 1).
  const threadCrumb = isDraft || column.inFront === column.main ? undefined : inFrontTitle
  const ns = nextStep(full, { ...(draftBaseMissing ? { draftBaseMissing } : {}) })
  // The terminal the resolve compound has to close on its way in — one read, so
  // the bar's "End session & resolve" and the click that follows it can never be
  // about different sessions.
  const liveSession = activeSession(full.sessions)
  // What the server says a merge or archive is doing, read off the feature so a
  // reload mid-merge still shows it (merge-answers-right-away decisions 2, 3).
  const serverBusy = full.busy
  // A Start pressed here, or one still running after a routing card's Accept (features-start-faster decision 1).
  const starting = start.starting || serverBusy?.kind === 'starting'
  const merging = merge.isPending || serverBusy?.kind === 'merging'
  const mergeStep = serverBusy?.kind === 'merging' ? serverBusy.step : 'Merging…'
  const withMergeStep = (a: NextAction): NextAction => (merging && a.kind === 'merge' ? { ...a, label: mergeStep } : a)
  const busy =
    serverBusy?.kind === 'merging' ||
    // While the branch is cut; the lead's launch after it holds only the chat's own Start.
    start.cutting ||
    serverBusy?.kind === 'starting' ||
    launch.isPending ||
    testDrive.isPending ||
    merge.isPending ||
    fixDrive.isPending ||
    unarchive.isPending ||
    setUpNext.isPending ||
    endSession.isPending ||
    resolveConflict.pending

  /**
   * The end half of the compound (decision 4): end the live terminal, if there
   * is one, and say whether the road on is clear. The order is enforced here
   * rather than server-side — the launcher's `assertSpawnable` refuses a second
   * live session outright, so the end has to have LANDED before the launch is
   * attempted, and `endSession` marks the row ended synchronously, so awaiting
   * it is enough (the same reasoning as `use-resolve-conflict`).
   *
   * A failed end aborts whatever was going to follow: its toast has already said
   * why, and a launch fired into a session that is still live would only collect
   * a second refusal.
   */
  const endLiveSession = async (): Promise<boolean> => {
    if (!liveSession) return true
    try {
      await endSession.mutateAsync({ sessionId: liveSession.id })
    } catch {
      return false
    }
    invalidate()
    return true
  }

  /**
   * The bar's constant Chat door: it lands on the feature's main thread
   * (one-chat-layout-everywhere decision 5). Opening a thread launches nothing
   * (chat-as-web-components decision 7): its first message starts the agent.
   */
  const openChat = () => landOnChat()

  /** Start this feature's drive on a scenario, or on the blank app with `null`. */
  const startDrive = (scenario: string | null) => {
    setDriveStarting(true)
    panel.dispatch({ type: 'follow', click: 'testDrive' })
    testDrive.mutate(
      { featureId, action: 'start', ...(scenario ? { scenario } : {}) },
      {
        onSuccess: (res) => {
          invalidate()
          if (res.ok && res.branch) onDriveChange({ featureId, branch: res.branch })
          else if (!res.ok) {
            toast.push(res.deniedReason ?? 'test drive denied')
            panel.dispatch({ type: 'close' })
          }
        },
        onError: () => panel.dispatch({ type: 'close' }),
        onSettled: () => setDriveStarting(false),
      },
    )
  }

  /**
   * "Drive this" on a review package (ready-hands-you-what-to-test decision
   * 12): the same start-or-switch as the drive's own picker. With this
   * feature's drive running it switches the drive to `file`; with none it
   * starts one there. Either way the drive view opens. An agent's drive that
   * holds the slot refuses it, as it refuses the Test drive button.
   */
  const driveScenario = (file: string) => {
    const action = packageDriveAction({ refusal: driveRefusal, driving: isDriving && !!projectId })
    if (action.kind === 'refuse') {
      toast.push(action.reason)
      return
    }
    if (action.kind === 'start' || !projectId) {
      startDrive(file)
      return
    }
    panel.dispatch({ type: 'open', view: 'drive', origin: 'human' })
    switchScenario.mutate(
      { projectId, file },
      {
        onSuccess: (res) => {
          void utils.feature.driveInfo.invalidate()
          if (!res.ok) toast.push(res.denied)
        },
      },
    )
  }
  driveScenarioRef.current = driveScenario

  /**
   * Stop this feature's drive. Rejects when the stop fails, which the mutation
   * has already said in a toast; sending notes waits on it (decision 8).
   */
  const stopDrive = () =>
    testDrive.mutateAsync({ featureId, action: 'stop' }).then(() => {
      invalidate()
      onDriveChange(null)
      // Stop lands on the chat at once, not when the drive's poll catches up.
      if (panel.state.view === 'drive') panel.dispatch({ type: 'close' })
    })

  /** Open a worker's chat: in this page's column when it is this feature's, else on its own feature's page. */
  const openWorkerChat = (ownerFeatureId: string, workerId: string) => {
    if (ownerFeatureId === featureId) bringForward(workerId)
    else onOpenWorkerChat?.(ownerFeatureId, workerId)
  }

  const runAction = (kind: ActionKind) => {
    switch (kind) {
      case 'startDraft':
        // Send the base the body is SHOWING, not just an explicit pick: omitting
        // it falls back to the checkout's current branch server-side, which is
        // not necessarily what the picker has on screen. The bar's Start is
        // disabled while this is empty, so it never sends nothing.
        start.start(effectiveDraftBase)
        break
      case 'markUpNext':
        setUpNext.mutate({ featureId, upNext: true })
        break
      case 'moveToBacklog':
        setUpNext.mutate({ featureId, upNext: false })
        break
      case 'chat':
        openChat()
        break
      // Stop is ending the run: nobody is attending it (decision 9). Only the
      // self-planning run it was offered for — never a lead woken in its place.
      case 'stopSelfPlan':
        if (liveSession && isSelfPlanRun(liveSession)) void endLiveSession()
        break
      // The click opens the confirmation; the dialog's Stop is what stops.
      case 'stopAgent':
        setConfirmStop(true)
        break
      case 'unarchive':
        unarchive.mutate({ featureId })
        break
      // The split button's main click: the feature's first own scenario, or the
      // blank app when it has none (drive-scenarios decision 7).
      case 'testDriveStart':
        startDrive(startMenu.defaultScenario?.file ?? null)
        break
      case 'testDriveStop':
        void stopDrive().catch(() => undefined)
        break
      // A drive whose setup command died: an agent reads the failure on the
      // human's machine and repairs the environment, with the branch left
      // checked out because that is the state it needs.
      case 'fixDrive':
        fixDrive.mutate({ featureId })
        break
      // The click opens the confirmation; `runMerge` below is what actually
      // merges (findings F21 — the pipeline's most irreversible action had no
      // confirmation at all).
      case 'merge':
        setConfirmMerge(true)
        break
      case 'newThread':
        column.newThread()
        break
      // A kind with no case above is a button that does nothing on click, and
      // nothing says so — the bug this switch shipped with. `never` makes the
      // omission a typecheck error instead of a dead button.
      default:
        kind satisfies never
    }
  }

  const runMerge = () => {
    merge.mutate(
      { featureId },
      {
        onSuccess: (res) => {
          invalidate()
          setConfirmMerge(false)
          if (res.ok) {
            onDriveChange(null)
            // The merge commits locally and pushes nothing: say so, not "shipped".
            toast.push(`Merged into ${res.base ?? feature.baseBranch ?? 'the base branch'} on this machine — nothing was pushed`, 'success')
          } else if (res.conflict) {
            const n = res.files.length
            toast.push(
              n > 0
                ? `merge conflict in ${n} file${n === 1 ? '' : 's'} — resolve below and retry`
                : 'merge conflict — resolve below and retry',
            )
          }
        },
      },
    )
  }

  // ---- the frame (DESIGN.md §Frame, §Page anatomy) ----

  const shown = panel.state.view
  const labelOf = (v: PanelView) => PANEL_VIEW_LABEL[v]

  const mergedAt = shipped ? shippedAt([...events]) : null
  const factList: Array<MetaItem | false> = [
    isDraft
      ? { phase: 'draft', text: `Added to backlog ${relTimeAgo(feature.createdAt)}` }
      : mergedAt
        ? { tone: 'success', text: `Merged ${relTimeAgo(mergedAt)}` }
        : { text: `Started ${relTimeAgo(feature.createdAt)}` },
    // No ticket count here (d6e): the ticket ledger's own count line, next to
    // the tickets, states it; the status rows state it after.
    feature.status === 'archived' && { tone: 'neutral', text: 'Archived' },
    // Workers and folders still going after a merge or archive (decision 3); gone when they are.
    serverBusy?.kind === 'cleaning' && { icon: <Spinner size="sm" />, text: 'Cleaning up…' },
  ]
  const facts = factList.filter((f): f is MetaItem => !!f)

  const moveItem = moveToEpic.itemFor(feature)
  const menuActions: FeatureAction[] = [
    {
      key: 'copy-link',
      label: 'Copy link',
      onSelect: () =>
        copyText(
          window.location.origin +
            pathFor({ kind: 'feature', projectId: feature.projectId, featureSlug: feature.slug }),
          toast,
        ),
    },
    ...(!isDraft && feature.branch
      ? [{ key: 'copy-branch', label: 'Copy branch name', onSelect: () => copyText(feature.branch, toast) }]
      : []),
    // A feature with no epic, a draft or in progress (an-epic-can-take-a-feature-that-has-no-epic decision 5).
    ...(moveItem ? [moveItem] : []),
    // A draft is never offered Archive here; its epic's agent can archive one (an-epic-s-agent-can-change-its-drafts decision 5).
    ...(feature.status === 'archived'
      ? [{ key: 'unarchive', label: 'Unarchive', onSelect: () => unarchive.mutate({ featureId }) }]
      : feature.status !== 'draft'
        ? [{ key: 'archive', label: 'Archive', onSelect: () => archive.mutate({ featureId }) }]
        : []),
    // Delete is non-shipped only, and only where the page can leave the
    // feature it just deleted (the shell's `onDeleted`).
    ...(onDeleted && feature.status !== 'shipped'
      ? [
          {
            key: 'delete',
            label: 'Delete…',
            danger: true,
            onSelect: (ref: RefObject<HTMLButtonElement | null>) => setDeleteOpener(ref),
          },
        ]
      : []),
  ]

  // The one status line (decisions 21, 24) takes the row's left column on every
  // started feature, and picks the row's one primary; a parked draft keeps the
  // bar's own sentence, since nothing has been planned with anyone yet.
  const ownStatus = isDraft
    ? undefined
    : featureStatus({
        feature,
        need: full.need,
        working: full.working,
        workersWorking,
        agentWorking: mainChatWorking(column.mainState, liveSession),
        driving: isDriving,
        // A start below "Everything" plans by itself from the click on, before
        // the run is even launched, so the start counts as planning too.
        selfPlanning:
          (!!liveSession && isSelfPlanRun(liveSession)) ||
          (!!startPurpose &&
            (starting || (startChat.isPending && startChat.variables?.purpose === startPurpose))),
        declared,
        limitUntil: full.limitUntil,
      })
  const status = ownStatus && withPullRequest(ownStatus, pr.request, feature.branch, pr.base, declared)
  const actionsBusy = busy || stopAgent.isPending
  // Stop waits for the start: a second mutate would drop the first's callbacks.
  const driveStopping = driveStarting || (testDrive.isPending && testDrive.variables?.action === 'stop')
  const testDriveSplit = {
    kind: 'testDriveStart' as const,
    label: testDriveLabel(startMenu.defaultScenario, 'Start test drive'),
    // In a narrow window the scenario's name truncates before the title does.
    tail: startMenu.defaultScenario?.name,
    menuLabel: 'Choose a scenario',
    picker: <ScenarioPickerContent menu={startMenu} onPick={startDrive} align="end" />,
  }
  // The one header row's share of the status line's actions (decision 6): the
  // primary, Merge & ship beside it, the rest for "⋯".
  // While the Review worker holds the drive slot, Test drive waits and says who
  // holds it (triage-batch decision 16); its chat opens from the note over the chat.
  const driveRefusal = agentDriveRefusal(driveQ.data, featureId)
  const refuseDrive = (a: NextAction | undefined): NextAction | undefined =>
    a && driveRefusal && a.kind === 'testDriveStart' ? { ...a, disabled: driveRefusal } : a
  const unrefused: HeaderActions = status ? headerActions(ns, status) : { overflow: [] }
  // An epic's feature merges into the epic's branch, not main: Merge's tip says
  // so (an-epic-has-its-own-branch build notes), so it never claims to ship to main.
  const epicBase = epicBaseOf(feature, projectThreads.data ?? [])
  const headerRow: HeaderActions = {
    ...unrefused,
    ...(unrefused.action ? { action: refuseDrive(unrefused.action) } : {}),
    ...(unrefused.merge && epicBase ? { merge: { ...unrefused.merge, hint: `Merge into ${epicBase}` } } : {}),
    overflow: unrefused.overflow.map((a) => refuseDrive(a)!),
  }

  // A parked draft keeps its next-step bar in its header, where its body is the page.
  const draftRow = isDraft && (
    <NextStepBar
      ns={ns}
      guidance={guidance}
      busy={actionsBusy}
      onAction={runAction}
      split={testDriveSplit}
      // Start's base; an archived draft has no Start until it is back.
      {...(feature.status === 'draft'
        ? {
            draftBranch: {
              branches: branchesQ.data?.branches,
              value: effectiveDraftBase || null,
              detected: branchesQ.data?.detected,
              missing: draftBaseMissing === 'unpicked',
              onPick: (base: string) => setDraftPick({ featureId, base }),
            },
          }
        : {})}
    />
  )
  const resumeAlert = resumeFailed.message && (
    <div className="flex items-start gap-3 rounded-md bg-danger-subtle px-3 py-2 text-sm text-danger-text" role="alert">
      <span className="min-w-0 flex-1">
        <span className="font-medium">Resume failed.</span> {resumeFailed.message}
      </span>
      <IconButton label="Dismiss" size="sm" icon={<IconX />} onClick={resumeFailed.dismiss} />
    </div>
  )
  // Said where a drive starts, and only when it applies (decision 24).
  const drivePrereqsNotice = status?.primary === 'testDriveStart' && (
    <DrivePrerequisitesNotice missing={drivePrereqs.data?.missing ?? []} />
  )
  // What the strip used to stack under the header goes atop the chat column
  // instead (decision 12): notices, not another bar.
  const chatAlerts = (
    <>
      {resumeAlert}
      {pr.closedNotice}
      {drivePrereqsNotice}
      {!shipped && (
        <DriveChatNotice
          featureId={featureId}
          driving={isDriving}
          stopping={driveStopping}
          onStop={stopDrive}
        />
      )}
    </>
  )

  // The title and its facts head the body. A draft's next step stays in its
  // header, where its body is the page.
  const bodyHeader = (
    <FeatureHeader feature={feature} isDraft={isDraft} facts={facts}>
      {isDraft && resumeAlert}
      <DependenciesRow
        isDraft={feature.status === 'draft'}
        dependsOn={full.dependsOn}
        candidates={dependencyCandidates(projectList.data ?? [], feature, full.dependsOn)}
        onChange={(dependsOn) => setDependencies.mutateAsync({ featureId, dependsOn })}
      />
      <BlocksLine
        projectId={feature.projectId}
        featureId={feature.id}
        blocks={full.blocks}
        features={projectList.data ?? []}
      />
      {draftRow}
    </FeatureHeader>
  )

  // A view is a panel column, not a page (the-feature-s-right-panel decisions
  // 2, 4): no repeated title, 24px sides; each scrolls with the panel.
  const documentView = (v: PanelView, content: ReactNode) => {
    // Rises in once per navigation — feature, view — never on a refetch.
    const routeKey = `${featureId}:${v}`
    return (
      <div key={routeKey} className="px-6 pt-5 pb-10 animate-rise-in">
        {content}
      </div>
    )
  }
  const detailsFacts = (
    <FeatureFacts
      feature={feature}
      when={mergedAt ? { label: 'Merged', value: relTimeAgo(mergedAt) } : { label: 'Started', value: relTimeAgo(feature.createdAt) }}
      dependsOn={full.dependsOn}
      blocks={full.blocks}
      // A quick feature's "Where this started": the New chat it was routed from.
      {...(onOpenThread ? { onOpenThread } : {})}
    />
  )

  const openDoc = (relPath: string) => panel.dispatch({ type: 'openDoc', doc: relPath })
  // A doc opened in a view is read in that view's place (decision 7), its way
  // back the view itself; one the feature no longer has gives the view back.
  const reading = panel.state.doc ? full.docs.find((doc) => doc.relPath === panel.state.doc) : undefined

  const panelView = (v: PanelView) => {
    if (reading)
      return (
        <DocReader
          key={`${featureId}:${v}:${reading.relPath}`}
          featureId={featureId}
          doc={reading}
          backLabel={labelOf(v)}
          onBack={() => panel.dispatch({ type: 'closeDoc' })}
        />
      )
    switch (v) {
      case 'work':
        // The tickets the feature ran before workers, read only (burns-become-workers decision 19).
        return documentView(v, <HistoryView featureId={featureId} />)
      case 'design':
        return (
          <DesignTab
            featureId={featureId}
            {...(panel.state.path ? { path: panel.state.path } : {})}
            onOpen={(path) => panel.dispatch({ type: 'open', view: 'design', path, origin: 'human' })}
            onList={() => panel.dispatch({ type: 'designList' })}
          />
        )
      // The drive is the page, not a panel (test-drive-looks-the-part decision 13).
      case 'drive':
      // An epic page's own view.
      case 'features':
        return null
      case 'details':
        return (
          <DetailsView
            featureId={featureId}
            facts={detailsFacts}
            onOpenDoc={openDoc}
          />
        )
    }
  }
  // A phone shows the chat alone, or one of its views full screen in its place;
  // Details and a drive are the computer's, so an address naming them shows the chat.
  const phoneView = phone ? phoneViewOf(shown) : null
  const chatHidden = !phone && !!shown && panel.state.share >= 1
  // The drive stays mounted while it runs, so the app is as it was left on the
  // way back.
  const onDrive = shown === 'drive' && !phone
  const driveMounted = views.includes('drive') && !phone
  // The header's "⋯": what the status line's row offered beyond its one
  // button, then the feature's own actions.
  const overflowActions: FeatureAction[] = headerRow.overflow.map((a) => ({
    key: `next-${a.kind}`,
    label: a.kind === testDriveSplit.kind ? testDriveSplit.label : a.label,
    icon: ACTION_ICON[a.kind],
    ...(a.disabled ? { disabled: a.disabled } : {}),
    ...(a.hint ? { hint: a.hint } : {}),
    onSelect: () => runAction(a.kind),
  }))

  // The ⌘K palette's group for this feature (decision 8): the header's own
  // buttons, through the same dispatcher, disabled where the header disables them.
  const commandOf = (a: NextAction): FeatureCommand => ({
    key: a.kind,
    label: a.kind === testDriveSplit.kind ? testDriveSplit.label : a.label,
    icon: ACTION_ICON[a.kind],
    ...(a.disabled ? { disabled: a.disabled } : {}),
    run: () => runAction(a.kind),
  })
  const offeredDrive = [headerRow.action, ...headerRow.overflow].find((a) => a?.kind === 'testDriveStart')
  const driveCommand: NextAction = offeredDrive ?? {
    label: 'Start test drive',
    kind: 'testDriveStart',
    ...(isDriving
      ? { disabled: 'This feature is on its drive already' }
      : !declared
        ? { disabled: 'Nothing declared ready yet' }
        : {}),
  }
  const paletteActions = [
    headerRow.action,
    { label: 'New worker', kind: 'newThread' as const },
    headerRow.merge,
    driveCommand,
  ].filter((a, i, all): a is NextAction => !!a && all.findIndex((b) => b?.kind === a.kind) === i)
  const paletteCommands: FeatureCommands | null = threadable
    ? {
        title: feature.title,
        commands: paletteActions.map((a) => ({
          ...commandOf(a),
          ...(a.kind === 'newThread' ? { kbd: newThreadShortcut() } : {}),
        })),
      }
    : null

  return (
    // `overflow-clip`, not `hidden`: the feature view is the app's one unbounded
    // render surface, and anything that does escape its column must not become
    // the frame's scrollable overflow. `clip` refuses the scroll instead of
    // hiding it, and creates no scroll container, so the page below keeps
    // scrolling itself and the next step's branch menu still opens over it.
    <section ref={frame} className={cx(FRAME, 'overflow-clip')} aria-label={feature.title}>
      <PublishFeatureCommands commands={paletteCommands} />
      {driveMounted && (
        <ScenarioChatContext.Provider value={column.scenario}>
          <FeatureDriveView
            full={full}
            hidden={!onDrive}
            stopping={driveStopping}
            onBack={() => panel.dispatch({ type: 'close' })}
            onStop={stopDrive}
          />
        </ScenarioChatContext.Provider>
      )}
      {phoneView === 'design' && !reading ? (
        <PhoneDesignView
          featureId={featureId}
          {...(panel.state.path ? { path: panel.state.path } : {})}
          {...(panel.state.width !== undefined ? { width: panel.state.width } : {})}
          title={labelOf(phoneView)}
          sub={feature.title}
          onOpen={(path) => panel.dispatch({ type: 'open', view: 'design', path, origin: 'human' })}
          onBack={() => panel.dispatch({ type: 'close' })}
        />
      ) : phoneView && (
        <PhoneViewScreen title={labelOf(phoneView)} sub={feature.title} onBack={() => backInApp(() => panel.dispatch({ type: 'close' }))}>
          {panelView(phoneView)}
        </PhoneViewScreen>
      )}
      <div className={onDrive || phoneView ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col'}>
      {/* The page's one header row (a-simpler-feature-top-bar): its epic, the
          title (a chat other than the main one named after it), the status,
          the one main button, Merge, "⋯" and the panel toggle. */}
      {phone ? (
        <PhoneChatBar
          title={feature.title}
          status={featurePhoneStatus(status, status?.threadId && status.lands ? () => goToStatus(status.threadId!, status.lands!) : undefined)}
          views={phoneViewChoices(tabs, full.tickets, record.designs)}
          onView={(v) => {
            // The phone has no design list: Design opens the oldest design still waiting, else the newest.
            const design = v === 'design' ? (oldestWaiting(record.designs ?? []) ?? newestDesign(record.designs ?? [])) : null
            panel.dispatch({ type: 'open', view: v, origin: 'human', ...(design ? { path: design.path } : {}) })
          }}
          onBack={() => backInApp(() => onBackToList?.())}
          {...(involvementOpen(feature) ? { involvement: featureInvolvement(feature, involvement) } : {})}
          // Merge & ship, a line of the "…" sheet while it can fire (merge-from-the-phone
          // decision 1): the bar has no room for a button. It opens the same confirmation.
          {...(pr.request
            ? {
                actions: [
                  ...(pr.request.unpushed > 0
                    ? [{ key: 'updatePullRequest', icon: <IconPullRequest />, label: pr.busy === 'updating' ? 'Pushing…' : 'Update pull request', onClick: pr.update }]
                    : []),
                  { key: 'viewPullRequest', icon: <IconExternalLink />, label: 'View pull request', hint: `#${pr.request.number} on GitHub`, onClick: pr.view },
                  { key: 'checkPullRequest', icon: <IconRefresh />, label: pr.busy === 'checking' ? 'Checking…' : 'Check now', onClick: pr.check },
                ],
              }
            : headerRow.merge && !headerRow.merge.disabled
              ? {
                  actions: [
                    {
                      key: 'merge',
                      icon: ACTION_ICON.merge,
                      label: headerRow.merge.label,
                      ...(headerRow.merge.hint ? { hint: headerRow.merge.hint } : {}),
                      onClick: () => runAction('merge'),
                    },
                    ...(pr.offered && !merging
                      ? [{ key: 'openPullRequest', icon: <IconPullRequest />, label: `Open pull request into ${pr.base}…`, onClick: pr.ask }]
                      : []),
                  ],
                }
              : {})}
        />
      ) : (
      <PageTopbar
        crumbs={[
          // Its epic first (orchestrator-chats-become-epics decision 15), when it has one to open.
          // On a narrow bar only its glyph shows.
          ...(epicHeaderCrumb ? [{ ...epicHeaderCrumb, floor: 'min-w-0', narrow: true }] : []),
          {
            label: feature.title,
            shrink: true,
            // It keeps a few words once its epic is down to the glyph (the review at ~776px with the sidebar open).
            floor: 'min-w-22',
            icon: (
              <ProgressIcon
                state={isDraft ? 'draft' : shipped ? 'shipped' : 'active'}
                progress={buildShare(full.tickets, workers)}
                size={14}
                label=""
              />
            ),
          },
          // The chat's name keeps a word, so its chevron never points at nothing.
          ...(threadCrumb ? [{ label: threadCrumb, shrink: true, floor: 'min-w-12' }] : []),
        ]}
        // With the epic first, a feature with no thread after it is still the page.
        trail={!!threadCrumb}
        // The Test drive's scenario name gives way before the title does.
        actionsGiveWay
        status={
          workerHeader
            ? workerHeader.status
            : status && (
                <FeatureStatusLine
                  status={status}
                  {...(status.threadId && status.lands
                    ? { onOpen: () => goToStatus(status.threadId!, status.lands!) }
                    : {})}
                />
              )
        }
        actions={
          workerHeader ? (
            <>
              {workerHeader.actions}
              <PanelToggle
                open={!!shown}
                views={tabs}
                dot={fresh.length > 0}
                onToggle={() => panel.dispatch({ type: 'toggle', views: tabs })}
              />
            </>
          ) : (
            <>
              {offline && (
                <StatusLabel tone="warning" className="mr-2" title="The server is unreachable; retrying">
                  Offline
                </StatusLabel>
              )}
              {(headerRow.action || headerRow.merge || pr.request) && (
                <span className="mr-1 flex gap-1.5">
                  {/* Stop is the drive page's, and said over the chat; from here the
                      one step is back to the drive (decision 13). */}
                  {headerRow.action?.kind === 'testDriveStop' && views.includes('drive') ? (
                    <Button size="sm" variant="primary" icon={<IconPlay />} onClick={() => panel.dispatch({ type: 'open', view: 'drive', origin: 'human' })}>
                      Back to the drive
                    </Button>
                  ) : (
                    headerRow.action && (
                      <HeaderAction
                        action={withMergeStep(headerRow.action)}
                        loading={merging && headerRow.action.kind === 'merge'}
                        busy={actionsBusy}
                        onAction={runAction}
                        split={testDriveSplit}
                      />
                    )
                  )}
                  {/* Always in reach on an unshipped feature (decision 6), quiet beside the need's own. */}
                  {pr.request ? (
                    <EpicPullRequestButton pullRequest={pr.request} busy={pr.busy} onView={pr.view} onUpdate={pr.update} onCheck={pr.check} />
                  ) : (
                    headerRow.merge && (
                      <HeaderAction
                        action={withMergeStep(headerRow.merge)}
                        loading={merging}
                        busy={actionsBusy}
                        onAction={runAction}
                        quiet
                        {...(pr.offered && !merging && !headerRow.merge.disabled
                          ? {
                              menu: {
                                kind: 'merge' as const,
                                menuLabel: `Other ways to ${pr.base}`,
                                items: (
                                  <DropdownMenuItem icon={<IconPullRequest />} onSelect={pr.ask}>
                                    Open pull request into {pr.base}…
                                  </DropdownMenuItem>
                                ),
                              },
                            }
                          : {})}
                      />
                    )
                  )}
                </span>
              )}
              {/* "Involve me in" is the menu's first line, its level on the right (decisions 3, 8). */}
              <FeatureActionsMenu
                actions={[...overflowActions, ...menuActions]}
                size="md"
                choices={<InvolvementMenuLine {...featureInvolvement(feature, involvement)} />}
              />
              <PanelToggle
                open={!!shown}
                views={tabs}
                dot={fresh.length > 0}
                onToggle={() => panel.dispatch({ type: 'toggle', views: tabs })}
              />
            </>
          )
        }
      />
      )}
      {isDraft ? (
        <Page routeKey={`${featureId}:draft`}>
          {bodyHeader}
          <div className="mt-10">
            <DraftBody full={full} />
          </div>
        </Page>
      ) : (
        <>
          {/* The drive's errands open their chat in this page's column. */}
          <ScenarioChatContext.Provider value={column.scenario}>
            <ThreadCardsContext.Provider value={cardsTarget}>
            <PanelSplit
              chat={
                // The switcher picks which thread is in front; the column is
                // hidden only while the panel has the whole row.
                <FeatureChat
                  full={full}
                  column={column}
                  events={events}
                  alerts={chatAlerts}
                  standing={standing}
                  hidden={chatHidden}
                  holdStart={starting}
                  start={async ({ holdOpening, pick }) => {
                    // A message sent while Start is still out waits for its launch, then joins that chat.
                    await start.settled()
                    // Started by a message, the opening waits for it: one prompt, one answer.
                    // Started by Start, the lead opens as the level says, on the
                    // composer's model pick (decision 10).
                    const res = await startChat.mutateAsync({ featureId, kind: 'chat', holdOpening, ...(holdOpening ? {} : asLevel), ...pick })
                    // A run that plans by itself holds the press until the page reads it, so the row never reads idle between.
                    if (!holdOpening && startPurpose) await refresh()
                    return res.sessionId
                  }}
                  refusal={launchRefusal}
                  onView={(target) => {
                    if (views.includes(target)) panel.dispatch({ type: 'open', view: target, origin: 'human' })
                  }}
                  epicName={epicNameOf(feature, projectThreads.data ?? [])}
                />
              }
              panel={
                shown &&
                shown !== 'drive' &&
                !phone && (
                  <FeaturePanel
                    view={shown}
                    views={tabs}
                    label={labelOf}
                    fresh={fresh}
                    // The Design tab opens on its list (decision 6), whatever design was open last.
                    onSwitch={(v) => panel.dispatch(v === 'design' ? { type: 'designList' } : { type: 'switch', view: v })}
                  >
                    {panelView(shown)}
                  </FeaturePanel>
                )
              }
              share={panel.state.share}
              onResize={(share) => panel.dispatch({ type: 'setWidth', share })}
              onToggleFull={() => panel.dispatch({ type: 'toggleFull' })}
            />
            </ThreadCardsContext.Provider>
          </ScenarioChatContext.Provider>
        </>
      )}
      </div>

      <StopAgentDialog
        open={confirmStop}
        busy={stopAgent.isPending}
        onStop={() => stopAgent.mutate({ featureId })}
        onClose={() => setConfirmStop(false)}
      />

      {pr.dialog}
      {confirmMerge && (
        <MergeFeatureDialog
          title={feature.title}
          branch={feature.branch}
          base={delta.data?.base}
          waitingDesigns={record.designs?.filter((d) => d.state === 'waiting').map((d) => d.title)}
          summary={mergeSummary({
            branch: feature.branch,
            ...(delta.data?.base ? { base: delta.data.base } : {}),
            ...(delta.data ? { delta: delta.data } : {}),
            tickets: full.tickets,
            drivenAt,
            openNotes,
            // A project drive of this project serves from the checkout the
            // merge commits in, so the server stops it first (decision 6).
            ...(driveQ.data?.projectDrive
              ?{ projectDrive: { holderLabel: driveQ.data.holderLabel } }
              : {}),
            freshness: reviewFreshness,
            conflict,
            laterLaps,
            workersWorking,
          })}
          busy={merging}
          step={mergeStep}
          resolving={resolveConflict.pending}
          onConfirm={runMerge}
          // The same act as the conflict card's button, through the same hook —
          // the dialog cannot brief the resolve agent differently (decision 29).
          // On a phone a live chat's terminal ends only from the computer, so the
          // dialog offers no Resolve there, as the conflict card says (standing-notices).
          onResolve={
            conflict && !(phone && liveSessionLine(full.sessions))
              ? () => void resolveConflict.resolve(conflict, liveSession?.id ?? undefined)
              : undefined
          }
          onCancel={() => setConfirmMerge(false)}
        />
      )}

      {deleteOpener && (
        <DeleteFeatureDialog
          title={feature.title}
          slug={feature.slug}
          busy={del.isPending}
          onConfirm={() => del.mutate({ featureId })}
          onCancel={() => setDeleteOpener(null)}
          returnFocusRef={deleteOpener}
        />
      )}
    </section>
  )
}
