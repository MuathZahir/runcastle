import { useCallback, useEffect, useState } from 'react'
import { parseFeatureView, type FeatureShelf, type FeatureView } from './routes'
import type { SettingsLocation } from './settings'

/**
 * Workspace navigation state for the pipeline-first shell (app-redesign).
 *
 * The redesign replaces the old tab model with a single selected feature and
 * the panel view beside its chat.
 *
 * Only `selectedFeatureId`, the guidance toggle and each
 * feature's last view persist across reloads — the command palette and Draft
 * overlay are ephemeral session state.
 */

/** Client-tracked active test drive (at most one globally, server-enforced). */
export interface DriveState {
  featureId: string
  branch: string
  /** A restart cut the drive off: nothing runs, and Stop returns the checkout. */
  cutOff?: boolean
  /** Whose drive it is: the human's own, or the Review worker's (triage-batch decision 5). */
  purpose?: 'human' | 'review' | 'lead'
  /** The Review worker driving a `review` drive, and its label. */
  workerId?: string
  workerLabel?: string
}

const SELECTED_KEY = 'runcastle.selected.v1'
const GUIDANCE_KEY = 'runcastle.guidance'
const FEATURE_VIEW_KEY = 'runcastle.feature.tab'

/** Per-project selected-feature key so switching projects never restores a
 *  feature from another project (multi-project, issue #45). */
function selectedKeyFor(projectId: string): string {
  return `${SELECTED_KEY}:${projectId}`
}

/** Per-feature, so each feature reopens on the view it was left on (decision 8). */
function featureViewKeyFor(featureId: string): string {
  return `${FEATURE_VIEW_KEY}:${featureId}`
}

/**
 * Which view a feature opens on when nothing names one (one-chat-layout-everywhere
 * decision 8): the view it was left on, if that is still a view — a feature
 * left on the retired Overview or Tickets tab reopens on Work, one left on
 * Chat with the panel closed. Else the chat alone, which is the page
 * (design-mode decision 5): nothing opens the panel by itself. A draft has no
 * chat, so its body is the page whatever was remembered, at the bare address.
 */
export function initialTab({
  stored,
  isDraft,
}: {
  /** The raw remembered value — anything unrecognised is treated as nothing. */
  stored: string | null
  isDraft: boolean
}): FeatureView {
  if (isDraft) return 'work'
  return parseFeatureView(stored) ?? 'chat'
}

/**
 * A draft, or one archived as a draft: it never started, so no branch was cut
 * (it has no base) and there is no chat. Its page is the draft's
 * (an-epic-s-agent-can-change-its-drafts decision 5).
 */
export function neverStarted(feature: { status: string; baseBranch?: string | null } | undefined): boolean {
  return feature?.status === 'draft' || (feature?.status === 'archived' && !feature.baseBranch)
}

/**
 * {@link initialTab} for a feature row, read against what this browser
 * remembers for it. A feature the list does not know (yet) opens on whatever
 * was remembered, else the chat alone.
 */
export function rememberedView(featureId: string, feature?: { status: string; baseBranch?: string | null } | undefined): FeatureView {
  return initialTab({
    stored: readLS(featureViewKeyFor(featureId)),
    isDraft: neverStarted(feature),
  })
}

function readLS(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeLS(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // storage may be unavailable (private mode) — non-fatal
  }
}

function removeLS(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // storage may be unavailable (private mode) — non-fatal
  }
}

/** The All features page as it stands: its shelf, and the epic it is narrowed to (epics-hold-their-own-work decision 5). */
export interface AllFeaturesState {
  shelf: FeatureShelf
  epicId: string | null
}

export interface WorkspaceApi {
  /** The feature whose pipeline fills the workspace, or null (empty state). */
  selectedFeatureId: string | null
  /**
   * The rail's pinned project row is selected (decision 20), so the project
   * workspace fills the body instead of the selected feature's. Kept beside
   * `selectedFeatureId` rather than folded into it: the feature you were last on
   * is still the one you come back to when you leave the project workspace.
   */
  projectSelected: boolean
  /** With `projectSelected`: its Conversations page is open, not its chat. */
  conversations: boolean
  /**
   * The All features page fills the body (epics-hold-their-own-work decision 2),
   * or null. Like the project row it leaves `selectedFeatureId` alone.
   */
  allFeatures: AllFeaturesState | null
  /**
   * The page of every waiting question fills the body
   * (one-queue-for-every-waiting-question). It leaves the selection alone, so
   * leaving it returns to what was open.
   */
  questions: boolean
  /**
   * The selected feature's view — the panel view beside its chat, or the chat
   * alone. Shell state rather than the page's, so the address bar can name it
   * and drive it (one-chat-layout-everywhere decision 8).
   */
  featureView: FeatureView
  /** Command palette (⌘K) open. */
  cmdkOpen: boolean
  /**
   * Where settings is open, or null for closed. A location rather than a flag:
   * every caller — the titlebar, the palette, an error message pointing at
   * "Settings → Workers" — says which page (and optionally which field) it wants,
   * so the human lands on the row instead of on the dialog.
   */
  settings: SettingsLocation | null
  /** Show the one-line guide captions on the next-step bar and phase bodies. */
  guidance: boolean

  /** Select a feature on `view` (the chat alone when omitted), or `null` to return to
   *  the project home (clears the phase pin and the project row). The view is remembered for that feature. */
  select: (featureId: string | null, view?: FeatureView) => void
  /** Switch the selected feature's view, remembered for that feature. */
  selectView: (view: FeatureView) => void
  /** Select the pinned project row — the project workspace fills the body. */
  selectProject: () => void
  /** The project workspace, on whichever of its pages is up: a door that opens something over it. */
  showProject: () => void
  openConversations: () => void
  /** The All features page: on Backlog over every epic unless told otherwise. */
  openAllFeatures: (page?: { shelf?: FeatureShelf | undefined; epicId?: string | null | undefined }) => void
  /** The page of waiting questions. */
  openQuestions: () => void
  setCmdk: (open: boolean) => void
  /** Open settings, on General unless the caller names somewhere else. */
  openSettings: (location?: SettingsLocation) => void
  closeSettings: () => void
  toggleGuidance: () => void
}

export function useWorkspace(projectId: string): WorkspaceApi {
  const selectedKey = selectedKeyFor(projectId)
  const [selectedFeatureId, setSelected] = useState<string | null>(() => readLS(selectedKey))
  // A first guess from storage; the shell's landing settles it once the feature
  // list says whether the feature is a draft.
  const [featureView, setFeatureView] = useState<FeatureView>(() => {
    const selected = readLS(selectedKey)
    return (selected && parseFeatureView(readLS(featureViewKeyFor(selected)))) || 'chat'
  })
  // Ephemeral like the phase pin: the pinned row is always in the rail, so a
  // reload landing back on your feature is the right resting state.
  const [projectSelected, setProjectSelected] = useState(false)
  const [conversations, setConversations] = useState(false)
  const [allFeatures, setAllFeatures] = useState<AllFeaturesState | null>(null)
  const [questions, setQuestions] = useState(false)
  const [cmdkOpen, setCmdk] = useState(false)
  const [settings, setSettings] = useState<SettingsLocation | null>(null)
  const [guidance, setGuidance] = useState(() => readLS(GUIDANCE_KEY) !== '0')

  useEffect(() => {
    if (selectedFeatureId) writeLS(selectedKey, selectedFeatureId)
    else removeLS(selectedKey)
  }, [selectedFeatureId, selectedKey])
  useEffect(() => {
    writeLS(GUIDANCE_KEY, guidance ? '1' : '0')
  }, [guidance])

  // `null` deselects, which is how the project home is reached without leaving
  // the project.
  //
  // The view is remembered here, on the deliberate act, rather than by an effect
  // over the state: the state's first value is only a guess, and an effect would
  // overwrite what was remembered with it before the landing had a say.
  const select = useCallback((featureId: string | null, view: FeatureView = 'chat') => {
    setSelected(featureId)
    setFeatureView(view)
    if (featureId) writeLS(featureViewKeyFor(featureId), view)
    setProjectSelected(false)
    setConversations(false)
    setAllFeatures(null)
    setQuestions(false)
    setCmdk(false)
  }, [])

  // Leaves `selectedFeatureId` alone — the project workspace is a swap, not a
  // deselection, so leaving it puts you back on the feature you were reading.
  const selectProject = useCallback(() => {
    setProjectSelected(true)
    setConversations(false)
    setAllFeatures(null)
    setQuestions(false)
    setCmdk(false)
  }, [])

  const showProject = useCallback(() => {
    setProjectSelected(true)
    setAllFeatures(null)
    setQuestions(false)
    setCmdk(false)
  }, [])

  const openConversations = useCallback(() => {
    setProjectSelected(true)
    setConversations(true)
    setAllFeatures(null)
    setQuestions(false)
    setCmdk(false)
  }, [])

  const openAllFeatures = useCallback(
    (page: { shelf?: FeatureShelf | undefined; epicId?: string | null | undefined } = {}) => {
      setAllFeatures({ shelf: page.shelf ?? 'backlog', epicId: page.epicId ?? null })
      setProjectSelected(false)
      setConversations(false)
      setQuestions(false)
      setCmdk(false)
    },
    [],
  )

  const openQuestions = useCallback(() => {
    setQuestions(true)
    setCmdk(false)
  }, [])

  const selectView = useCallback(
    (view: FeatureView) => {
      setFeatureView(view)
      if (selectedFeatureId) writeLS(featureViewKeyFor(selectedFeatureId), view)
    },
    [selectedFeatureId],
  )

  // Opening settings closes the palette so only one overlay is up at a time.
  const openSettings = useCallback((location: SettingsLocation = { page: 'general' }) => {
    setSettings(location)
    setCmdk(false)
  }, [])
  const closeSettings = useCallback(() => setSettings(null), [])
  const toggleGuidance = useCallback(() => setGuidance((v) => !v), [])

  return {
    selectedFeatureId,
    projectSelected,
    conversations,
    allFeatures,
    questions,
    featureView,
    cmdkOpen,
    settings,
    guidance,
    select,
    selectView,
    selectProject,
    showProject,
    openConversations,
    openAllFeatures,
    openQuestions,
    setCmdk,
    openSettings,
    closeSettings,
    toggleGuidance,
  }
}
