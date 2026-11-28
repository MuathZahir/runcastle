import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { commandTextMaskMarkerPath } from '@runcastle/core/paths'
import { eq, inArray, isNotNull } from 'drizzle-orm'
import type { AppCtx } from '../db/types'
import { events, projects, workers } from '../db/schema'
import { commandSecrets, maskSecrets } from '../util/mask-secrets'
import { COMMAND_SETTING_LABELS, commandSettingChange } from './settings'

/**
 * The one-off upgrade step that masks the command text events written before
 * the-event-log-holds-no-command-text still carry (decisions 3, 4). Drives,
 * dev panes, design servers and worker setups once quoted the project's
 * commands, keys and all, and saving a command setting wrote its value. Each
 * such event keeps its row and everything else it said: the command text
 * becomes `***`, key-looking parts of the output it kept are masked, and an old
 * settings change takes today's wording. A failed worker's own failure line is
 * masked the same way. Changes rows in place and cannot be undone; never
 * deletes one.
 */

/** The event types that ever carried a command's text. */
const COMMAND_EVENT_TYPES = [
  'settings.updated',
  'testdrive.setup_started',
  'testdrive.setup_ok',
  'testdrive.setup_failed',
  'testdrive.teardown_started',
  'testdrive.teardown_ok',
  'testdrive.teardown_failed',
  'testdrive.dev_started',
  'testdrive.dev_failed',
  'testdrive.db_drift',
  'design.server_started',
  'worker.failed',
  // The retired burn engine's setup lines, and preparation's install line.
  'burn.setup',
  'prep.setup',
  // The retired preparation engine's record of each setting it established, value and evidence.
  'prep.established',
  // The retired burn engine's "could not run verification: <command>" line.
  'ticket.gate_unrunnable',
]

/** The project columns that hold a command. */
const COMMAND_COLUMNS = [
  'setupCommand',
  'verifyCommands',
  'devCommand',
  'driveSetupCommand',
  'driveStopCommand',
  'scenarioRunner',
  'dbResetCommand',
] as const

/** The old message a dev pane wrote: `dev server spawned: <command>`. */
const OLD_DEV_STARTED = /^dev server spawned: (.+)$/s
/** The burn engine's and preparation's old install lines: `… deps install: <command>`. */
const OLD_INSTALL = /(?:deps install|deps before agent start|before the agent starts \(best-effort\)): (.+)$/s
/** The old worker setup failure: ``the setup command `<command>` failed …``. */
const OLD_SETUP_FAILURE = /the setup command `([^`]+)`/g

/**
 * Whether a worker failure line is an old setup failure, the only kind that
 * quoted a command. Every other failure is left as it is: the masking's
 * long-token rule would blank a branch name, and some name where a worker's
 * commits are.
 */
function isOldSetupFailure(failure: unknown): failure is string {
  return typeof failure === 'string' && /the setup command `[^`]+`/.test(failure)
}

export interface CommandTextMaskResult {
  ran: boolean
  /** Events changed in place. */
  events: number
  /** Failed workers whose failure line was changed. */
  workers: number
}

type EventRow = typeof events.$inferSelect

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

/** Whether the event is about a setting that holds a command. */
function aboutCommand(row: EventRow): boolean {
  const key = record(row.data)?.key
  return typeof key === 'string' && key in COMMAND_SETTING_LABELS
}

function isCommandSetting(row: EventRow): boolean {
  return row.type === 'settings.updated' && aboutCommand(row)
}

/** Every command text the stored rows and today's settings hold. */
function knownCommands(ctx: AppCtx, rows: readonly EventRow[], failures: readonly string[]): string[] {
  const commands = new Set<string>()
  const add = (value: unknown): void => {
    if (typeof value === 'string' && value.trim() !== '') commands.add(value)
  }
  // Only the command columns: a whole row parses its JSON columns, and an old
  // row's may not parse.
  const columns = Object.fromEntries(COMMAND_COLUMNS.map((c) => [c, projects[c]])) as { [C in (typeof COMMAND_COLUMNS)[number]]: (typeof projects)[C] }
  for (const project of ctx.db.select(columns).from(projects).all()) {
    for (const column of COMMAND_COLUMNS) add(project[column])
  }
  add(ctx.config.setupCommand)
  add(ctx.config.verifyCommands)
  for (const row of rows) {
    const data = record(row.data)
    add(data?.command)
    add(data?.resetCommand)
    if (aboutCommand(row)) add(data?.value)
    const dev = row.type === 'testdrive.dev_started' ? OLD_DEV_STARTED.exec(row.message) : null
    if (dev && !dev[1]?.startsWith('running the ')) add(dev[1])
    if (row.type === 'burn.setup' || row.type === 'prep.setup') add(OLD_INSTALL.exec(row.message)?.[1])
    if (typeof data?.failure === 'string') failures = [...failures, data.failure]
  }
  for (const failure of failures) for (const m of failure.matchAll(OLD_SETUP_FAILURE)) add(m[1])
  return [...commands]
}

/** The secrets to mask, longest first so a whole command goes before its parts. */
function secretsOf(commands: readonly string[]): string[] {
  return [...new Set(commands.flatMap((c) => commandSecrets(c)))].sort((a, b) => b.length - a.length)
}

/**
 * The data fields that held a command or its output. Only these are masked:
 * the rest (ids, urls, branches) never held one, and the masking's long-token
 * rule would wreck an id.
 */
const COMMAND_FIELDS = ['command', 'resetCommand', 'output', 'failure', 'error']

/** A command setting's value, and the evidence preparation gave for it, held one too. */
const COMMAND_SETTING_FIELDS = ['value', 'evidence']

function maskData(row: EventRow, secrets: readonly string[]): unknown {
  const obj = record(row.data)
  if (!obj) return row.data
  const fields = aboutCommand(row) ? [...COMMAND_FIELDS, ...COMMAND_SETTING_FIELDS] : COMMAND_FIELDS
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [k, fields.includes(k) && typeof v === 'string' ? maskSecrets(v, secrets) : v]),
  )
}

/** The row as it must read now, or undefined when it already does. */
function maskedEvent(row: EventRow, secrets: readonly string[]): { message: string; data: unknown } | undefined {
  let message: string
  let data: unknown
  if (isCommandSetting(row)) {
    const old = record(row.data) ?? {}
    const cleared = old.value === null || /\bcleared$/.test(row.message)
    message = commandSettingChange(old.key as string, cleared ? 'cleared' : 'changed') ?? row.message
    data = { key: old.key, ...(old.scope !== undefined ? { scope: old.scope } : {}) }
  } else if (row.type === 'settings.updated') {
    return undefined
  } else if (row.type === 'worker.failed' && !isOldSetupFailure(record(row.data)?.failure)) {
    return undefined
  } else {
    message = maskSecrets(row.message, secrets)
    data = maskData(row, secrets)
  }
  if (message === row.message && JSON.stringify(data) === JSON.stringify(row.data)) return undefined
  return { message, data }
}

/**
 * Mask the stored command text, once per install: the marker is written after
 * the rows change, in the same run, so a crash midway runs it again (each row
 * already masked stays as it is). Synchronous: it runs at boot before anything
 * reads the event log.
 */
export function maskStoredCommandTextOnce(ctx: AppCtx): CommandTextMaskResult {
  const marker = commandTextMaskMarkerPath()
  if (existsSync(marker)) return { ran: false, events: 0, workers: 0 }
  const result = maskStoredCommandText(ctx)
  mkdirSync(dirname(marker), { recursive: true })
  writeFileSync(marker, `${JSON.stringify({ at: new Date().toISOString(), events: result.events, workers: result.workers })}\n`)
  return result
}

/** The masking itself, with no marker: what the upgrade step runs. */
export function maskStoredCommandText(ctx: AppCtx): CommandTextMaskResult {
  const rows = ctx.db.select().from(events).where(inArray(events.type, COMMAND_EVENT_TYPES)).all()
  const failed = ctx.db
    .select({ id: workers.id, failure: workers.failure })
    .from(workers)
    .where(isNotNull(workers.failure))
    .all()
    .filter((w) => isOldSetupFailure(w.failure))
  const secrets = secretsOf(knownCommands(ctx, rows, failed.map((w) => w.failure as string)))

  let eventCount = 0
  let workerCount = 0
  ctx.db.transaction((tx) => {
    for (const row of rows) {
      const next = maskedEvent(row, secrets)
      if (!next) continue
      tx.update(events).set(next).where(eq(events.id, row.id)).run()
      eventCount += 1
    }
    for (const worker of failed) {
      const failure = maskSecrets(worker.failure as string, secrets)
      if (failure === worker.failure) continue
      tx.update(workers).set({ failure }).where(eq(workers.id, worker.id)).run()
      workerCount += 1
    }
  })
  return { ran: true, events: eventCount, workers: workerCount }
}
