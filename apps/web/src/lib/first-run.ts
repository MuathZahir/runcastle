/**
 * First-run wizard sequencing (finding F13) and provider readiness (decision 6).
 *
 * Three decisions the wizard card should not make inline: where setup begins,
 * how a step the host already satisfies is shown, and when the operator has
 * enough of a coding agent to leave. Starting silently on step 2 reads as a step
 * that was never checked — so an auto-satisfied step keeps its row, wears a
 * checkmark, and carries what was detected.
 */

import { AGENT_RUNTIMES, type AgentRuntime } from '@runcastle/core'
import { RUNTIME_LABEL } from './settings'

/** The setup steps, in order. The intro screen sits before all of them. */
export type SetupStep = 'identity' | 'runtimes' | 'project'

/** Every screen the wizard can show — the intro is not a setup step. */
export type WizardScreen = 'intro' | SetupStep

/** The shape of a doctor probe result, structurally (keeps this module IO-free). */
export interface ProbeLike {
  /** Which probe this is — `git-identity` and `api-key-billing` are the ids read here. */
  id?: string
  status: string
  detail: string
  fix?: string
  /** Set on the per-runtime probes: whose readiness this reports. */
  runtime?: AgentRuntime | null
  /** Set on the per-runtime probes: `binary` or `auth`. */
  check?: string | null
}

/**
 * `passed` is the honest state for a step the host satisfied before the user
 * arrived; `done` is one they walked through themselves.
 */
export type StepState = 'passed' | 'done' | 'current' | 'todo'

export interface WizardStepRow {
  key: SetupStep
  label: string
  state: StepState
  /** What was already in place — set on `passed` rows only. */
  detected?: string
}

const SETUP_ORDER: { key: SetupStep; label: string }[] = [
  { key: 'identity', label: 'Git identity' },
  { key: 'runtimes', label: 'Coding agents' },
  { key: 'project', label: 'First project' },
]

/** Setup opens on the first step the host has not already satisfied for us. */
export function firstSetupStep(identity: ProbeLike | undefined): SetupStep {
  return identity?.status === 'ok' ? 'runtimes' : 'identity'
}

/** The step after `current`, or `undefined` on the last one. */
export function nextSetupStep(current: SetupStep): SetupStep | undefined {
  return SETUP_ORDER[SETUP_ORDER.findIndex((s) => s.key === current) + 1]?.key
}

/**
 * The step Back returns to, or `undefined` when there is no earlier step and
 * Back therefore goes to the intro (decision 4).
 *
 * "Earlier step" means earlier *shown* step: an identity the host already
 * configured was never presented, so walking back onto it would show a form
 * asking for something already in `git config` — which is the same silent
 * mismatch {@link firstSetupStep} exists to avoid, only in reverse. The rail
 * still carries that step as a passed row, so nothing has been hidden.
 */
export function prevSetupStep(
  current: SetupStep,
  identity: ProbeLike | undefined,
): SetupStep | undefined {
  if (current === firstSetupStep(identity)) return undefined
  return SETUP_ORDER[SETUP_ORDER.findIndex((s) => s.key === current) - 1]?.key
}

/**
 * Each runtime's interactive sign-in: the embedded-terminal flow to spawn and
 * the command it runs, named so the button says exactly what will happen.
 */
export const RUNTIME_LOGIN: Record<
  AgentRuntime,
  { kind: 'claude-login' | 'codex-login'; command: string }
> = {
  'claude-code': { kind: 'claude-login', command: 'claude auth login' },
  codex: { kind: 'codex-login', command: 'codex login' },
}

/** One provider card: what was detected about a runtime, and what it unlocks. */
export interface RuntimeReadiness {
  runtime: AgentRuntime
  label: string
  /** Its CLI is resolvable. */
  installed: boolean
  /** Its CLI reports an interactive login. */
  authed: boolean
  /** Enough to open talk sessions on this runtime. */
  talkReady: boolean
  /** What the CLI probe actually found. */
  detail: string
  /** How to install it, when it is not here. */
  installFix?: string
  /** Set when this runtime's sessions will bill an API key, not the subscription: what the doctor found. */
  apiKeyNote?: string
}

/**
 * What the doctor's billing row says when Claude Code sessions will bill an
 * Anthropic API key exported in the shell instead of the subscription
 * (sessions-never-pick-up-a-project-s-api-key, decision 6); `null` otherwise.
 */
export function apiKeyBillingNote(probes: readonly ProbeLike[]): string | null {
  const row = probes.find((p) => p.id === 'api-key-billing')
  return row?.status === 'api-key' ? row.detail : null
}

/**
 * The provider cards, one per runtime, folded out of the doctor report. Both
 * runtimes are always shown as peers: which ones the operator has is the
 * question the step exists to answer, so a missing one is a card saying how to
 * get it, not an absence.
 *
 * `talkReady` is an installed CLI with an interactive login: workers run on the
 * host under the same sign-in as the chats.
 */
export function runtimeReadiness(probes: readonly ProbeLike[]): RuntimeReadiness[] {
  return AGENT_RUNTIMES.map((runtime) => {
    const of = (check: string) => probes.find((p) => p.runtime === runtime && p.check === check)
    const binary = of('binary')
    const installed = binary?.status === 'ok'
    const authed = of('auth')?.status === 'ok'
    // Only Claude Code bills an Anthropic key.
    const apiKeyNote = runtime === 'claude-code' ? apiKeyBillingNote(probes) : null
    return {
      runtime,
      label: RUNTIME_LABEL[runtime],
      installed,
      authed,
      talkReady: installed && authed,
      detail: binary?.detail ?? 'not checked',
      ...(installed || !binary?.fix ? {} : { installFix: binary.fix }),
      ...(apiKeyNote ? { apiKeyNote } : {}),
    }
  })
}

/**
 * The runtimes onboarding may seed defaults from — the ones actually ready to
 * open a session. At least one of these is the wizard's whole gate: runcastle
 * needs a coding agent, not a particular vendor's (decision 6).
 */
export function readyRuntimes(cards: readonly RuntimeReadiness[]): AgentRuntime[] {
  return cards.filter((c) => c.talkReady).map((c) => c.runtime)
}

/**
 * Whether the host is set up far enough that the wizard has nothing left to ask
 * (decision 3): git can attribute a commit, and at least one coding agent is
 * ready to open a session.
 *
 * First run used to be "the projects table is empty", which replayed the whole
 * wizard the moment someone closed their last project. This is computed from the
 * doctor on every load instead, so it cannot go stale in either direction — an
 * agent signed out later brings its step back rather than being remembered as
 * done.
 */
export function setupComplete(results: readonly ProbeLike[]): boolean {
  const identity = results.find((r) => r.id === 'git-identity')
  if (identity?.status !== 'ok') return false
  return readyRuntimes(runtimeReadiness(results)).length > 0
}

/**
 * What the git-identity probe found, phrased for a human. An unset probe's detail
 * is a complaint ("commits would fail"), not a value — so it detected nothing.
 */
function detectedIdentity(identity: ProbeLike | undefined): string | undefined {
  return identity?.status === 'ok' ? `detected from git config: ${identity.detail}` : undefined
}

/**
 * The stepper rows for the screen being shown. Git identity is the only step the
 * host can satisfy on its own, so it is the only one that can come out `passed`
 * — a runtime the host already has still gets its step, because choosing which
 * providers to use is the operator's call, not a detection result.
 */
export function wizardSteps(current: SetupStep, identity: ProbeLike | undefined): WizardStepRow[] {
  const idx = SETUP_ORDER.findIndex((s) => s.key === current)
  const detected = detectedIdentity(identity)
  return SETUP_ORDER.map((s, i) => {
    if (s.key === 'identity' && i < idx && detected)
      return { ...s, state: 'passed' as StepState, detected }
    return { ...s, state: i < idx ? 'done' : i === idx ? 'current' : 'todo' }
  })
}

/** The doctor rows for the two tools a review needs to drive the app and record its video. */
const REVIEW_TOOL_IDS = ['agent-browser', 'ffmpeg'] as const

/** One review tool this host lacks, as the first-project screen lists it. */
export interface ReviewToolGap {
  id: (typeof REVIEW_TOOL_IDS)[number]
  label: string
  /** "Not installed", "Out of date", or "Failed its check" for a browser that is there but broken. */
  status: string
  detail: string
  /** It is there and works, only too old. */
  outdated?: true
  /** The install or update command for the server's platform. */
  fix?: string
}

/**
 * The review tools (agent-browser, ffmpeg) this host is missing — empty when
 * both are there. A warning only: these never enter {@link setupComplete},
 * because a host without them still runs everything but a review's drive.
 */
export function reviewToolGaps(probes: readonly ProbeLike[]): ReviewToolGap[] {
  return REVIEW_TOOL_IDS.flatMap((id) => {
    const row = probes.find((p) => p.id === id)
    if (!row || row.status === 'ok') return []
    return [
      {
        id,
        label: id,
        status: row.status === 'unhealthy' ? 'Failed its check' : row.status === 'stale' ? 'Out of date' : 'Not installed',
        detail: row.detail,
        ...(row.status === 'stale' ? { outdated: true as const } : {}),
        ...(row.fix ? { fix: row.fix } : {}),
      },
    ]
  })
}
