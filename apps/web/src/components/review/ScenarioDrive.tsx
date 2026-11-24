import { useState, type ReactNode } from 'react'
import type { DriveScenario } from '@runcastle/core'
import { Button, IconButton, LINK, SegmentedControl, StatusLabel, cx } from '../../ui'
import { IconTerminal, IconX } from '../../icons'
import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { callMenu, hasCalls } from '../../lib/feature-ui/api-call'
import { scenarioFailureLine, scenarioMenu, scenarioTarget, showsScenarioNudge } from '../../lib/feature-ui/scenarios'
import { useScenarioChatDoor } from '../chat/ScenarioChat'
import { ApiView } from './ApiView'
import { DrivePanel } from './DrivePanel'
import { DriveButtonRefusal } from './drive-parts'
import { ScenarioControl } from './ScenarioPicker'
import { Term } from '../Term'

/**
 * What the human chose on a project's drive page — Blank app, App | API, the
 * hint's ✕ — kept for as long as runcastle's page is open, so coming back finds
 * them as they were (the-drive-keeps-your-place decision 7). Each is tied to
 * what it was chosen on (a landing, a drive), so a new one starts fresh.
 */
interface DrivePlace {
  blankOver: string | null
  view: 'app' | 'api'
  nudgeHiddenFor: string | null
}
const places = new Map<string, DrivePlace>()
const NO_PLACE: DrivePlace = { blankOver: null, view: 'app', nudgeHiddenFor: null }

/** Forget every drive page's choices (tests). */
export function forgetDrivePlaces(): void {
  places.clear()
}

function useDrivePlace(projectId: string): [DrivePlace, (change: Partial<DrivePlace>) => void] {
  const [place, setPlace] = useState<DrivePlace>(() => places.get(projectId) ?? NO_PLACE)
  const set = (change: Partial<DrivePlace>) => {
    const next = { ...(places.get(projectId) ?? place), ...change }
    places.set(projectId, next)
    setPlace(next)
  }
  return [place, set]
}

/** The live drive as the scenario controls read it — `driveInfo`'s slice. */
export interface ScenarioDriveInfo {
  devUrl: string
  /** The branch under the wheel: a ✕ on the nudge holds for this drive only. */
  branch?: string
  scenario?: DriveScenario
  scenarioSessionId?: string
}

/**
 * A human's running drive with its scenarios (drive-scenarios decisions 3, 7,
 * 8): the scenario control in the head switches scenario without a
 * restart, the panel follows each landing, a running scenario shows its output
 * and a failed one its actual error with Fix it. ＋ New scenario and Fix it open
 * the scenario chat on the page's chat column (design-mode decision 9), with the
 * drive left running behind it (test-drive-looks-the-part decision 18). Lap 2 (decisions 11, 14): an
 * App | API toggle when some scenario has a call, and the Blank app nudge while
 * the project has none.
 *
 * `featureId` is set on a feature drive (its own scenarios list first, notes
 * land on the feature); absent on a project drive.
 */
export function ScenarioDrive({
  projectId,
  featureId,
  drive,
  leading,
  trailing,
  footer,
  onCapture,
  onToChat,
}: {
  projectId: string
  featureId?: string
  drive: ScenarioDriveInfo
  /** The head's two ends: the way back, and Stop with the notes toggle. */
  leading?: ReactNode
  trailing?: ReactNode
  /** The window's status line, under the page. */
  footer?: ReactNode
  onCapture?: (png: Blob) => void
  /** An errand opened a chat: it lives on the chat page, so go there. */
  onToChat?: () => void
}) {
  const toast = useToast()
  const utils = trpc.useUtils()
  const scenariosQ = trpc.feature.driveScenarios.useQuery(
    featureId ? { projectId, featureId } : { projectId },
  )
  const menu = scenarioMenu(scenariosQ.data?.scenarios ?? [], {
    withOwnSection: !!featureId,
    runnerConfigured: scenariosQ.data?.runnerConfigured ?? false,
    handedAtReady: scenariosQ.data?.handedAtReady ?? false,
  })
  const refresh = () => void utils.feature.driveInfo.invalidate()
  const run = trpc.feature.runScenario.useMutation({
    onSuccess: (res) => {
      refresh()
      if (!res.ok) toast.push(res.denied)
    },
    onError: (e) => toast.push(e.message),
  })
  // The chat an errand opens is the page's, in its chat column.
  const chat = useScenarioChatDoor()
  const openChat = trpc.feature.openScenarioChat.useMutation({
    onSuccess: (res) => {
      refresh()
      chat?.opened(res.sessionId)
      onToChat?.()
    },
  })
  // Blank app: back to the plain URL, until the next landing takes it again.
  // App | API: the app stays mounted (hidden) under the API view, so it is not reloaded.
  // The nudge's ✕, held by the drive it was clicked on.
  const [{ blankOver, view, nudgeHiddenFor }, setPlace] = useDrivePlace(projectId)
  const setBlankOver = (landingId: string | null) => setPlace({ blankOver: landingId })
  const setView = (next: 'app' | 'api') => setPlace({ view: next })
  const setNudgeHiddenFor = (key: string | null) => setPlace({ nudgeHiddenFor: key })

  const scenario = drive.scenario
  const blank = !!scenario?.landingId && scenario.landingId === blankOver
  const target = blank ? { url: drive.devUrl, key: 'plain' } : scenarioTarget(drive.devUrl, scenario)
  const withCalls = hasCalls(menu)
  const api = withCalls && view === 'api'
  const driveKey = drive.branch ?? drive.devUrl
  const nudge = showsScenarioNudge({
    scenario,
    scenarios: scenariosQ.data?.scenarios,
    dismissed: nudgeHiddenFor === driveKey,
  })

  // On a scenario, Reload runs it again for a fresh start: the page the human
  // is on cannot be reloaded across origins, and the start's login link may be
  // used up (the-drive-keeps-your-place decisions 4 and 5).
  const onScenario = !blank && scenario?.status === 'landed' && !!scenario.entryUrl

  const pick = (file: string | null) => {
    if (file) run.mutate({ projectId, file })
    else setBlankOver(scenario?.landingId ?? null)
  }
  // The errand is named on the click, so Fix it renames the chat even when the
  // server briefs an already-live one instead of opening a new one.
  const newScenario = () => {
    chat?.begin({ kind: 'new' })
    openChat.mutate({ projectId })
  }
  const fix = (failed: DriveScenario) => {
    chat?.begin({ kind: 'fix', name: failed.name })
    openChat.mutate({ projectId, fixFile: failed.file })
  }

  const strip =
    scenario?.status === 'running' ? (
      <ScenarioRunning scenario={scenario} />
    ) : scenario?.status === 'failed' ? (
      <ScenarioFailed scenario={scenario} fixing={openChat.isPending} onFix={() => fix(scenario)} />
    ) : null

  // The line the lead handed with this scenario at ready (ready-hands-you-what-to-test decision 10).
  const check = !blank && scenario ? scenariosQ.data?.scenarios.find((s) => s.file === scenario.file)?.handed?.check : undefined

  const viewToggle = withCalls && (
    <SegmentedControl
      size="sm"
      label="Drive view"
      className="w-24"
      items={[
        { value: 'app', label: 'App' },
        { value: 'api', label: 'API' },
      ]}
      value={api ? 'api' : 'app'}
      onChange={setView}
    />
  )

  const toolbar = (
    <>
      <ScenarioControl menu={menu} scenario={scenario} blank={blank} onPick={pick} onNew={newScenario} />
      {viewToggle}
    </>
  )

  // Under the toolbar, inside the window (decision 4): the scenario's run and
  // the hint, read where the app is rather than above the frame.
  const above = (
    <>
      {/* New scenario and Fix it refused, say while the Fix-drive worker works (drive-chats-become-workers decision 13). */}
      {openChat.error && (
        <div className="shrink-0 border-b border-border-subtle px-4 py-2">
          <DriveButtonRefusal reason={openChat.error.message} />
        </div>
      )}
      {check && <ScenarioCheck check={check} />}
      {!api && strip}
      {nudge && (
        <p className="m-0 flex shrink-0 items-center gap-2 border-b border-border-subtle py-1 pr-1.5 pl-4 text-xs text-text-tertiary">
          <span className="min-w-0 flex-1">
            Setting this up by hand every time?{' '}
            {/* The word stays outside the link: a hint cannot sit inside a button (ready-to-publish decision 17). */}
            <button type="button" className={cx(LINK, 'font-medium')} onClick={newScenario}>
              Make it a
            </button>{' '}
            <Term id="scenario">scenario</Term>.
          </span>
          <IconButton size="sm" label="Hide this hint" icon={<IconX />} onClick={() => setNudgeHiddenFor(driveKey)} />
        </p>
      )}
    </>
  )

  return (
    <DrivePanel
      url={target.url}
      frameKey={target.key}
      leading={leading}
      toolbar={toolbar}
      trailing={trailing}
      strip={above}
      footer={footer}
      onCapture={onCapture}
      keep={{ projectId, devUrl: drive.devUrl, ...(drive.branch !== undefined ? { branch: drive.branch } : {}) }}
      {...(onScenario && scenario
        ? {
            reload: { label: 'Restart scenario', onReload: () => run.mutate({ projectId, file: scenario.file }), busy: run.isPending },
            openLabel: 'Open the scenario’s start in a new tab',
          }
        : {})}
      cover={
        api && (
          <ApiView projectId={projectId} calls={callMenu(menu)} scenario={scenario} strip={strip} onRun={pick} />
        )
      }
    />
  )
}

/** What to check in the scenario the drive is on: the lead's one line from ready. */
export function ScenarioCheck({ check }: { check: string }) {
  return (
    <p className="m-0 shrink-0 border-b border-border-subtle px-4 py-2 text-xs text-text-secondary">
      <span className="font-medium text-text">Check:</span> {check}
    </p>
  )
}

/** The live output of a scenario on its way to landing (decision 7). */
function ScenarioRunning({ scenario }: { scenario: DriveScenario }) {
  return (
    <div className="flex shrink-0 flex-col gap-1 border-b border-border-subtle px-4 py-2.5" role="status">
      <StatusLabel spinning size="sm">
        Running {scenario.name}…
      </StatusLabel>
      {scenario.output && (
        <pre className="m-0 max-h-24 overflow-auto font-mono text-xs whitespace-pre-wrap text-text-tertiary">
          {scenario.output}
        </pre>
      )}
    </div>
  )
}

/**
 * A failed scenario's actual error, where the human is looking (decision 3):
 * which one, why, and the tail of its output — and Fix it, which briefs the
 * scenario chat with exactly that. The app stays on its plain URL below.
 */
export function ScenarioFailed({
  scenario,
  fixing = false,
  onFix,
}: {
  scenario: DriveScenario
  fixing?: boolean
  onFix: () => void
}) {
  return (
    <div className="flex shrink-0 flex-col gap-2 border-b border-border-subtle bg-danger-subtle px-4 py-3 text-sm" role="alert">
      <span className="font-medium text-danger-text">{scenarioFailureLine(scenario)}</span>
      {scenario.failure?.outputTail && (
        <pre className="m-0 max-h-40 overflow-auto rounded-md bg-surface-inset px-2.5 py-2 font-mono text-xs whitespace-pre-wrap text-text-secondary">
          {scenario.failure.outputTail}
        </pre>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary" icon={<IconTerminal />} loading={fixing} onClick={onFix}>
          Fix it
        </Button>
        <span className="text-xs text-text-tertiary">Opens the scenario chat with this file and its output</span>
      </div>
    </div>
  )
}
