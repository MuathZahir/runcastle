import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { trpc } from '../trpc'
import { neverStarted, rememberedView, useWorkspace, type DriveState } from '../lib/workspace'
import type { ProjectNavApi } from '../lib/use-project-nav'
import { useProjectTalk } from '../lib/use-project-talk'
import { useLivePoll } from '../lib/live'
import { isNoteHotkey } from '../lib/project-notes'
import { isThisProjectDrive } from '../lib/project-drive'
import { workspaceView } from '../lib/project-workspace'
import { landingFeature } from '../lib/feature-ui'
import {
  insideProject,
  addressedView,
  featureViewOf,
  locationFor,
  parsePath,
  projectIdOf,
  type AppLocation,
  type FeatureView,
} from '../lib/routes'
import { AddressSettled, backInApp, currentPath, threadInUrl, useHistorySync } from '../lib/use-history-sync'
import { LandOnChatProvider, landingView } from '../lib/land-on-chat'
import { SidebarThreadsProvider } from '../lib/sidebar-threads'
import { FeatureCommandsProvider } from '../lib/feature-commands'
import { useIsPhone } from '../lib/use-phone'
import type { FeatureListItem, PrepView } from '../lib/api'
import { Sidebar } from './Sidebar'
import { LiveWorkingNow, type LiveWorkingEntry } from './LiveWorkingNow'
import { setPendingWorker, takePendingThread, takePendingWorker } from '../lib/pending-worker'
import { Frame, useFrame } from './Frame'
import { FeatureCrash, Workspace } from './Workspace'
import { ErrorBoundary } from './ErrorBoundary'
import { ProjectWorkspace } from './ProjectWorkspace'
import { AllFeaturesView } from './project/AllFeaturesView'
import { CommandPalette, preloadCommandPalette } from './lazy'
import { QuestionsPage, useQueueShortcut, type WaitingQuestion } from './QuestionQueue'
import { NoteCapture } from './NoteCapture'
import { OpenSettingsProvider } from './settings/MessageWithSettingsLink'
import { SettingsDialog } from './settings/SettingsDialog'
import { PHONE_LINK_FIELD } from './settings/PhoneLinkSection'
import { useOpenGlossary } from './GlossaryDialog'
import { FeatureLinksContext, type FeatureLinks } from './chat/thread/FeatureCardItems'
import { useSetInvolvement } from './involvement/InvolvementControls'
import { ChatLinksContext, type ChatLinks, type WorkerPlace } from './chat/ChatLink'
import { seedNewChat } from '../lib/new-door'

/** A worker's feature, for a `worker:` link: read once per id, since a worker never changes feature. */
function useWorkerPlace(projectId: string, workerId: string): WorkerPlace | null {
  return trpc.worker.locate.useQuery({ projectId, workerId }, { staleTime: Number.POSITIVE_INFINITY }).data ?? null
}

/**
 * The runcastle IDE shell for a single project (app-redesign, multi-project #45).
 * The frame (DESIGN.md §Frame): the project sidebar on the canvas, and the
 * content panel holding one view — the selected feature (with its details
 * panel), the project home or the draft form. ⌘K opens the
 * command palette, ⌘B collapses the sidebar. Everything here is scoped to `projectId`; the outer
 * shell picks which project (or the portfolio home) is showing. The active test
 * drive (at most one globally) is shell state, shared by the workspace and status
 * bar.
 *
 * It also owns the in-project half of the URL (decision 1) — the feature, the
 * chat and its conversations — because it is the only place that can resolve a
 * feature slug to the id the state machine selects by.
 */
export function ProjectShell({ projectId, nav }: { projectId: string; nav: ProjectNavApi }) {
  const ws = useWorkspace(projectId)
  const {
    selectedFeatureId,
    projectSelected,
    select,
    selectView,
    selectProject,
    showProject,
    openConversations,
    openAllFeatures,
    openQuestions,
    setCmdk,
  } = ws
  const [startedDrive, setDriving] = useState<DriveState | null>(null)
  const [newChatRequest, setNewChatRequest] = useState(0)
  // Arriving with no place in the address: the project's home
  // (a-home-screen-worth-opening decision 6).
  const [homeRequest, setHomeRequest] = useState(false)
  const consumeHomeRequest = useCallback(() => setHomeRequest(false), [])
  // Note capture is shell state for one reason: it is mounted HERE, so it exists
  // on every in-project screen and on none of the portfolio home (decisions #2).
  // All three doors onto it — the titlebar button, the hotkey and the palette
  // row — set the same flag (decisions #3).
  // Each press is also counted, so one landing while the bar is already up still
  // reaches it — over the saved line it starts the next note.
  const [capturing, setCapturing] = useState(false)
  const [jots, setJots] = useState(0)
  const jot = () => {
    setCapturing(true)
    setJots((n) => n + 1)
  }
  // The help menu's and the palette's two doors (ready-to-publish decisions 9, 16).
  const openGlossary = useOpenGlossary()
  const openPhoneSetup = () => ws.openSettings({ page: 'general', field: PHONE_LINK_FIELD })
  // The saved line's View: the project workspace, with its Notes card brought
  // into view — selecting the workspace alone does nothing visible from the
  // workspace itself, or with the card scrolled off (decisions #16).
  const [inboxRequest, setInboxRequest] = useState(0)
  const openInbox = () => {
    showProject()
    setInboxRequest((request) => request + 1)
  }
  const consumeInboxRequest = () => setInboxRequest(0)
  // The titlebar's drive pill: the project workspace, with its live project
  // drive brought to the front (project-level-test-drive decision 4).
  const [driveRequest, setDriveRequest] = useState(0)
  const openDrive = () => {
    showProject()
    setDriveRequest((request) => request + 1)
  }
  const consumeDriveRequest = () => setDriveRequest(0)
  // The frame's sidebar state is app-wide (Frame.tsx); the palette toggles it.
  const frame = useFrame()
  const list = trpc.feature.list.useQuery({ projectId }, { refetchInterval: useLivePoll() })
  // The project's chats, for search's epics: and the epics a chat links: off the list the sidebar polls.
  const chats = trpc.thread.list.useQuery({ projectId }, { refetchInterval: useLivePoll() }).data
  // The project conversation, polled once here and read by the pinned rail row,
  // the project workspace and both "talk it through" doors.
  const talk = useProjectTalk(projectId)
  // Whether the repo is born empty: Start the project's line, and no drive door.
  // It runs git, so it lets the project's features answer first (chats-never-get-stuck decision 6).
  const prep = trpc.project.prep.useQuery({ projectId }, { enabled: !list.isPending }) as { data?: PrepView }
  const empty = prep.data?.empty ?? true
  // The one drive query every drive surface polls, read for the titlebar pill.
  const slot = trpc.feature.driveInfo.useQuery({ projectId }, { refetchInterval: useLivePoll() }).data
  const projectDrive = isThisProjectDrive(slot, projectId) ? slot : null
  // The drive this shell started, or the feature drive the server says is up:
  // after a reload, or the review agent's, the way back to it is the same.
  const driving =
    startedDrive ??
    (slot?.featureId
      ? {
          featureId: slot.featureId,
          branch: slot.branch,
          ...(slot.cutOff ? { cutOff: true } : {}),
          // Whose drive it is (triage-batch decision 5): the review's is labelled as the agent's.
          ...(slot.purpose ? { purpose: slot.purpose } : {}),
          ...(slot.workerId ? { workerId: slot.workerId } : {}),
          ...(slot.workerLabel ? { workerLabel: slot.workerLabel } : {}),
        }
      : null)

  const features = list.data

  // A worker's chat on its feature's page (triage-batch decision 15): the
  // feature opens on its chat and the page brings that worker to the front.
  const [workerRequest, setWorkerRequest] = useState<{ featureId: string; workerId: string } | null>(null)
  const consumeWorkerRequest = useCallback(() => setWorkerRequest(null), [])

  /**
   * Open a feature on `view`, or — when nothing names one (the rail, the
   * palette, a link that only says "this feature") — on the view it was left
   * on, else the chat alone (one-chat-layout-everywhere decision 8,
   * design-mode decision 5). `null` is the project home.
   */
  const openFeature = useCallback(
    (featureId: string | null, view?: FeatureView) => {
      if (!featureId) return select(null)
      select(featureId, view ?? rememberedView(featureId, features?.find((f) => f.id === featureId)))
    },
    [select, features],
  )

  // On a phone the list opens a feature on its chat, full screen: its other
  // views are what the chat's "…" opens.
  const phone = useIsPhone()
  const openChosen = useCallback(
    (featureId: string | null, view?: FeatureView) => {
      openFeature(featureId, view ?? (phone ? 'chat' : undefined))
    },
    [openFeature, phone],
  )
  const openWorkerChat = useCallback(
    (featureId: string, workerId: string) => {
      setWorkerRequest({ featureId, workerId })
      openFeature(featureId, 'chat')
    },
    [openFeature],
  )
  // A chat's feature rows read the sidebar's list and open a feature as its row does.
  // …and a created row's "Involve me in" picker saves through it (how-involved-am-i decision 3).
  const involvement = useSetInvolvement()
  const featureLinks = useMemo<FeatureLinks>(
    () => ({ features: features ?? [], openFeature: openChosen, involvement }),
    [features, openChosen, involvement],
  )
  // The New door (decisions.md #12): open the project workspace on a FRESH
  // conversation — an empty thread its first message starts, as the New chat
  // card opens one, whatever else is running (chat-as-web-components decision 14).
  const newChat = useCallback(() => {
    selectProject()
    setNewChatRequest((request) => request + 1)
  }, [selectProject])
  // An epic agent's `new:` link: the New screen, its words in the composer
  // after any left unsent there (new-work-finds-its-own-home decision 3).
  const openNew = useCallback(
    (words: string) => {
      seedNewChat(projectId, words, [], true)
      newChat()
    },
    [projectId, newChat],
  )
  // An `epic:` link: that epic's chat, as its card opens it.
  const openEpic = useCallback(
    (chatId: string) => {
      setThreadRequest(chatId)
      selectProject()
    },
    [selectProject],
  )
  // …and so do the links an agent writes in its own words (chats-link-to-what-they-name).
  const chatLinks = useMemo<ChatLinks>(
    () => ({ projectId, features: features ?? [], openFeature: openChosen, openWorker: openWorkerChat, useWorkerPlace, openNew, epics: chats ?? [], openEpic }),
    [projectId, features, openChosen, openWorkerChat, openNew, chats, openEpic],
  )

  // Every session launch under this shell lands on its feature's chat. On the
  // feature already on screen the open panel stays (the launch changes only the
  // chat column); anywhere else it is the chat alone — a view switch like any
  // other, so it is remembered and Back undoes it. A draft's body is its page,
  // not a panel, so a draft's Start lands on the chat alone.
  const shownView = ws.featureView
  const landOnChat = useCallback(
    (featureId: string) => {
      const onScreen =
        selectedFeatureId &&
        !projectSelected &&
        features?.find((f) => f.id === selectedFeatureId)?.status !== 'draft'
      select(featureId, landingView(featureId, { featureId: onScreen ? selectedFeatureId : null, view: shownView }))
    },
    [select, selectedFeatureId, projectSelected, features, shownView],
  )

  /**
   * Where to land, once and only once, when the feature list first arrives
   * (decision 1 + decision 4). Three sources in order: the address bar, then
   * what this project stored, then the rail's own triage order — the rule that
   * replaced `list.data[0]`, which was newest-created and lane-blind and so
   * opened parked drafts and shipped retrospectives (findings F10.4).
   *
   * A slug in the URL that no longer names a feature falls through to the same
   * triage rule rather than to the stored selection: the address was explicit,
   * so silently restoring some unrelated feature would be the wrong repair.
   */
  const [landed, setLanded] = useState(false)
  const [urlAtMount] = useState(() => parsePath(currentPath()))
  useEffect(() => {
    if (landed || !features) return
    const addressed = insideProject(urlAtMount, projectId)

    if (addressed?.kind === 'chat') {
      // The chat page with no chat named is the home's own address: a reload
      // of the home stays on it (a-home-screen-worth-opening decision 6), and a
      // phone lands on its list there (a-chat-link-always-opens-that-chat decision 2).
      if (threadInUrl()) selectProject()
      else if (phone) select(null)
      else {
        selectProject()
        setHomeRequest(true)
      }
    }
    else if (addressed?.kind === 'conversations') openConversations()
    else if (addressed?.kind === 'features') openAllFeatures(addressed)
    else if (addressed?.kind === 'questions') {
      // Over the project's home, so leaving the page from a link lands there.
      selectProject()
      setHomeRequest(true)
      openQuestions()
    }
    else if (addressed) {
      // A view in the address wins, Work included when the address names it; a
      // bare feature path restores the remembered one — which, after a reload,
      // is the view the path was showing anyway.
      const named = features.find((f) => f.slug === addressed.featureSlug)
      if (named) openFeature(named.id, addressedView(addressed))
      else if (phone) select(null)
      else {
        openFeature(landingFeature(features)?.id ?? null)
      }
    } else if (phone) {
      // A phone lands on the list: nothing opens by itself, nothing stored is restored.
      select(null)
    } else {
      // No place in the address: the project's home. Nothing stored is restored
      // (a-home-screen-worth-opening decision 6).
      selectProject()
      setHomeRequest(true)
    }
    setLanded(true)
  }, [
    landed,
    features,
    projectId,
    urlAtMount,
    phone,
    select,
    openFeature,
    selectProject,
    openConversations,
    openAllFeatures,
    openQuestions,
  ])

  // A worker's chat asked for from another project's line (pending-worker.ts):
  // once landed on its feature, bring that worker to the front.
  useEffect(() => {
    if (!landed) return
    const asked = takePendingWorker(projectId)
    if (asked) openWorkerChat(asked.featureId, asked.workerId)
  }, [landed, projectId, openWorkerChat])

  // A row in the foot's list of who is working
  // (no-worker-limit-and-the-foot-shows-everyone-working decision 5): that
  // agent's chat, entering its project first when it is another's.
  const openWorkingEntry = (e: LiveWorkingEntry) => {
    const isWorker = e.role === 'worker' || e.role === 'review'
    if (e.projectId !== projectId) {
      if (isWorker && e.featureId) setPendingWorker({ projectId: e.projectId, featureId: e.featureId, workerId: e.id })
      return nav.enterProject(e.projectId, e.featureSlug ?? undefined)
    }
    if (e.role === 'orchestrator') {
      setThreadRequest(e.id)
      return ws.selectProject()
    }
    if (!e.featureId) return
    if (isWorker) return openWorkerChat(e.featureId, e.id)
    openChosen(e.featureId)
  }

  // The address this shell is showing, and the setters a Back or Forward drives.
  //
  // Null before the landing above has run: an address written then would be
  // corrected a render later, leaving a stray entry behind.
  // The selected feature, read once: the URL wants its slug, the titlebar's
  // third breadcrumb level wants its title (decision 11).
  const selectedFeature = features?.find((f) => f.id === selectedFeatureId)
  const selectedSlug = selectedFeature?.slug ?? null
  // A draft has no chat and no panel (decision 11): its body is the page, at the bare address.
  const featureView = neverStarted(selectedFeature) ? 'work' : ws.featureView
  const location: AppLocation | null =
    landed
      ? locationFor({
          projectId,
          projectSelected,
          conversations: ws.conversations,
          allFeatures: ws.allFeatures,
          questions: ws.questions,
          featureSlug: selectedSlug,
          featureView,
        })
      : null

  useHistorySync(location, (popped) => {
    // A pop that changed project — or left for the portfolio home — is the outer
    // nav's to handle: it remounts this shell, which reads the popped URL
    // through the landing above.
    if (!popped || projectIdOf(popped) !== projectId) return
    const inside = insideProject(popped, projectId)
    if (!inside) select(null) // a bare `/p/<id>`: the project home
    else if (inside.kind === 'chat') {
      selectProject()
      // Back to the home: the chat page with no chat named.
      if (!phone && !threadInUrl()) setHomeRequest(true)
    }
    else if (inside.kind === 'conversations') openConversations()
    else if (inside.kind === 'features') openAllFeatures(inside)
    else if (inside.kind === 'questions') openQuestions()
    else {
      // The popped path says exactly which view — a bare one is Work, not
      // "whatever was remembered", or Back from a tab could never reach it.
      const named = features?.find((f) => f.slug === inside.featureSlug)
      if (named) select(named.id, featureViewOf(inside))
      else openFeature(phone ? null : (landingFeature(features ?? [])?.id ?? null))
    }
  })

  // Global ⌘K / Ctrl-K → command palette, ⌘/Ctrl+J → jot a note.
  //
  // The note chord has to fire with the focus inside an embedded terminal, which
  // is where most of the time is spent — xterm would otherwise send Ctrl+J's LF
  // to the PTY and cancel the event. `mapTerminalKey` swallows it there without
  // cancelling, which is what lets it reach this listener (lib/terminal-keys).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCmdk(true)
      } else if (isNoteHotkey(e)) {
        e.preventDefault()
        jot()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setCmdk])

  // A phone raises its keyboard only for a field focused as the tap is handled,
  // so search's code must already be here when its icon is tapped.
  useEffect(() => {
    if (phone) preloadCommandPalette()
  }, [phone])

  // A feature's page asked for the thread holding it.
  const [threadRequest, setThreadRequest] = useState<string | null>(null)

  // The page of every waiting question (one-queue-for-every-waiting-question):
  // G anywhere outside a field, the sidebar's line, or the palette.
  const waitingCount = trpc.thread.waitingQuestions.useQuery({ projectId }, { enabled: ws.cmdkOpen }).data?.length ?? 0
  useQueueShortcut(openQuestions)
  // Leaving it steps back to where it was opened from; opened by a link, to the project's home.
  const leaveQuestions = () =>
    backInApp(() => {
      selectProject()
      setHomeRequest(true)
    })
  const openQuestionChat = (q: WaitingQuestion) => {
    if (q.home.kind === 'feature') openFeature(q.home.featureId, 'chat')
    else {
      setThreadRequest(q.home.threadId)
      selectProject()
    }
  }
  // An epic's chat asked for from the portfolio (its queue, a card's line): open
  // it once landed, in place of the home the landing asked for.
  useEffect(() => {
    if (!landed) return
    const asked = takePendingThread(projectId)
    if (asked) {
      setHomeRequest(false)
      setThreadRequest(asked)
      selectProject()
    }
  }, [landed, projectId, selectProject])
  const consumeThreadRequest = useCallback(() => setThreadRequest(null), [])

  const view = workspaceView(ws)
  // The phone's chat bar Back: nothing open, which on a phone is the list.
  const backToList = () => select(null)
  // The details are one of the feature page's panel views (design-mode
  // decision 5), so the palette's toggle and the page's button are one switch.
  const detailsToggle =
    view === 'feature' ? () => ws.selectView(featureView === 'details' ? 'chat' : 'details') : undefined

  // An epic's chat, from whatever page is open.
  const openChat = (threadId: string) => {
    setThreadRequest(threadId)
    ws.selectProject()
  }

  const body =
    view === 'questions' ? (
      <QuestionsPage projectId={projectId} onClose={leaveQuestions} onOpenChat={openQuestionChat} />
    ) : view === 'features' && ws.allFeatures ? (
      <AllFeaturesView
        projectId={projectId}
        shelf={ws.allFeatures.shelf}
        epicId={ws.allFeatures.epicId}
        onChange={openAllFeatures}
        onOpen={(featureId) => openChosen(featureId)}
        onOpenEpic={openChat}
        // The open feature deleted from here: drop the stale selection, stay on the page.
        onDeleted={(featureId) => {
          if (featureId !== selectedFeatureId) return
          select(null)
          openAllFeatures(ws.allFeatures ?? {})
        }}
        onBackToList={backToList}
      />
    ) : view === 'project' ? (
      <ProjectWorkspace
        projectId={projectId}
        talk={talk}
        newChatRequest={newChatRequest}
        homeRequest={homeRequest}
        onConsumeHomeRequest={consumeHomeRequest}
        onConsumeNewChatRequest={() => setNewChatRequest(0)}
        inboxRequest={inboxRequest}
        onConsumeInboxRequest={consumeInboxRequest}
        empty={empty}
        conductor={prep.data?.conductor ?? null}
        repoKnown={prep.data !== undefined}
        conversations={ws.conversations}
        threadRequest={threadRequest}
        onConsumeThreadRequest={consumeThreadRequest}
        onOpenConversations={ws.openConversations}
        onCloseConversations={ws.selectProject}
        driveRequest={driveRequest}
        onConsumeDriveRequest={consumeDriveRequest}
        onBackToList={backToList}
        onOpenFeature={(featureId) => openChosen(featureId)}
        onOpenWorkerChat={openWorkerChat}
        onOpenAll={() => openAllFeatures()}
        onOpenArchived={(epicId) => openAllFeatures({ shelf: 'archived', epicId })}
      />
    ) : view === 'feature' && selectedFeatureId ? (
      // The feature view is the app's one unbounded render surface — it
      // renders whatever a feature's row, tickets and sessions say. Contain it
      // (findings F19): a crash in here keeps the sidebar, the other features
      // and every other project alive. Keyed by feature so selecting a
      // different one resets the boundary instead of leaving the crash face up.
      <ErrorBoundary
        key={`ws-${selectedFeatureId}`}
        label="feature view"
        fallback={(error) => <FeatureCrash featureId={selectedFeatureId} error={error} />}
      >
        <Workspace
          featureId={selectedFeatureId}
          view={featureView}
          onViewChange={ws.selectView}
          guidance={ws.guidance}
          driving={driving}
          onDriveChange={setDriving}
          onOpenThread={openChat}
          // Same exit as the sidebar's delete: drop the stale selection, land
          // on the project home.
          onDeleted={() => {
            ws.select(null)
            ws.selectProject()
          }}
          onBackToList={backToList}
          workerRequest={workerRequest}
          onConsumeWorkerRequest={consumeWorkerRequest}
          onOpenWorkerChat={openWorkerChat}
        />
      </ErrorBoundary>
    ) : null

  // A phone shows one thing at a time: with nothing open, the list — the bare
  // address, which on a desktop is the project home. Before the landing it
  // trusts the address rather than a stored selection the landing will drop.
  const nothingOpen = landed
    ? !projectSelected && !ws.allFeatures && !ws.questions && !selectedFeatureId
    : !insideProject(urlAtMount, projectId)

  const shell = (
    <>
      <Frame
        phoneShows={nothingOpen ? 'list' : 'page'}
        sidebar={
          <Sidebar
            projectId={projectId}
            nav={nav}
            view={view}
            selectedFeatureId={ws.selectedFeatureId}
            onSelect={openChosen}
            onSelectProject={ws.selectProject}
            onNewChat={newChat}
            onOpenChat={openChat}
            onOpenConversations={ws.openConversations}
            onOpenAllFeatures={openAllFeatures}
            allFeaturesShelf={ws.allFeatures?.shelf ?? null}
            allFeaturesEpicId={ws.allFeatures?.epicId ?? null}
            onOpenNote={jot}
            onOpenCmdk={() => setCmdk(true)}
            onOpenQueue={openQuestions}
            onOpenSettings={() => ws.openSettings()}
            onOpenPhoneSetup={openPhoneSetup}
            projectDriveBranch={projectDrive?.branch ?? null}
            onOpenProjectDrive={openDrive}
            onOpenFeatureDrive={(featureId) => openFeature(featureId, 'drive')}
            onOpenWorkerChat={openWorkerChat}
            driving={driving}
            onDriveChange={setDriving}
            workingNow={<LiveWorkingNow projectId={projectId} onOpen={openWorkingEntry} />}
          />
        }
      >
        {/* The view fills the panel. The feature's details are not mounted
            here: they are one of the feature page's panel views, and the
            palette's toggle switches the same `featureView` the page does. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col [&>*]:min-h-0 [&>*]:flex-1">
          {/* Until the landing, the page shown is the stored one, not the
              address's: it leaves the address's thread for the page it names. */}
          <AddressSettled.Provider value={landed}>{body}</AddressSettled.Provider>
        </div>
      </Frame>

      {/* Search, over the whole screen on a phone. Mounted only while open, so on
          a computer its code loads the first time it opens. */}
      {ws.cmdkOpen && (
        <CommandPalette
          open
          onClose={() => ws.setCmdk(false)}
          features={features ?? []}
          threads={chats ?? []}
          onOpenEpic={openChat}
          selectedFeatureId={ws.selectedFeatureId}
          onSelect={openChosen}
          onOpenSettings={() => ws.openSettings()}
          onOpenGlossary={openGlossary ? () => openGlossary() : undefined}
          onOpenPhoneSetup={openPhoneSetup}
          // The palette navigates, it never launches: this opens the project
          // home, where the conversation list decides new-versus-resume.
          onOpenProjectChat={ws.selectProject}
          onOpenNote={jot}
          onOpenQueue={openQuestions}
          questionsWaiting={waitingCount}
          onToggleSidebar={frame.toggleSidebar}
          onToggleDetails={detailsToggle}
          nav={nav}
        />
      )}

      {/* Mounted by the in-project shell, so capture is on every screen inside a
          project and on none of the portfolio home (decisions #2). */}
      <NoteCapture
        projectId={projectId}
        projectName={nav.currentProject?.name ?? ''}
        open={capturing}
        openRequest={jots}
        onClose={() => setCapturing(false)}
        onOpenInbox={openInbox}
      />

      {/* Settings is the computer's: a phone has none. */}
      {ws.settings && !phone && (
        <SettingsDialog
          projectId={projectId}
          projectName={nav.currentProject?.name ?? ''}
          project={nav.currentProject ?? undefined}
          location={ws.settings}
          onClose={ws.closeSettings}
          onDrawIcon={() => {
            ws.closeSettings()
            openNew('Draw this project’s icon from its logo.')
          }}
        />
      )}
    </>
  )

  // Anything under the shell — a ticket's error, a burn lane — can turn a
  // "Settings → Workers" pointer into a link that lands on the row it names.
  // And any session launch under it lands on that feature's chat.
  return (
    <OpenSettingsProvider open={ws.openSettings}>
      <LandOnChatProvider value={landOnChat}>
        <FeatureLinksContext.Provider value={featureLinks}>
          <ChatLinksContext.Provider value={chatLinks}>
            {/* The open page publishes its threads; the sidebar beside it lists them. */}
            <SidebarThreadsProvider>
              {/* …and its header's actions, for the palette's first group. */}
              <FeatureCommandsProvider>{shell}</FeatureCommandsProvider>
            </SidebarThreadsProvider>
          </ChatLinksContext.Provider>
        </FeatureLinksContext.Provider>
      </LandOnChatProvider>
    </OpenSettingsProvider>
  )
}

