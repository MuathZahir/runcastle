import {
  COMPACT_TEXT,
  DEFAULT_RUNTIME,
  type ConductorConfig,
  type Feature,
  isBuildWorkerKind,
  type PreparedKey,
  type Project,
  type SessionKind,
  type SessionRow,
  workerPlacement,
} from '@runcastle/core'
import { PROJECT_WORKTREE_SLUG, dataDir, projectWorktreesDir, scenarioDataDir, featureWorktreeDir } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { workers } from '../db/schema'
import type { AppCtx } from '../db/types'
import { type EditDenial, editDenyResponse, evaluateEditGuard, type HostWorker } from '../launcher/edit-guard'
import { evaluateCheckoutGuard, guardsCheckout, mentionsCommit } from '../launcher/checkout-guard'
import { evaluateInstallGuard } from '../launcher/install-guard'
import { evaluateLeadGuard } from '../launcher/lead-guard'
import { evaluateRemoteGuard } from '../launcher/remote-guard'
import { evaluateWorkerGuard } from '../launcher/worker-guard'
import { guardKindOf } from '../workers/drive'
import { getWorker, workerAssignment } from '../workers/service'
import { getRuntimeCtx } from '../launcher/runtime'
import { sessionAudience, toolsForAudience } from '../mcp/server'
import { clearSentMemoryOnStart } from '../mcp/sent-memory'
import {
  getSessionRow,
  markAgentWorking,
  markAwaitingInput,
  markSessionLive,
} from '../launcher/sessions'
import { emit, emitForSession } from '../services/events'
import { mergeInProgressAt, stagedPathsAt } from '../services/git'
import { featureStateLine } from '../services/feature-state'
import { isLeadSession } from '../services/lead-delivery'
import { isMachinePrompt, isRuncastlePrompt, typedAfterOpening } from '../services/lead-prompt'
import { markHumanMessage } from '../services/lead-status'
import { clearWait } from '../services/waits'
import { hasEverHadFeature, isEmptyRepo, keysToPrepare, readConductorConfig } from '../services/prep'
import { claimIconAsk } from '../services/project-icon'
import { getProjectById, tryGetFeature } from '../services/repo'
import { noteResolvedMerge, reconcileStandingConflict } from '../services/resolved-merge'
import { sizeAtTurnStart, sizeMidTurn } from '../threads/chat-size'
import { reviveIfRunning } from '../threads/revive'
import { agentHost } from '../threads/types'

/**
 * Hook receiver (SPEC §5.6): `POST /api/hooks/:event` for `session-start`,
 * `user-prompt`, `stop` and `session-end`. The request body is what the
 * standalone hook client sends: `{ event, sessionId, payload }` (payload = the
 * raw Claude Code hook JSON). Responses are the verified hook JSON shapes from
 * docs/research/CC-INTEGRATION-NOTES.md §3 — Claude Code injects
 * `hookSpecificOutput.additionalContext` as session/turn context.
 *
 * Golden rule: an unknown session id, a missing feature, or ANY thrown error
 * returns `{}` — a hook must never break a live session.
 */
const hooks = new Hono()

// Declare the encoding of every JSON response explicitly. The bytes are always
// UTF-8 (JS strings → UTF-8 on serialize), but a bare `application/json` lets
// Latin-1/CP1252-defaulting HTTP clients (e.g. Windows PowerShell 5.1) misdecode
// em-dashes into `â€"` mojibake — the E2E's observed symptom. Cheap insurance.
hooks.use('*', async (c, next) => {
  await next()
  if (c.res.headers.get('content-type') === 'application/json') {
    c.res.headers.set('content-type', 'application/json; charset=utf-8')
  }
})

interface HookBody {
  event?: string
  sessionId?: string
  payload?: Record<string, unknown>
}

hooks.post('/:event', async (c) => {
  const event = c.req.param('event')
  let sessionId: string | undefined
  try {
    const body = (await c.req.json().catch(() => ({}))) as HookBody
    sessionId = body.sessionId
    if (!sessionId) return c.json({})

    const ctx = await getRuntimeCtx()
    const session = getSessionRow(ctx, sessionId)
    if (!session) return c.json({})

    // Turn state (decisions §3) — the same bit for every kind, feature-scoped or
    // not: a project conversation waits on its human exactly as a grill does.
    // `Stop` says nothing else, so it answers here; `user-prompt` carries on to
    // the per-scope handler for its injected context.
    if (event === 'user-prompt' || event === 'stop') checkInFromTurn(ctx, session, body.payload)
    if (event === 'user-prompt') markAgentWorking(ctx, sessionId)
    if (event === 'stop') {
      markAwaitingInput(ctx, sessionId)
      // The turn that just ended may have committed a conflict's merge, and the
      // feature's one chat stays live after it — so ask git now, not at teardown.
      const feature = session.featureId ? tryGetFeature(ctx, session.featureId) : null
      if (feature) await reconcileStandingConflict(ctx, feature)
      return c.json({})
    }

    // Project-scoped sessions (`project` — see
    // PROJECT_SESSION_KINDS — and a `scenario` chat on a project drive) have no
    // feature. They still need the full
    // lifecycle — `markSessionLive` is what flips the row live and records the
    // id a later resume needs, so returning early here would strand the
    // conversation — but none of the feature briefing applies, and what they are
    // told instead differs per kind.
    if (!session.featureId) {
      switch (event) {
        case 'session-start':
          return c.json(await handleProjectScopedSessionStart(ctx, session, body.payload))
        case 'user-prompt':
          return c.json(await handleProjectScopedUserPrompt(ctx, session, body.payload))
        case 'session-end':
          return c.json(handleProjectScopedSessionEnd(ctx, session, body.payload))
        case 'pre-tool':
          return c.json(await handlePreToolUse(ctx, session, undefined, body.payload))
        default:
          return c.json({})
      }
    }

    const feature = tryGetFeature(ctx, session.featureId)
    if (!feature) return c.json({})

    switch (event) {
      case 'session-start':
        return c.json(handleSessionStart(ctx, sessionId, feature, body.payload))
      case 'user-prompt': {
        if (isLeadSession(session)) handleLeadPrompt(ctx, session, feature, body.payload)
        return c.json(handleUserPrompt(ctx, feature, session, body.payload))
      }
      case 'session-end':
        return c.json(await handleSessionEnd(ctx, session, feature, body.payload))
      case 'pre-tool':
        return c.json(await handlePreToolUse(ctx, session, feature, body.payload))
      default:
        return c.json({})
    }
  } catch (err) {
    // Never break the session on our account — but never fail silently either.
    console.error(`hook ${event} failed for session ${sessionId ?? '(none)'}`, err)
    if (event === 'session-start' && sessionId) await noteFailedCheckIn(sessionId, err)
    return c.json({})
  }
})

/**
 * A `SessionStart` that threw left its session unchecked-in: the row stays
 * `launching`. Say so on
 * the timeline, best effort — the failure may be the database itself — and
 * name the backstop: the agent's first turn hook checks it in
 * ({@link checkInFromTurn}).
 */
async function noteFailedCheckIn(sessionId: string, err: unknown): Promise<void> {
  try {
    const ctx = await getRuntimeCtx()
    const session = getSessionRow(ctx, sessionId)
    if (!session) return
    const reason = err instanceof Error ? err.message : String(err)
    emitForSession(ctx, session, {
      type: 'session.checkin_failed',
      message: `the agent started but runcastle could not record it (${reason}) — its first turn will check it in`,
      data: { sessionId, reason },
    })
  } catch (again) {
    console.error(`could not record the failed check-in of session ${sessionId}`, again)
  }
}

/**
 * `SessionStart` — fired for EVERY source (`startup`, `resume`, `clear`,
 * `compact`, `fork`), since the settings register a matcher per source. Only the
 * first one flips the row to `live` and schedules the kickoff (`markSessionLive`
 * is idempotent); the later ones exist to keep `ccSessionId`/`transcript_path`
 * current — after a `/clear` or a compaction the conversation Claude Code would
 * `--resume` is a different one, and a stale id resumes the wrong transcript.
 */
function handleSessionStart(
  ctx: AppCtx,
  sessionId: string,
  feature: Feature,
  payload: Record<string, unknown> | undefined,
): unknown {
  const ccSessionId = typeof payload?.session_id === 'string' ? payload.session_id : undefined
  const transcriptPath =
    typeof payload?.transcript_path === 'string' ? payload.transcript_path : undefined
  const source = typeof payload?.source === 'string' ? payload.source : undefined

  // A conversation that lost its context no longer holds what read tools sent it.
  clearSentMemoryOnStart(sessionId, source)
  const before = getSessionRow(ctx, sessionId)
  if (before && !startedByTyping(ctx, before)) {
    markSessionLive(ctx, sessionId, { ccSessionId, transcriptPath })
    if (before.status !== 'live') {
      emit(ctx, feature.id, {
        type: 'session.started',
        message: source === 'resume' ? 'session live (conversation resumed)' : 'session live',
        data: { sessionId, ccSessionId, transcriptPath, source: source ?? null },
      })
    }
  }

  const session = getSessionRow(ctx, sessionId)
  // After a compaction the agent holds only its own summary: it re-reads the
  // record before acting on it (lead-chats-stay-small decision 15). A worker
  // is handed its own assignment again, which no feature read returns.
  const context = sessionStartContext(ctx, feature, session)
  const afterCompaction = session ? workerAfterCompaction(ctx, session) ?? AFTER_COMPACTION : AFTER_COMPACTION
  return {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: source === 'compact' ? `${afterCompaction}\n${context}` : context,
    },
  }
}

/**
 * Whether a hook comes from an agent started as the human typed, with no
 * message sent yet (the-agent-is-ready-when-you-send decision 3): its chat still
 * reads as stopped, so the row and the timeline are left alone. The message
 * that takes it over marks the row live (`threads/host.ts`). Asked of an ended
 * row only: a live one's agent is running.
 */
function startedByTyping(ctx: AppCtx, session: SessionRow): boolean {
  return session.status === 'ended' && agentHost(ctx).startedEarly(session.id)
}

/** What a feature session's start context opens with when the start is a compaction's. */
export const AFTER_COMPACTION = 'Your context was just compacted. Before acting on the summary, call get_feature_context.'

/** What a worker's start context opens with after a compaction, above its assignment (workers-compact-like-leads). */
export const WORKER_AFTER_COMPACTION =
  'Your context was just compacted. Before acting on the summary, re-read your assignment below: it is the one you are working on, not a new one.'

/** What a drive worker's start context opens with after a compaction: its work is the human's asks under its briefing. */
export const DRIVE_WORKER_AFTER_COMPACTION =
  'Your context was just compacted. Your briefing still holds; before acting on the summary, make sure what the human last asked you is done, or say what is left.'

/**
 * A worker's after-compaction opening: the line, then its assignment as it was
 * given ({@link workerAssignment}), then the feature re-read when the session
 * can reach it. Undefined for a session that is no worker, or a worker the
 * human started with no assignment (it takes the lead's line).
 */
function workerAfterCompaction(ctx: AppCtx, session: SessionRow): string | undefined {
  if (session.kind !== 'worker') return undefined
  const w = getWorker(ctx, session.id)
  if (!w || w.kind === 'unassigned') return undefined
  const assignment = workerAssignment(w)
  const readsFeature = toolsForAudience(sessionAudience(ctx, session)).includes('get_feature_context')
  return [
    ...(assignment === undefined
      ? [DRIVE_WORKER_AFTER_COMPACTION]
      : [WORKER_AFTER_COMPACTION, '--- your assignment ---', assignment, '--- end of assignment ---']),
    ...(readsFeature ? ['Then call get_feature_context.'] : []),
  ].join('\n')
}

/** What an orchestrator chat's start context opens with after a compaction (agents-are-woken-only-when-it-matters decision 26). */
export const ORCHESTRATOR_AFTER_COMPACTION =
  "Your context was just compacted. Before acting on the summary, call get_project_context and read the briefs of the features you hold: each carries its cut's working agreement."

/** The same, for the project's one lasting orchestrator: it holds no features, so it looks up what it starts, never guesses it. */
export const LASTING_ORCHESTRATOR_AFTER_COMPACTION =
  'Your context was just compacted. Before acting on the summary, call get_project_context: the features and open epics there are what is really going on. read_epic, get_feature_context and read_feature_chat say how one is going. Words you pass on as the human’s must still be exactly theirs.'

/**
 * A turn hook (`UserPromptSubmit`, `Stop`) carries the conversation's
 * `session_id` and `transcript_path` too, so it backs up `SessionStart`: a
 * session whose start hook never arrived (it timed out client-side on a slow
 * server moment) is checked in here, and an id a missed `/clear` start left
 * stale is brought current. Without it the row keeps no id, and the next start
 * of the thread's process has no conversation to load. A row that already
 * holds this id is left alone. An ended row comes back only when the agent host
 * runs its process (the-orchestrator-is-never-locked-out decision 2): a late
 * turn hook from a killed process must not undo its stop.
 */
function checkInFromTurn(ctx: AppCtx, session: SessionRow, payload: Record<string, unknown> | undefined): void {
  const ccSessionId = typeof payload?.session_id === 'string' ? payload.session_id : undefined
  if (!ccSessionId) return
  const transcriptPath =
    typeof payload?.transcript_path === 'string' ? payload.transcript_path : undefined
  if (session.status === 'ended') return void reviveIfRunning(ctx, session, 'turn', { ccSessionId, transcriptPath })
  if (session.status === 'live' && session.ccSessionId === ccSessionId) return
  markSessionLive(ctx, session.id, { ccSessionId, transcriptPath })
  if (session.status === 'live') return
  emitForSession(ctx, session, {
    type: 'session.started',
    message: 'session live (checked in by its first turn — its start hook never arrived)',
    data: { sessionId: session.id, ccSessionId, transcriptPath, source: null },
  })
}

// --- project-scoped (`project`) session hooks --------------------------------

/**
 * `SessionStart` for a project-scoped conversation, either kind. Same lifecycle
 * bookkeeping as the feature path — flip live, keep `ccSessionId`/
 * `transcript_path` current across `/clear` and compaction — with a
 * kind-appropriate brief instead of a feature one. The bookkeeping is
 * kind-agnostic; only the injected context and the event wording are not.
 */
async function handleProjectScopedSessionStart(
  ctx: AppCtx,
  session: SessionRow,
  payload: Record<string, unknown> | undefined,
): Promise<unknown> {
  const ccSessionId = typeof payload?.session_id === 'string' ? payload.session_id : undefined
  const transcriptPath =
    typeof payload?.transcript_path === 'string' ? payload.transcript_path : undefined
  const source = typeof payload?.source === 'string' ? payload.source : undefined

  const noun = projectScopedNoun(session.kind)
  clearSentMemoryOnStart(session.id, source)
  const before = getSessionRow(ctx, session.id) ?? session
  if (!startedByTyping(ctx, before)) {
    markSessionLive(ctx, session.id, { ccSessionId, transcriptPath })
    if (before.status !== 'live') {
      emitForSession(ctx, session, {
        type: 'session.started',
        message: source === 'resume' ? `${noun} live (resumed)` : `${noun} live`,
        data: { sessionId: session.id, ccSessionId, transcriptPath, source: source ?? null },
      })
    }
  }

  return {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: await projectScopedStartAfter(ctx, session, source),
    },
  }
}

/**
 * A project-scoped session's start context, opened after a compaction with the
 * orchestrator's re-read, or a project drive worker's ({@link workerAfterCompaction}).
 */
async function projectScopedStartAfter(ctx: AppCtx, session: SessionRow, source: string | undefined): Promise<string> {
  const context = await projectScopedStartContext(ctx, session)
  if (source !== 'compact') return context
  const opening = session.orchestrator
    ? LASTING_ORCHESTRATOR_AFTER_COMPACTION
    : session.kind === 'project'
      ? ORCHESTRATOR_AFTER_COMPACTION
      : workerAfterCompaction(ctx, session)
  return opening ? `${opening}\n${context}` : context
}

/**
 * Every turn of a project-scoped session is labelled. A turn the human started
 * in a project chat may also carry the ask to draw the project's icon
 * ({@link claimIconAsk}), so a project gets one without anybody asking for it.
 */
async function handleProjectScopedUserPrompt(
  ctx: AppCtx,
  session: SessionRow,
  payload: Record<string, unknown> | undefined,
): Promise<unknown> {
  const label = projectScopedPromptLabel(session.kind)
  const project = session.kind === 'project' && session.projectId && humanTyped(payload) ? getProjectById(ctx, session.projectId) : null
  const ask = project !== null && (await claimIconAsk(ctx, project))
  return {
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: withSize(ctx, session, payload, ask ? `${label}\n${ICON_ASK}` : label),
    },
  }
}

/** A turn's label, with the chat's size once its agent may compact it (`threads/chat-size.ts`). */
function withSize(ctx: AppCtx, session: SessionRow, payload: Record<string, unknown> | undefined, label: string): string {
  if (typeof payload?.prompt === 'string' && COMPACT_TEXT.test(payload.prompt.trimStart())) return label
  const size = sizeAtTurnStart(ctx, session)
  return size ? `${label}\n${size}` : label
}

/** Rides behind the human's message, so it must not take the turn over. */
const ICON_ASK =
  '[runcastle] This project has no icon yet. Answer the human’s message first, as you would without this note. ' +
  'Then, in the same turn, draw the icon as the runcastle:project skill’s `references/icon.md` says. ' +
  'It is a small job of your own: do not ask about it or make a feature of it, and give it one short line at most.'

/**
 * `SessionEnd` only notes the end on the timeline, for every runtime: the
 * agent host owns whether a session is over (the-orchestrator-is-never-locked-out
 * decision 1), and marks it ended when it stops or loses the process. This hook
 * names the session only by the env var every process of it shares, so it is
 * the signal that arrives late and from the wrong process (a leftover agent
 * killed at boot, an old process exiting after a new one started).
 */
function handleProjectScopedSessionEnd(
  ctx: AppCtx,
  session: SessionRow,
  payload: Record<string, unknown> | undefined,
): unknown {
  if (startedByTyping(ctx, session)) return {}
  emitConversationEnded(ctx, session, payload)
  return {}
}

/**
 * The human noun for a project-scoped session, used in its lifecycle events and
 * injected labels. It matches what `launchProjectSession`
 * already emit at launch; an unrecognised featureless kind gets the neutral word
 * rather than being announced as somebody else's session.
 */
function projectScopedNoun(kind: SessionKind): string {
  switch (kind) {
    case 'project':
      return 'orchestrator'
    default:
      return 'session'
  }
}

/** The per-turn `UserPromptSubmit` label for a project-scoped session, per kind. */
function projectScopedPromptLabel(kind: SessionKind): string {
  return `[runcastle] ${projectScopedNoun(kind)}`
}

/**
 * The `SessionStart` digest for a project-scoped session, per kind.
 *
 * A `project` session gets the facts its opening turns on (decision 3): which
 * keys are open, whether the repo is empty, whether the project has ever had a
 * feature. Facts, not an agenda — handing it a bare "still unestablished" list
 * once made it open by measuring setup commands on a project already in use.
 * What it does with them is its skill's §0 rule: only a new project with code
 * and open keys is prepared first; one in use gets a one-line offer.
 */
async function projectScopedStartContext(ctx: AppCtx, session: SessionRow): Promise<string> {
  const noun = projectScopedNoun(session.kind)
  const project = session.projectId ? getProjectById(ctx, session.projectId) : null
  if (!project) return `[runcastle] ${noun} — project not found`

  const scope = `[runcastle] ${noun} for ${project.name} (${project.repoPath})`
  const lines = [session.kind === 'project' ? `${scope}.\n${await orchestratorPrepNote(ctx, project)}` : scope]
  return [...lines, ...toolLoadLine(ctx, session)].join('\n')
}

/**
 * The orchestrator's preparation facts, one per line, closed by the opening
 * they add up to under the `runcastle:project` skill's §0 rule. A repo that
 * cannot be read is reported as having code: the orchestrator finds out the
 * rest by looking, which is what preparing starts with anyway.
 */
async function orchestratorPrepNote(ctx: AppCtx, project: Project): Promise<string> {
  const open = keysToPrepare(ctx, project)
  const empty = await isEmptyRepo(project.repoPath).catch(() => false)
  const hadFeature = hasEverHadFeature(ctx, project.id)
  const conductor = await readConductorConfig(project.repoPath).catch(() => null)

  const opening =
    empty || open.length === 0
      ? 'open as usual'
      : hadFeature
        ? 'open as usual, with one line offering to set up the open keys'
        : 'prepare first — read references/preparation.md, talk to them about their app in plain words, then ask what they want to build'
  return [
    `Open prepared keys: ${open.length > 0 ? open.join(', ') : 'none'}.`,
    `Repo: ${empty ? 'empty' : 'has code'}.`,
    `Features: ${hadFeature ? 'this project has had features' : 'none ever'}.`,
    `Opening (your skill's §0): ${opening}.`,
    ...conductorNoteLines(conductor, open),
  ].join('\n')
}

/**
 * What the repo's `conductor.json` adds to the start note
 * (setup-reads-a-repo-s-conductor-json): each script, the setting it would
 * pre-fill and whether that setting is still open (decision 2). What to do with
 * them is the skill's preparation page. No file adds nothing.
 */
function conductorNoteLines(conductor: ConductorConfig | null, open: PreparedKey[]): string[] {
  if (!conductor) return []
  if (!conductor.ok) {
    return [`conductor.json: found at the repo root, but ${conductor.reason}; prepare as usual and say so in one line.`]
  }
  const { setup, run, archive } = conductor.scripts
  if (!setup && !run && !archive) return ['conductor.json: found at the repo root, naming no scripts.']
  const target = (key: PreparedKey): string => (open.includes(key) ? `pre-fills ${key}` : `${key} is already set: keep it`)
  return [
    'conductor.json (Conductor’s workspace scripts) found at the repo root; references/preparation.md says what to do with them:',
    ...(setup ? [`- setup (${target('setupCommand')}): ${JSON.stringify(setup)}`] : []),
    ...(run ? [`- run (${target('devCommand')}): ${JSON.stringify(run)}`] : []),
    ...(archive ? [`- archive (no runcastle setting; mention it, use it for nothing): ${JSON.stringify(archive)}`] : []),
  ]
}

/**
 * `UserPromptSubmit` for a feature session: every turn is handed the feature's
 * current shape as context. The turn-state bit is flipped by the caller, for
 * every scope at once. A side session's label says so every turn
 * (several-sessions-per-feature): it is not the main chat, whatever it reads.
 */
function handleUserPrompt(ctx: AppCtx, feature: Feature, session: SessionRow, payload: Record<string, unknown> | undefined): unknown {
  const role = session.kind === 'side' ? ' role=side' : ''
  return {
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: withSize(ctx, session, payload, `[runcastle] feature=${feature.slug} status=${featureStateLine(ctx, feature)}${role}`),
    },
  }
}

/**
 * A lead's turn starts (`the-feature-lead-runs-rounds` decision 12, spec
 * "Stopping"). A prompt without runcastle's tag, or the human's first message
 * riding behind a held opening, is one the human typed — into
 * the thread's composer, which sends it as it was written — so it stamps the
 * feature's last-human-message mark. A payload with no prompt text says
 * nothing about who wrote it, so it stamps nothing. Nor does the compaction
 * command: runcastle sends it, and stamping it would clear what the feature
 * waits on (lead-chats-stay-small decision 14). Nor does a prompt Claude Code
 * makes itself — a background helper's `<task-notification>`, a peer's message
 * (triage-batch decision 18): it would clear what its lead waits on and its
 * stopped mark.
 */
function handleLeadPrompt(ctx: AppCtx, session: SessionRow, feature: Feature, payload: Record<string, unknown> | undefined): void {
  if (!humanTyped(payload)) return
  markHumanMessage(ctx, feature.id, { typed: true })
  clearWait(ctx, session.id, 'human')
}

/** Whether the prompt in a `UserPromptSubmit` payload is one the human typed (see {@link handleLeadPrompt}). */
function humanTyped(payload: Record<string, unknown> | undefined): boolean {
  const prompt = typeof payload?.prompt === 'string' ? payload.prompt : undefined
  if (prompt === undefined || COMPACT_TEXT.test(prompt.trimStart()) || isMachinePrompt(prompt)) return false
  // A chat nobody started opens on the human's first message, behind runcastle's held opening: still typed.
  return !(isRuncastlePrompt(prompt) && typedAfterOpening(prompt) === null)
}

async function handleSessionEnd(
  ctx: AppCtx,
  session: SessionRow,
  feature: Feature,
  payload: Record<string, unknown> | undefined,
): Promise<unknown> {
  // Nothing was sent to it, so nothing ended.
  if (startedByTyping(ctx, session)) return {}
  // As for a project-scoped session: a note only; the host ends the row.
  emitConversationEnded(ctx, session, payload)
  // A Codex thread's merge is probed when its process stops (threads/lifecycle.ts).
  if (session.runtime !== 'codex') await noteResolvedMerge(ctx, session, feature)
  return {}
}

function emitConversationEnded(
  ctx: AppCtx,
  session: SessionRow,
  payload: Record<string, unknown> | undefined,
): void {
  const reason = typeof payload?.reason === 'string' ? payload.reason : 'unknown'
  emitForSession(ctx, session, {
    type: 'session.conversation_ended',
    message: `conversation ended (reason: ${reason})`,
    data: { sessionId: session.id, reason },
  })
}

/**
 * `PreToolUse` for the file-write and shell tools — the talk-session edit guard
 * (F2), the talk-worktree install guard ({@link evaluateInstallGuard}), for
 * a feature's chat or side session the lead's line guard
 * ({@link evaluateLeadGuard}), and for every session the remote guard
 * ({@link evaluateRemoteGuard}). A deny is returned as the verified hook shape.
 * Registered for every host session, the orchestrator included; the edit and
 * install guards pass the orchestrator, the one kind that may write anywhere.
 *
 * A host-side session's shell call also meets the checkout guard
 * ({@link evaluateCheckoutGuard}), and a host worker's — a building worker or a
 * gates review in a folder on this machine — the worker git guard
 * ({@link evaluateWorkerGuard}); a host worker's edits and installs are judged
 * by its folder and role ({@link hostWorkerOf}).
 *
 * Anything allowed answers `{}`, "no opinion": every Claude session runs in
 * `bypassPermissions`, so no `allow` answer is needed to skip a prompt, and a
 * hook `allow` would not override the human's own `ask` rules anyway.
 *
 * This is where the guard's one live input comes from: a `resolve-conflict`
 * session's worktree is asked whether its merge is still in progress, which is
 * what the exemption is scoped to. The probe never throws, so a session whose
 * worktree has gone missing is simply guarded as usual.
 */
async function handlePreToolUse(
  ctx: AppCtx,
  session: SessionRow,
  feature: Feature | undefined,
  payload: Record<string, unknown> | undefined,
): Promise<unknown> {
  const toolName = typeof payload?.tool_name === 'string' ? payload.tool_name : undefined
  const toolInput = (payload?.tool_input ?? {}) as Record<string, unknown>
  const path =
    typeof toolInput.file_path === 'string'
      ? toolInput.file_path
      : typeof toolInput.notebook_path === 'string'
        ? toolInput.notebook_path
        : undefined

  // Only a resolve-conflict session can spend the exemption, so only it pays for
  // the git probe — every other session keeps the pure, IO-free path it had.
  const mergeInProgress =
    session.purpose === 'resolve-conflict' ? await mergeInProgressAt(session.worktreePath) : false
  // A drive worker is guarded as the drive chat it replaces (drive-chats-become-workers decision 9).
  const guardKind = guardKindOf(ctx, session)
  const hostWorker = hostWorkerOf(ctx, session)
  const command = typeof toolInput.command === 'string' ? toolInput.command : undefined
  const ownFolders = [
    ...(feature && feature.slug !== PROJECT_WORKTREE_SLUG ? [scenarioDataDir(feature.id)] : []),
    ...(hostWorker ? [hostWorker.folder] : []),
  ]

  const denial =
    evaluateEditGuard({
      kind: guardKind,
      purpose: session.purpose,
      mergeInProgress,
      worktreePath: session.worktreePath,
      toolName,
      filePath: path,
      featureSlug: feature?.slug,
      ...(feature && feature.slug !== PROJECT_WORKTREE_SLUG ? { scenarioDataDir: scenarioDataDir(feature.id) } : {}),
      ...(hostWorker ? { hostWorker, dataDir: dataDir() } : {}),
    }) ??
    evaluateInstallGuard({
      kind: guardKind,
      worktreePath: session.worktreePath,
      toolName,
      command,
      talkWorktreePath:
        feature && feature.slug !== PROJECT_WORKTREE_SLUG
          ? featureWorktreeDir(feature.projectId, feature)
          : undefined,
      ...(hostWorker ? { hostWorker } : {}),
    }) ??
    (feature && (session.kind === 'chat' || session.kind === 'side') ? leadGuardDenial(ctx, session, feature, toolName, toolInput) : null) ??
    evaluateWorkerGuard({ toolName, command, ...(hostWorker ? { hostWorker } : {}) }) ??
    evaluateRemoteGuard({
      toolName,
      command,
      worktreePath: session.worktreePath,
      ...(typeof payload?.cwd === 'string' ? { cwd: payload.cwd } : {}),
      ...(ownFolders.length > 0 ? { ownFolders } : {}),
      dataDir: dataDir(),
    }) ??
    (await checkoutGuardDenial(session, guardKind, toolName, toolInput))
  if (denial) return editDenyResponse(denial)
  // A subagent's call would tell the subagent, whose chat this is not.
  const size = typeof payload?.agent_id === 'string' ? undefined : sizeMidTurn(ctx, session)
  return size ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: size } } : {}
}

/**
 * The host worker a session is (workers-build-in-the-feature-s-folder decisions 9
 * and 10): a building worker (with-you, on-its-own, unassigned) or a gates review,
 * whose row records the folder it works in on this machine. Undefined for every
 * other session — a lead, a drive worker or drive review, a sandboxed worker from
 * before (no folder). Read straight off the `workers` table, as the drive's
 * lookup does, so the route stays free of the worker service.
 */
function hostWorkerOf(ctx: AppCtx, session: Pick<SessionRow, 'id' | 'kind'>): HostWorker | undefined {
  if (session.kind !== 'worker') return undefined
  const w = ctx.db.select().from(workers).where(eq(workers.id, session.id)).get()
  if (!w?.folder) return undefined
  if (isBuildWorkerKind(w.kind)) {
    return { role: 'build', placement: workerPlacement(w) ?? 'feature-folder', folder: w.folder }
  }
  if (w.kind === 'review' && w.reviewMode === 'gates') {
    return { role: 'review', placement: 'feature-folder', folder: w.folder }
  }
  return undefined
}

/**
 * The checkout guard for a host-side session's shell call. The staged paths are
 * git IO, probed only when the command contains a `git commit`.
 */
async function checkoutGuardDenial(
  session: SessionRow,
  guardKind: SessionKind,
  toolName: string | undefined,
  toolInput: Record<string, unknown>,
): Promise<EditDenial | null> {
  if (!guardsCheckout(guardKind)) return null
  const command = typeof toolInput.command === 'string' ? toolInput.command : undefined
  const stagedPaths = command && mentionsCommit(command) ? await stagedPathsAt(session.worktreePath) : undefined
  return evaluateCheckoutGuard({
    kind: guardKind,
    purpose: session.purpose,
    toolName,
    command,
    worktreePath: session.worktreePath,
    stagedPaths,
  })
}

/** The lead's line guard for a feature chat's shell call, fed from the project and feature rows. */
function leadGuardDenial(
  ctx: AppCtx,
  session: SessionRow,
  feature: Feature,
  toolName: string | undefined,
  toolInput: Record<string, unknown>,
): EditDenial | null {
  const project = getProjectById(ctx, feature.projectId)
  if (!project) return null
  return evaluateLeadGuard({
    toolName,
    command: typeof toolInput.command === 'string' ? toolInput.command : undefined,
    worktreePath: session.worktreePath,
    mainCheckout: project.repoPath,
    worktreesDir: projectWorktreesDir(feature.projectId),
    featureBranch: feature.branch,
    baseBranch: feature.baseBranch,
  })
}

/** The SessionStart context digest: brief + status + pointer to MCP. */
function sessionStartContext(ctx: AppCtx, feature: Feature, session: SessionRow | null): string {
  return [
    `[runcastle] ${feature.title} — ${feature.oneLiner}`,
    `status: ${featureStateLine(ctx, feature)}; branch: ${feature.branch}`,
    `docs: docs/features/${feature.slug}/ (brief.md: the human's words, decisions, build notes; older features also have decisions.md, spec.md)`,
    'A repeat `get_feature_context` resends the state but leaves out docs already sent and unchanged; `read_feature_doc` returns any doc in full.',
    ...toolLoadLine(ctx, session),
  ].join('\n')
}

/**
 * The one line that loads every runcastle tool a Claude Code session is offered
 * in a single ToolSearch, so it never loads them one at a time. Codex has no
 * ToolSearch, so it gets none.
 */
function toolLoadLine(ctx: AppCtx, session: SessionRow | null): string[] {
  if (!session || (session.runtime ?? DEFAULT_RUNTIME) !== 'claude-code') return []
  const tools = toolsForAudience(sessionAudience(ctx, session)).map((name) => `mcp__runcastle__${name}`)
  return [`Load your runcastle tools once: ToolSearch "select:${tools.join(',')}"`]
}

export default hooks
