import type { AgentRuntime } from './config'
import { liveEvents, outsideCompactions, type ThreadEvent } from './thread'

/**
 * Runcastle says when nothing is running (ADR-0023 decision 12): one alert to
 * the human when a project has started features, nothing runs in it, and
 * nothing in it waits on them. This is the rule, IO-free: the server's quiet
 * watcher gathers a {@link QuietSnapshot} and asks {@link quietAlertLine}.
 */

/** How long a project must be quiet before the alert (decision 5). */
export const QUIET_ALERT_MS = 10 * 60_000

/** How the alert's line starts: how the watcher knows its own wait again after a restart. */
export const QUIET_ALERT_OPENING = 'Nothing is running:'

/** Why a stopped feature stopped, as far as runcastle knows (decision 8). */
export type QuietReason =
  /** A chat of the feature is held for the usage limit until `until` (ms). */
  | { kind: 'limit'; until: number }
  /**
   * Work stopped on an account error: a worker waits on its runtime's hold, or
   * the lead's last turn failed on one. `login` when it was the sign-in that
   * failed; `error` is the error's first line, said for any other account error.
   */
  | { kind: 'account'; login: boolean; runtime: AgentRuntime; error: string }
  /** A worker given an assignment has no turn running and has not handed back. */
  | { kind: 'worker'; stalled?: boolean }
  /** Its last turn declared it ready, and nobody merged it. */
  | { kind: 'merge' }
  /** Nothing more is known: it stopped after its last turn. */
  | { kind: 'unknown' }

/** One started feature of the project (decision 2: drafts, merged and archived ones are never here). */
export interface QuietFeature {
  title: string
  /** Something of it actually runs: a lead or worker turn, a run, a queued worker. */
  running: boolean
  /** Its next move is the human's (decision 4): it neither raises the alert nor holds it back. */
  yourMove: boolean
  reason: QuietReason
}

/** One project, as the quiet rule reads it. */
export interface QuietSnapshot {
  features: QuietFeature[]
  /** Anything else runs in the project: an orchestrator chat's turn, a drive. */
  otherRunning: boolean
  /** Anything of the project is in Needs you (decision 3), epics included. */
  needsYou: boolean
}

/** Nothing runs in the project: the watcher's quiet clock runs while this holds. */
export function projectQuiet(s: QuietSnapshot): boolean {
  return !s.otherRunning && !s.features.some((f) => f.running)
}

/** The features that raise the alert: started, quiet, and not the human's move. */
export function stoppedFeatures(s: QuietSnapshot): QuietFeature[] {
  return projectQuiet(s) ? s.features.filter((f) => !f.yourMove) : []
}

/** Whether the alert's rule holds right now (decision 1), regardless of how long it has. */
export function quietAlertDue(s: QuietSnapshot): boolean {
  return !s.needsYou && stoppedFeatures(s).length > 0
}

/** "14:05", the time a hold lifts, in the local time of whoever reads it. */
export function clockTime(at: number): string {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/** Local midnight of the day `at` falls on. */
function dayOf(at: number): number {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/**
 * When a hold lifts, in words: "14:05" today, "tomorrow 14:05", "Tue 14:05"
 * within the week, else "3 Dec 14:05". In the local time of whoever reads it.
 */
export function resumeTime(at: number, now: number = Date.now()): string {
  const clock = clockTime(at)
  const days = Math.round((dayOf(at) - dayOf(now)) / 86_400_000)
  if (days <= 0) return clock
  if (days === 1) return `tomorrow ${clock}`
  const d = new Date(at)
  if (days < 7) return `${WEEKDAYS[d.getDay()]} ${clock}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${clock}`
}

/** What a chat, worker or feature the usage limit holds says it is doing, short. */
export const USAGE_LIMIT_WORDS = 'Waiting for the usage limit'

/**
 * The one status line for a chat, worker or feature the usage limit holds
 * until `until` (ms): short, "Waiting for the usage limit"; long, with when it
 * resumes, "Waiting for the usage limit · resumes 14:05" ("· resumes tomorrow
 * 14:05" on another day). A wake already past says only the short form: the
 * retry is due, and no time is left to give.
 */
export function usageLimitWords(until: number | null | undefined, form: 'short' | 'long' = 'long', now: number = Date.now()): string {
  const resumes = form === 'long' ? usageLimitResumes(until, now) : undefined
  return resumes ? `${USAGE_LIMIT_WORDS} · ${resumes}` : USAGE_LIMIT_WORDS
}

/** The long form's tail, "resumes 14:05", for a line that puts its own status words first; undefined once the wake has passed. */
export function usageLimitResumes(until: number | null | undefined, now: number = Date.now()): string | undefined {
  return until === null || until === undefined || until <= now ? undefined : `resumes ${resumeTime(until, now)}`
}

/** The command that signs a runtime's CLI in again, as the alert names it. */
export const LOGIN_COMMAND: Record<AgentRuntime, string> = {
  'claude-code': 'claude auth login',
  codex: 'codex login',
}

/** An account error's first line, cut to fit in the alert's one line. */
function shortError(error: string): string {
  const line = (error.trim().split(/\r?\n/)[0] ?? '').replace(/[.\s]+$/, '')
  return line.length > 80 ? `${line.slice(0, 79)}…` : line || 'the account refused it'
}

/**
 * The error the thread's newest turn ended on, or undefined when it ended
 * otherwise (or none has ended). A compaction's turn is not the agent's.
 */
export function lastTurnError(events: readonly ThreadEvent[]): string | undefined {
  let error: string | undefined
  for (const e of outsideCompactions(liveEvents(events))) {
    if (e.type === 'turn_ended') error = e.reason === 'error' ? (e.error ?? '') : undefined
  }
  return error
}

/** A reason in the alert's words (decision 8). */
export function quietReasonWords(reason: QuietReason, time: (at: number) => string = (at) => resumeTime(at)): string {
  switch (reason.kind) {
    case 'limit':
      return `waiting for the usage limit, resumes ${time(reason.until)}`
    case 'account':
      return reason.login
        ? `the login failed; sign in again with "${LOGIN_COMMAND[reason.runtime]}", then write in its chat`
        : `stopped on an account error: ${shortError(reason.error)}`
    case 'worker':
      return reason.stalled ? 'a worker stalled' : 'a worker stopped mid-assignment'
    case 'merge':
      return 'ready and waiting on a merge'
    case 'unknown':
      return 'stopped after its last turn'
  }
}

/**
 * The alert's one line when its rule holds, else null: "Nothing is running: 2
 * features stopped. Search: waiting for the usage limit, resumes 14:05. Header: a
 * worker stopped mid-assignment."
 */
export function quietAlertLine(s: QuietSnapshot, time: (at: number) => string = (at) => resumeTime(at)): string | null {
  if (!quietAlertDue(s)) return null
  const stopped = stoppedFeatures(s)
  const count = stopped.length === 1 ? '1 feature stopped' : `${stopped.length} features stopped`
  const each = stopped.map((f) => `${f.title.trim()}: ${quietReasonWords(f.reason, time)}.`)
  return [`${QUIET_ALERT_OPENING} ${count}.`, ...each].join(' ')
}

/**
 * Whether the thread's last turn answered the human's own message (decision 4):
 * the newest prompt sent to the agent was theirs. A held line started
 * nothing, a hidden command or a compaction answers nobody, and a turn the
 * agent started by itself (a background command finishing) carries on the
 * conversation it came from.
 */
export function lastTurnAnsweredHuman(events: readonly ThreadEvent[]): boolean {
  let human = false
  for (const e of outsideCompactions(liveEvents(events))) {
    if (e.type !== 'prompt' || e.held || e.hidden) continue
    human = e.source === 'human'
  }
  return human
}
