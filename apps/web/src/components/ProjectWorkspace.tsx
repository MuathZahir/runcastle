import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { trpc } from '../trpc'
import type { ProjectTalkApi } from '../lib/use-project-talk'
import { EpicGlyph } from './SidebarEpics'
import { useLivePoll } from '../lib/live'
import { Button, PageTopbar } from '../ui'
import { NOTES_STEP, backInApp, threadInUrl, useListStep } from '../lib/use-history-sync'
import { UNSTARTED_CHAT, standIn, withStandIns } from '../lib/chat-sessions'
import { SCENARIOS_LABEL, workerEntry } from '../lib/workers'
import { useProjectWorkers, useWorkerHeader, workerColumnProps } from './workers/WorkerChat'
import { useToast } from '../lib/toast'
import { orchestratorLanding, usePublishSidebarThreads } from '../lib/sidebar-threads'
import { useAddressedThread, useThreadInUrl } from '../lib/use-history-sync'
import { projectViewLabel, panelTabs, projectViews, type PanelView } from '../lib/feature-ui/panel'
import { ScenarioChatContext, scenarioErrandHint, useScenarioChat } from './chat/ScenarioChat'
import { ThreadColumn, ThreadOpening } from './chat/ThreadColumn'
import { ConversationsPage } from './project/ConversationsPage'
import { EpicFeatures } from './project/EpicFeatures'
import { NotesCard } from './project/NotesCard'
import { ProjectChat } from './project/ProjectChat'
import { ProjectDriveButton } from './project/ProjectDriveButton'
import { ProjectDriveView } from './project/ProjectDriveView'
import { StartTheProject } from './project/StartTheProject'
import { EPIC_PANEL_SHARE, FeaturePanel, PanelSplit, PanelToggle, SLIM_PANEL_ROOM, usePanel } from './workspace/FeaturePanel'
import { projectDriveCard } from '../lib/project-drive'
import { scenarioMenu } from '../lib/feature-ui/scenarios'
import { useProjectDrive, type SlotDrive } from '../lib/use-project-drive'
import { useIsPhone } from '../lib/use-phone'
import { PhoneChatBar, PhoneViewScreen, type PhoneViewChoice } from './phone/PhoneChatBar'
import { EpicActions } from './involvement/InvolvementControls'
import { EpicMerge, EpicPhoneBar, EpicTarget } from './project/EpicMerge'
import { openRequestOf } from './project/EpicPullRequest'
import { threadPhoneStatus } from './phone/phone-views'
import type { ConductorConfig } from '@runcastle/core'
import { isEpicChat } from '../lib/feature-ui/epics'
import { epicFeatureGroups, epicFeaturesHint } from '../lib/feature-ui/epic-features'
import { useEpicPanelOpen } from '../lib/epic-panel-open'
import type { ThreadEntry } from '../lib/chat-thread'
import type { FeatureListItem } from '../lib/api'
import { useEpicActions } from './epic-actions'
import { EpicClosedLine } from './chat/thread/EpicClose'
import { EpicCompleteCard } from './project/EpicCompleteCard'
import { homeGroups, type HomeGroupKey } from '../lib/home-groups'
import { DotField } from './project/DotField'
import { HomeQuickAccess } from './project/HomeQuickAccess'
import { CatchUp } from './project/CatchUp'
import { OrchestratorOverview, hasOverview, overviewHint } from './project/OrchestratorOverview'
import { NewWorkBranch, OrchestratorPhoneBar, hasBegun } from './project/NewWorkBranch'
import { Nib, ORCHESTRATOR_NAME } from './SidebarOrchestrator'

/** The browser's memory of the Overview closed beside the orchestrator's chat. */
const OVERVIEW_OPEN_KEY = 'runcastle.orchestratorOverviewOpen'

/**
 * A project's own chats, the one surface in the shell bound to a project rather
 * than a feature. Like a feature, it is its chat (the-orchestrator-s-page): it
 * opens on the project's one lasting orchestrator (one-lasting-orchestrator-chat),
 * on that chat's New screen before its first message, or on Start the project
 * when the project has no chats, with one resizable panel on the right holding
 * the overview, the project drive or the Notes inbox. An epic's chat opens here
 * too; the sidebar lists the epics, and the Epics page all of them.
 */

export function ProjectWorkspace({
  projectId,
  talk,
  newChatRequest = 0,
  homeRequest = false,
  onConsumeHomeRequest,
  onConsumeNewChatRequest,
  inboxRequest = 0,
  onConsumeInboxRequest,
  empty = false,
  conductor = null,
  repoKnown = true,
  conversations = false,
  threadRequest = null,
  onConsumeThreadRequest,
  onOpenConversations,
  onCloseConversations,
  driveRequest = 0,
  onConsumeDriveRequest,
  onBackToList,
  onOpenFeature,
  onOpenWorkerChat,
  onOpenAll,
  onOpenArchived,
}: {
  projectId: string
  talk: ProjectTalkApi
  newChatRequest?: number
  /** Arriving at the project with no place addressed: open on the home, unless the project is unstarted. */
  homeRequest?: boolean
  onConsumeHomeRequest?: () => void
  onConsumeNewChatRequest?: () => void
  /** Capture's View asked for the Notes inbox (decisions #16). */
  inboxRequest?: number
  onConsumeInboxRequest?: () => void
  /** Born-empty: nothing to drive, so no Test drive (drive decision 7). */
  empty?: boolean
  /** The repo's `conductor.json`, for the Start card's one line about it (setup-reads-a-repo-s-conductor-json). */
  conductor?: ConductorConfig | null
  /** Whether `empty` has been answered yet: the Start card waits for it rather than guess. */
  repoKnown?: boolean
  /** The Conversations page is open instead of a chat. */
  conversations?: boolean
  /** A chat to open on arrival: a feature's page asked for its holder. */
  threadRequest?: string | null
  onConsumeThreadRequest?: () => void
  onOpenConversations?: () => void
  /** Back to the chats, from the Conversations page. */
  onCloseConversations?: () => void
  /** The titlebar's drive pill asked for the project drive. */
  driveRequest?: number
  onConsumeDriveRequest?: () => void
  /** On a phone, the chat bar's Back: the list. */
  onBackToList?: () => void
  /** Open a feature's page: a row of the overview or of an epic's Features panel. */
  onOpenFeature?: (featureId: string) => void
  /** The home's "Needs you" row of a feature whose worker (or lead) waits: that chat. */
  onOpenWorkerChat?: (featureId: string, threadId: string) => void
  /** The home's "N more": the full list the group came from. */
  onOpenAll?: (group: HomeGroupKey) => void
  /** The Features panel's "N archived": those of one epic, on the All features page. */
  onOpenArchived?: (epicId: string) => void
}) {
  const phone = useIsPhone()
  const utils = trpc.useUtils()
  // Same query key the nav already polls, so this costs no extra fetch.
  const projectsQ = trpc.project.list.useQuery()
  const project = projectsQ.data?.find((p) => p.id === projectId)
  const projectDrive = useProjectDrive(projectId)
  const drive = projectDrive.drive
  // Every chat of the project, finished ones included (chat-as-web-components
  // decision 7) — the sidebar and the Conversations page both read it, so both show
  // the same names and states (decision 14). Invalidated by every `thread`
  // live signal (lib/live.ts).
  const listQ = trpc.thread.list.useQuery({ projectId }, { refetchInterval: useLivePoll() })
  const listed = listQ.data ?? []
  // A chat the lists leave out (an old New chat, kept behind "Where this started"):
  // looked up by id when the address or a request names it, so it opens under its own name.
  const [peek, setPeek] = useState<string | null>(() => threadInUrl())
  const peekUnlisted = !!peek && !!listQ.data && !listed.some((t) => t.id === peek)
  const peekQ = trpc.thread.entry.useQuery({ projectId, threadId: peek ?? '' }, { enabled: peekUnlisted })
  const unlisted = peekUnlisted ? (peekQ.data ?? null) : null
  // The project's own workers: a project drive's Scenarios worker (drive-chats-become-workers decision 2).
  const workers = useProjectWorkers(projectId)
  // Same key the sidebar polls: a chat holding features counts as active.
  const featuresQ = trpc.feature.list.useQuery({ projectId }, { refetchInterval: useLivePoll() })
  // Both of these run git, the slowest reads of a project switch, and the first
  // screen is drawn without them: they are asked for once the lists have
  // answered (chats-never-get-stuck decision 6).
  const listsAnswered = !listQ.isPending && !featuresQ.isPending
  const branchesQ = trpc.project.branches.useQuery({ projectId, includeFeatureBranches: true }, { enabled: listsAnswered })
  // What a project drive can land on (drive-scenarios decision 7): every
  // scenario at the checked-out HEAD. A project with no dev command drives a
  // bare checkout with no URL to land on, so it offers none.
  const scenariosQ = trpc.feature.driveScenarios.useQuery({ projectId }, { enabled: listsAnswered })
  const startScenarios = scenarioMenu(scenariosQ.data?.scenarios ?? [], {
    withOwnSection: false,
    runnerConfigured: (scenariosQ.data?.runnerConfigured ?? false) && !!project?.devCommand?.trim(),
  })
  // What merged without the human since they last marked it caught up (a-catch-up-after-time-away).
  const catchUpQ = trpc.project.catchUp.useQuery({ projectId }, { refetchInterval: useLivePoll() })
  const markCaughtUp = trpc.project.markCaughtUp.useMutation({ onSuccess: () => utils.project.catchUp.invalidate() })
  const fallback = talk.session?.id ?? null
  // A reload or a pasted link opens the chat the address names — when it is this project's.
  const {
    front,
    pick: setFront,
    pending,
    addressUnread,
  } = useAddressedThread<undefined>(
    undefined,
    listQ.data && !(peekUnlisted && peekQ.isPending)
      ? (id) =>
          id === fallback ||
          id === drive?.scenarioSessionId ||
          listed.some((t) => t.id === id) ||
          unlisted?.id === id ||
          workers.some((w) => w.id === id)
      : null,
  )
  // The same key the Notes card reads, so knowing whether to offer it is free.
  const notesQ = trpc.projectNotes.list.useQuery({ projectId }, { refetchInterval: useLivePoll() })
  // The drive's scenario errands open their chat in this column too.
  const scenarioChat = useScenarioChat(drive?.scenarioSessionId, (id) => open(id))
  const toast = useToast()

  const closedErrand = !!front && front === scenarioChat.sessionId && !scenarioChat.listed
  // While the address's chat is pending, nothing is in front.
  const opening = pending !== null
  // Archiving the epic in front leaves the page listing them all, at this
  // address: nothing to push, so Back does not land here again.
  const [listing, setListing] = useState(false)
  // The orchestrator's New screen in front, while it has no chat yet: its first message makes it.
  const [drafting, setDrafting] = useState(false)
  // The chat that screen became: its column keeps its key through the start, so
  // the first message stays on screen while the chat takes its id.
  const [born, setBorn] = useState<string | null>(null)
  // A New screen of its own each time it is opened over another chat.
  const [fresh, setFresh] = useState(0)
  // Each use of a door onto the orchestrator (its box, a `new:` link): the message box takes the focus again.
  const [door, setDoor] = useState(0)
  // The one lasting chat (one-lasting-orchestrator-chat decision 1); none until its first message.
  const orchestrator = listed.find((t) => t.orchestrator)
  // Its id from the call that started it, until the list has it: named and drawn as itself from the first frame.
  const [started, setStarted] = useState<string | null>(null)
  // Arriving, or an errand's chat closing, lands once: a chat in front stays
  // there while others post, and so does the list while a chat turns active.
  // Never before the address is read: a chat it names comes first.
  const landingOnLatest =
    !addressUnread &&
    !homeRequest &&
    !drafting &&
    !opening &&
    !threadRequest &&
    !listing &&
    !!listQ.data &&
    (featuresQ.data !== undefined || featuresQ.isError) &&
    (front === undefined || closedErrand)
  const landed = landingOnLatest ? orchestratorLanding(listed) : null
  const latest = landed?.kind === 'chat' ? landed.threadId : landed?.kind === 'none' ? fallback : null
  if (landingOnLatest && (latest !== null || closedErrand)) setFront(latest ?? undefined)
  if (landed?.kind === 'new') setDrafting(true)
  const inFront = opening || closedErrand ? null : (front ?? null)
  // A project with no chats opens on Start the project.
  const unstarted = landed?.kind === 'none' && !latest
  const allChats = conversations || listing
  const inView = allChats ? null : inFront
  useThreadInUrl(opening ? undefined : inView)
  // The project's Scenarios worker in front: its row once `worker.listProject` has it.
  const workerRow = inFront ? workers.find((w) => w.id === inFront) : undefined
  const workerFront = !!inFront && (!!workerRow || inFront === scenarioChat.sessionId)
  // A chat no list has yet: the orchestrator just started, or a project's first.
  const isStarting = (id: string) => id === started || (id === fallback && !listed.some((t) => t.role === 'project'))
  // The sidebar and the header always name what is in front, before the list
  // has it; a worker is listed as a worker, never as a chat.
  const threads = withStandIns(
    listed,
    inFront
      ? workerFront
        ? []
        : [unlisted?.id === inFront ? unlisted : isStarting(inFront) ? startingOrchestrator(inFront) : standIn(inFront, 'Epic', 'project')]
      : unstarted
        ? [standIn(UNSTARTED_CHAT, ORCHESTRATOR_NAME, 'project')]
        : [],
  )
  // A pick from anywhere leaves the Conversations page for that chat.
  const open = (threadId: string): void => {
    setFront(threadId)
    setPeek(threadId)
    setListing(false)
    setDrafting(false)
    if (conversations) onCloseConversations?.()
  }
  const openStarted = (threadId: string): void => {
    setStarted(threadId)
    open(threadId)
  }
  const runtimeOf = (id: string) => threads.find((t) => t.id === id)?.runtime
  // Its first message creates the orchestrator's chat, so a project nobody wrote in has none.
  const create = trpc.thread.new.useMutation({
    onSuccess: () => void utils.thread.list.invalidate({ projectId }),
  })
  const startOrchestrator = async (): Promise<string> => (await create.mutateAsync({ projectId })).threadId
  // Every door onto the orchestrator: its box, a `new:` link, arriving at the
  // project. Its conversation, or the New screen while it has none.
  const openOrchestrator = (): void => {
    setDoor((n) => n + 1)
    if (orchestrator) return open(orchestrator.id)
    if (!drafting) setFresh((n) => n + 1)
    setFront(undefined)
    setListing(false)
    setDrafting(true)
    setBorn(null)
    if (conversations) onCloseConversations?.()
  }
  // The doors where the Orchestrator speaks first — Start the project, and the
  // drive's "set it up" doors that used to open Preparation
  // (the-orchestrator-prepares-the-project decisions 1, 6): it opens with its
  // kickoff, or is asked in the conversation it already has.
  const launch = trpc.project.talkToProject.useMutation({
    onSuccess: ({ sessionId }) => {
      openStarted(sessionId)
      // Asked from the drive's page: back to the chat, the drive still running.
      if (panel.state.view === 'drive') panel.dispatch({ type: 'close' })
      void utils.thread.list.invalidate({ projectId })
    },
    onError: (e) => toast.push(e.message),
  })
  const askOrchestrator = (): void => {
    if (!launch.isPending) launch.mutate({ projectId, fresh: true })
  }
  const openOrchestratorRef = useRef(openOrchestrator)
  openOrchestratorRef.current = openOrchestrator

  const openNotes = (notesQ.data ?? []).filter((n) => n.status === 'open').length
  const hasNotes = (notesQ.data ?? []).length > 0

  // The panel: the views this page offers, and the one open. It opens when asked.
  // On a real epic's page it rests on that epic's features instead of closed
  // (an-epic-s-page-lists-its-features decision 5), while it fits beside the
  // chat and the human has not closed it on this browser.
  const entryInFront = !allChats && !drafting && inFront && !workerFront ? threads.find((t) => t.id === inFront) : undefined
  const epicPage = entryInFront && isEpicChat(entryInFront) ? entryInFront : undefined
  // The orchestrator in front, or the New screen it opens on.
  const orchestratorInFront = !allChats && (drafting || !!entryInFront?.orchestrator)
  const begun = orchestratorInFront && !drafting && hasBegun(entryInFront)
  const views = projectViews({ driveActive: !!drive || projectDrive.starting, hasNotes, epic: !!epicPage, orchestrator: begun })
  const [picked, setPicked] = useState<PanelView | null>(null)
  const page = useRef<HTMLElement>(null)
  const roomy = useRoomForPanel(page) && !phone
  const [keptOpen, setKeptOpen] = useEpicPanelOpen()
  const [overviewKeptOpen, setOverviewKeptOpen] = useEpicPanelOpen(OVERVIEW_OPEN_KEY)
  // The Overview rests open when you arrive to something in it, and then stays as it is:
  // work that finishes while you talk never opens a panel under you (decision 6).
  const groups = useMemo(
    () => homeGroups(featuresQ.data ?? [], listQ.data ?? [], notesQ.data ?? []),
    [featuresQ.data, listQ.data, notesQ.data],
  )
  const overviewKnown = begun && listsAnswered && !catchUpQ.isPending
  const [restsOnOverview, setRestsOnOverview] = useState<boolean | null>(null)
  if (overviewKnown && restsOnOverview === null) setRestsOnOverview(hasOverview(catchUpQ.data ?? [], groups, phone))
  if (!begun && restsOnOverview !== null) setRestsOnOverview(null)
  const resting: PanelView | null = !roomy
    ? null
    : epicPage && keptOpen
      ? 'features'
      : begun && restsOnOverview && overviewKeptOpen
        ? 'overview'
        : null
  // In a narrow window the panel covers the chat, so one opened by hand does not
  // follow to another epic. A wide window's Features is how the page rests, never
  // a pick, so narrowing it closes the panel as arriving there would.
  const epicPageId = epicPage?.id
  const [pickedOn, setPickedOn] = useState(epicPageId)
  if (epicPageId && epicPageId !== pickedOn) {
    setPickedOn(epicPageId)
    if (pickedOn && !roomy && picked !== 'drive') setPicked(null)
  }
  const onView = picked && views.includes(picked) ? picked : resting
  const panel = usePanel(
    onView,
    (v) => {
      setPicked(v === 'chat' || (v === 'features' && roomy) || (v === 'overview' && roomy && restsOnOverview) ? null : v)
      // Leaving the drive is not closing the panel: the page goes back to how it rests.
      if (epicPage && roomy && onView !== 'drive' && v !== 'drive') setKeptOpen(v !== 'chat')
      if (begun && roomy && onView !== 'drive' && v !== 'drive') setOverviewKeptOpen(v !== 'chat')
    },
    EPIC_PANEL_SHARE,
  )
  const tabs = panelTabs(views)
  const shown = panel.state.view
  const openView = (view: PanelView) => panel.dispatch({ type: 'open', view, origin: 'human' })

  // Arriving at the project: its home, the New screen. A project with no chats
  // keeps Start the project (a-home-screen-worth-opening decision 6).
  const chatsLoaded = !!listQ.data
  const hasEpics = listed.some((t) => t.role === 'project')
  useEffect(() => {
    if (!homeRequest || !chatsLoaded) return
    if (hasEpics) openOrchestratorRef.current()
    onConsumeHomeRequest?.()
  }, [homeRequest, chatsLoaded, hasEpics, onConsumeHomeRequest])
  useEffect(() => {
    if (newChatRequest <= 0) return
    openOrchestratorRef.current()
    onConsumeNewChatRequest?.()
  }, [newChatRequest, onConsumeNewChatRequest])
  useEffect(() => {
    if (!threadRequest) return
    setFront(threadRequest)
    setPeek(threadRequest)
    setListing(false)
    // The landing may have opened the home already: the chat asked for takes its place.
    setDrafting(false)
    onConsumeThreadRequest?.()
  }, [threadRequest, onConsumeThreadRequest, setFront])
  // The notes: the panel's tab, or a phone's whole screen, which has no panel.
  const list = useListStep()
  const openInbox = () => (phone ? list.open(NOTES_STEP) : setPicked('details'))
  // Capture's View: the inbox is the panel's Notes; the card scrolls itself in.
  useEffect(() => {
    if (inboxRequest > 0) setPicked('details')
  }, [inboxRequest])
  // Sorting happens in the chat, so a phone's list over it makes way.
  const triage = () =>
    talk.triage((threadId) => {
      openStarted(threadId)
      if (phone) list.leave()
    })
  // The titlebar's pill: the drive, from wherever in the project.
  useEffect(() => {
    if (driveRequest > 0) {
      setPicked('drive')
      onConsumeDriveRequest?.()
    }
  }, [driveRequest, onConsumeDriveRequest])

  // The project's home (a-home-screen-worth-opening decisions 6–15): the New
  // screen with the dot field behind it and quick access under the composer.
  const overview = (place: 'home' | 'panel') => (
    <OrchestratorOverview
      place={place}
      merged={catchUpQ.data ?? []}
      groups={groups}
      phone={phone}
      onMarkCaughtUp={() => markCaughtUp.mutate({ projectId })}
      onOpenFeature={(id) => onOpenFeature?.(id)}
      onOpenFeatureChat={(id, threadId) => (onOpenWorkerChat ? onOpenWorkerChat(id, threadId) : onOpenFeature?.(id))}
      onOpenChat={open}
      onOpenNotes={openInbox}
      onTriage={triage}
      onOpenAll={(g) => (g === 'notes' ? openInbox() : onOpenAll?.(g))}
    />
  )
  const home = {
    backdrop: <DotField touch={phone} />,
    below: overview('home'),
    centred: !phone,
  }

  const driveCard = projectDriveCard({
    // Nothing to say until the row answers, rather than a
    // "Prepare drive" that flickers into "Test drive".
    empty: empty || !project,
    setupCommand: project?.driveSetupCommand,
    devCommand: project?.devCommand,
    drive: projectDrive.slot,
    projectId,
  })
  // The human's Test drive: the click is the drive's page at once. From an
  // epic's page it drives the epic's branch (an-epic-has-its-own-branch decision 12).
  const startDrive = (scenario: string | null = null): void => {
    panel.dispatch({ type: 'follow', click: 'testDrive' })
    projectDrive.start(scenario, () => panel.dispatch({ type: 'close' }), epicInFront)
  }

  // A phone shows the chat alone: the drive and the Notes inbox are the computer's.
  const chatHidden = !phone && !!shown && panel.state.share >= 1
  // The drive stays mounted while it runs, so the app is as it was left on the
  // way back (test-drive-looks-the-part decision 13).
  const onDrive = shown === 'drive' && !phone
  // While it starts from an epic's page, the drive is that epic's branch.
  const startingBranch = threads.find((t) => t.id === inFront && t.role === 'project')?.epicBranch
  const shownDrive: SlotDrive | null = phone
    ? null
    : (drive ??
      (projectDrive.starting
        ? ({ state: 'idle', branch: startingBranch ?? branchesQ.data?.current ?? '', holderLabel: '', devReady: false, devConfigured: true } as SlotDrive)
        : null))
  const scenarioInFront = !!scenarioChat.sessionId && inFront === scenarioChat.sessionId
  const workerHeader = useWorkerHeader(workerRow ? { kind: 'worker', row: workerRow } : null)
  const workerProps = workerRow ? workerColumnProps({ kind: 'worker', row: workerRow }, workerRow.featureBranch) : null
  // The sidebar's own rows read what is in front from here; its "Epics" heading opens the page that lists them all.
  usePublishSidebarThreads({
    scope: { projectId },
    threads,
    current: allChats ? null : (inFront ?? (unstarted ? UNSTARTED_CHAT : null)),
    pick: (id) => {
      if (id !== UNSTARTED_CHAT) open(id)
      else if (conversations) onCloseConversations?.()
    },
    newThread: openOrchestrator,
    ...(scenarioChat.sessionId && scenarioChat.listed
      ? { errand: { threadId: scenarioChat.sessionId, close: scenarioChat.close } }
      : {}),
    workers: workers.map(workerEntry),
    ...(onOpenConversations ? { allConversations: onOpenConversations } : {}),
    newEpicOpen: orchestratorInFront,
  })
  // An unstarted project's one action is its Start button: the header names nothing more.
  const inFrontEntry = inFront && !workerFront ? threads.find((t) => t.id === inFront) : undefined
  // An epic's Complete, Reopen, Archive and Unarchive (an-epic-has-its-own-branch):
  // the All epics page's rows and bar, and the epic chat's offer and closed line.
  // Archiving the epic in front leaves for All epics.
  const epicActions = useEpicActions({
    features: featuresQ.data ?? [],
    onArchived: (ids) => {
      if (inFront && ids.includes(inFront)) {
        setFront(undefined)
        setListing(true)
      }
    },
  })
  const epicTail = epicChatTail(projectId, epicPage, featuresQ.data ?? [], epicActions)
  const inFrontTitle = !inFront
    ? drafting
      ? ORCHESTRATOR_NAME
      : undefined
    : workerFront
      ? (workerRow?.label ?? SCENARIOS_LABEL)
      : inFrontEntry?.orchestrator
        ? ORCHESTRATOR_NAME
        : inFrontEntry?.title
  // The header's epic glyph, in the epic's colour and icon (epics-that-look-alive decision 1).
  const inFrontGlyph = orchestratorInFront ? (
    <Nib className="text-icon" />
  ) : (
    <EpicGlyph small color={inFrontEntry?.color} icon={inFrontEntry?.icon} />
  )
  // An old New chat, from before the project had one lasting chat: readable, and closed (decision 7).
  const endedChat = !!inFrontEntry?.ended
  // The chat column: an epic in front, the orchestrator, or its New screen.
  const chatInFront = !allChats && !chatHidden && (drafting || (!!inFront && !workerFront))
  // The epic whose features the header's "Set all to…" sets: a saved epic in front, never a draft or a worker.
  const epicInFront = epicPage?.id ?? null
  // The epic in front, for its bar (an-epic-has-its-own-branch decisions 4, 13):
  // its place against main and Merge to main while open; a completed or
  // archived one shows neither, nor its "⋯".
  const epicEntry = epicPage
  const epicOpen = !!epicEntry && epicEntry.closedAt === undefined && epicEntry.archivedAt === undefined
  const epicBranch = epicEntry?.epicBranch

  const epicFeatures = epicPage && featuresQ.data && (
    <EpicFeatures
      key={epicPage.id}
      epicId={epicPage.id}
      color={epicPage.color}
      projectId={projectId}
      features={featuresQ.data}
      chats={threads}
      touch={phone}
      onOpen={(id) => onOpenFeature?.(id)}
      onOpenArchived={() => onOpenArchived?.(epicPage.id)}
    />
  )
  // The phone's way to the same list: a line of the chat's "…" (decision 11),
  // one Back step from the chat.
  const phoneViews: PhoneViewChoice[] = epicPage
    ? [
        {
          view: 'features',
          label: projectViewLabel('features'),
          ...(featuresQ.data ? { hint: epicFeaturesHint(epicFeatureGroups(epicPage.id, featuresQ.data, threads)) } : {}),
        },
      ]
    : begun
      ? [{ view: 'overview', label: projectViewLabel('overview'), hint: overviewHint(catchUpQ.data ?? [], groups) }]
      : []
  const listOwner = epicPage ?? (begun ? entryInFront : undefined)
  const openPhoneList = () => listOwner && list.open(listOwner.id)
  const phoneNotes = phone && list.listed === NOTES_STEP
  const phoneList = phoneNotes || (phone && !!listOwner && list.listed === listOwner.id)
  const phoneListView: PanelView = phoneNotes ? 'details' : epicPage ? 'features' : 'overview'

  const panelView = (view: PanelView) => {
    switch (view) {
      case 'features':
        return epicFeatures
      case 'overview':
        return overview('panel')
      case 'details':
        return (
          // The card's own inset and these 8px make the panel's 24px side.
          <div className="px-2 py-2">
            <NotesCard
              projectId={projectId}
              triaging={talk.triaging}
              reveal={inboxRequest > 0}
              onRevealed={onConsumeInboxRequest}
              onTriage={triage}
            />
          </div>
        )
      default:
        return null
    }
  }

  return (
    <section ref={page} className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {phoneList && (
        <PhoneViewScreen title={projectViewLabel(phoneListView)} sub={phoneNotes ? project?.name : inFrontTitle} onBack={list.close}>
          {/* A phone's Notes stays open when its last note is deleted; the panel's tab goes with it. */}
          {phoneNotes && notesQ.data && !hasNotes ? (
            <p className="m-0 px-6 pt-5 text-sm text-text-tertiary">No notes left.</p>
          ) : (
            panelView(phoneListView)
          )}
        </PhoneViewScreen>
      )}
      {shownDrive && (
        <ScenarioChatContext.Provider value={scenarioChat}>
          <ProjectDriveView
            projectId={projectId}
            repoPath={project?.repoPath}
            drive={shownDrive}
            hidden={!onDrive}
            onBack={() => panel.dispatch({ type: 'close' })}
            // Stop lands on the Notes inbox, where the drive's notes are
            // waiting. No summary, no prompt: the inbox is the exit.
            onStop={() =>
              projectDrive.stop(() => panel.dispatch(hasNotes ? { type: 'switch', view: 'details' } : { type: 'close' }))
            }
            // Stop waits for the start: a second mutate would drop the first's callbacks.
            stopping={projectDrive.stopping || projectDrive.starting}
            onAskOrchestrator={askOrchestrator}
          />
        </ScenarioChatContext.Provider>
      )}
      <div className={onDrive || phoneList ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col'}>
      {/* The one header row (design-mode decision 12): the epic in front, its
          glyph and name (orchestrator-chats-become-epics decision 14), or
          "Epics" on the page that lists them all; at most one action; the
          panel toggle. */}
      {phone ? (
        epicOpen ? (
          <EpicPhoneBar
            epic={epicEntry}
            projectId={projectId}
            title={inFrontTitle ?? 'Epics'}
            status={threadPhoneStatus(threads.find((t) => t.id === inFront))}
            views={phoneViews}
            onView={openPhoneList}
            onBack={() => backInApp(() => onBackToList?.())}
          />
        ) : orchestratorInFront ? (
          <OrchestratorPhoneBar
            projectId={projectId}
            title={ORCHESTRATOR_NAME}
            status={threadPhoneStatus(entryInFront)}
            views={phoneViews}
            onView={openPhoneList}
            onBack={() => backInApp(() => onBackToList?.())}
          />
        ) : (
          <PhoneChatBar
            title={allChats ? 'Epics' : (inFrontTitle ?? 'Epics')}
            status={threadPhoneStatus(threads.find((t) => t.id === inFront))}
            views={phoneViews}
            onView={openPhoneList}
            onBack={() => backInApp(() => onBackToList?.())}
          />
        )
      ) : (
      <PageTopbar
        crumbs={
          allChats
            ? [{ label: 'Epics', icon: <EpicGlyph small /> }]
            : inFrontTitle
              ? [
                  {
                    label: inFrontTitle,
                    ...(workerFront ? {} : { icon: inFrontGlyph }),
                    // An epic's bar steps down by its own width, as a feature's does.
                    ...(epicEntry ? { shrink: true, floor: 'min-w-22' } : {}),
                  },
                ]
              : []
        }
        trail
        {...(epicEntry ? { actionsGiveWay: true } : {})}
        {...(workerHeader ? { status: workerHeader.status } : {})}
        {...(epicOpen && epicBranch
          ? { status: <EpicTarget epic={epicEntry} projectId={projectId} /> }
          : orchestratorInFront
            ? { status: <NewWorkBranch projectId={projectId} /> }
            : {})}
        actions={
          <>
            {workerHeader?.actions}
            {!unstarted && <ProjectDriveButton
              card={driveCard}
              starting={projectDrive.starting}
              scenarios={startScenarios}
              onStart={startDrive}
              onSetUp={askOrchestrator}
              onReturn={() => openView('drive')}
              {...(epicBranch ? { branch: epicBranch } : {})}
            />}
            {/* Merge to the base, quiet beside the drive (an-epic-has-its-own-branch decision 13); an open pull request in its place. */}
            {epicOpen && <EpicMerge epic={epicEntry} projectId={projectId} />}
            {/* "Set all 4 features to…" in the epic's own "⋯" (a-simpler-feature-top-bar decisions 4, 9). */}
            {epicOpen && <EpicActions projectId={projectId} chatId={epicEntry.id} />}
            <PanelToggle
              open={!!shown}
              views={tabs}
              badge={openNotes}
              onToggle={() => panel.dispatch({ type: 'toggle', views: tabs })}
            />
          </>
        }
      />
      )}
      {/* The drive's errands open their chat in this page's column. */}
      <ScenarioChatContext.Provider value={scenarioChat}>
        <PanelSplit
          chat={
            // One thread in front, or the Conversations page.
            <>
              {allChats && !chatHidden && (
                <ConversationsPage
                  threads={listed.filter((t) => !t.orchestrator)}
                  pending={listQ.isPending}
                  onOpen={open}
                  actionsFor={epicActions.menuFor}
                  blockedFor={epicActions.blockedFor}
                  bulk={epicActions.bulk}
                />
              )}
              {!allChats && opening && !chatHidden && <ThreadOpening />}
              {!allChats && inFront && !chatHidden && workerFront && (
                // The project drive's Scenarios worker, with the worker's assignment card and foot.
                <ThreadColumn
                  key={inFront}
                  label="Worker"
                  threadId={inFront}
                  onOpenThread={open}
                  {...workerProps}
                  emptyHint={scenarioInFront ? scenarioErrandHint(scenarioChat.errand) : (workerProps?.emptyHint ?? '')}
                />
              )}
              {chatInFront && (
                // One element for the New screen and the orchestrator's chat it becomes: its key holds
                // through the start, so the first message stays on screen.
                <ProjectChat
                  label={orchestratorInFront ? ORCHESTRATOR_NAME : epicPage ? 'Epic chat' : 'Ended chat'}
                  key={drafting || (inFront !== null && inFront === born) ? `orchestrator:${fresh}` : (inFront ?? 'orchestrator')}
                  threadId={drafting ? null : inFront}
                  {...(!drafting && inFront && runtimeOf(inFront) ? { runtime: runtimeOf(inFront) } : {})}
                  // Only the New screen starts it, on its first message.
                  {...(drafting || (inFront !== null && inFront === born)
                    ? {
                        start: startOrchestrator,
                        startsAs: { projectId, kind: 'project' as const },
                        onStarted: (id: string) => {
                          setBorn(id)
                          openStarted(id)
                        },
                      }
                    : {})}
                  {...(orchestratorInFront ? { orchestrator: { projectId, door } } : {})}
                  onOpenThread={open}
                  {...(epicBranch ? { epic: { branch: epicBranch } } : {})}
                  {...(endedChat ? { closed: <EndedChatLine onOpen={openOrchestrator} /> } : {})}
                  {...(orchestratorInFront ? { home } : epicTail)}
                />
              )}
              {/* A project with no chats yet opens on its one button
                  (the-orchestrator-prepares-the-project decision 1): the
                  Orchestrator's first chat starts on the click and speaks first. */}
              {!allChats && unstarted && !chatHidden && repoKnown && !!project && (
                <StartTheProject
                  name={project?.name ?? ''}
                  {...(project?.repoPath ? { repoPath: project.repoPath } : {})}
                  empty={empty}
                  conductor={conductor}
                  starting={launch.isPending}
                  onStart={askOrchestrator}
                />
              )}
            </>
          }
          panel={
            shown &&
            shown !== 'drive' &&
            !phone && (
              <FeaturePanel
                view={shown}
                views={tabs}
                label={projectViewLabel}
                counts={{ details: openNotes }}
                slim
                onSwitch={(view) => panel.dispatch({ type: 'switch', view })}
              >
                {panelView(shown)}
              </FeaturePanel>
            )
          }
          share={panel.state.share}
          slim
          onResize={(share) => panel.dispatch({ type: 'setWidth', share })}
          onToggleFull={() => panel.dispatch({ type: 'toggleFull' })}
        />
      </ScenarioChatContext.Provider>
      </div>
      {epicActions.dialogs}
    </section>
  )
}

/** The orchestrator's row until the chat list has it. */
const startingOrchestrator = (id: string): ThreadEntry => ({ ...standIn(id, ORCHESTRATOR_NAME, 'project'), orchestrator: true })

/** In the message box's place of an old New chat (one-lasting-orchestrator-chat decision 7). */
function EndedChatLine({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2.5 text-sm text-text-secondary">
      <span className="min-w-0 flex-1 text-pretty">This chat has ended. New work goes to the orchestrator.</span>
      <Button size="sm" className="shrink-0" onClick={onOpen}>
        Open the orchestrator
      </Button>
    </div>
  )
}

/** Whether the page has room for the panel beside the chat, kept as the window resizes. */
function useRoomForPanel(page: RefObject<HTMLElement | null>): boolean {
  const [room, setRoom] = useState(false)
  useLayoutEffect(() => {
    const el = page.current
    if (!el) return
    const read = () => setRoom(el.clientWidth > SLIM_PANEL_ROOM)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [page])
  return room
}

/**
 * What an epic's chat shows of its lifecycle (close-and-delete-epics decisions 8,
 * 10; an-epic-has-its-own-branch decisions 8, 9): archived, the line above the
 * composer with Unarchive; completed, the same line with Reopen; while its
 * agent's offer stands and nothing of it is in progress, the Complete card at
 * the thread's end, saying how many features Complete merges to main first.
 * Its recent merges are its shipped features, newest first, each dated by its
 * last activity (the merge is a shipped feature's last).
 */
function epicChatTail(
  projectId: string,
  chat: ThreadEntry | undefined,
  features: readonly FeatureListItem[],
  actions: ReturnType<typeof useEpicActions>,
): { tail?: ReactNode; composerStrip?: ReactNode } {
  if (!chat) return {}
  if (chat.archivedAt !== undefined) {
    return {
      composerStrip: <EpicClosedLine archivedAt={chat.archivedAt} busy={actions.unarchiving} onUnarchive={() => actions.unarchive([chat.id])} />,
    }
  }
  if (chat.closedAt !== undefined) {
    return {
      composerStrip: <EpicClosedLine closedAt={chat.closedAt} busy={actions.reopening} onReopen={() => actions.reopen([chat.id])} />,
    }
  }
  if (chat.closeOfferedAt === undefined || actions.blockedFor(chat)) return {}
  // A request opened from "Merge to …" has that work, and does not complete the epic: the card waits for it to merge or close.
  const request = openRequestOf(chat)
  if (request && !request.completes) return {}
  return { tail: <EpicCompleteCard projectId={projectId} chat={chat} features={features} actions={actions} /> }
}
