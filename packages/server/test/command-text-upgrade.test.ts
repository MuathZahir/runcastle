import { existsSync, readFileSync } from 'node:fs'
import { commandTextMaskMarkerPath } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { events, projects, workers } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { maskStoredCommandText, maskStoredCommandTextOnce } from '../src/services/command-text-upgrade'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'

/**
 * The one-off masking of command text in stored events
 * (the-event-log-holds-no-command-text decisions 3, 4): each old shape that
 * quoted a project's command loses the text and any key, keeps the rest, and
 * nothing else changes. It runs once per install.
 */

const KEY = 'sk_live_9f8e7d6c5b4a3f2e1d0c'
const SETUP = `API_KEY=${KEY} ./prepare.sh`
const DEV = `STRIPE=${KEY} bun dev`
const RESET = `psql postgres://me:hunter2pass@db/app -f reset.sql`
const RUNNER = `TOKEN=${KEY} bun {file}`

let ctx: AppCtx
let projectId: string
let featureId: string
let repoPath: string
let restoreDataDir: () => void

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  repoPath = tmpRepo()
  projectId = seedProject(ctx, repoPath).id
  featureId = seedFeature(ctx, projectId).id
})

afterEach(() => {
  restoreDataDir()
  rmTemp(repoPath)
})

let ts = 1
function seed(type: string, message: string, data: unknown, scope: { featureId?: string | null; projectId?: string } = {}): number {
  const row = ctx.db
    .insert(events)
    .values({
      projectId: scope.projectId ?? projectId,
      featureId: scope.featureId === undefined ? featureId : scope.featureId,
      ts: ts++,
      type,
      message,
      data,
    })
    .returning({ id: events.id })
    .get()
  return row.id
}

const read = (id: number) => ctx.db.select().from(events).where(eq(events.id, id)).get()
const everything = () => JSON.stringify(ctx.db.select().from(events).all()) + JSON.stringify(ctx.db.select().from(workers).all())

function seedWorker(failure: string): string {
  const id = `sess_w${ts++}`
  ctx.db
    .insert(workers)
    .values({
      id,
      featureId,
      projectId,
      label: 'Header',
      purpose: 'p',
      kind: 'on-its-own',
      model: 'claude-sonnet-5-5',
      runtime: 'claude-code',
      startedBy: 'lead',
      status: 'failed',
      failure,
      featureBranch: 'feature/x',
      createdAt: 1,
      updatedAt: 1,
    } as typeof workers.$inferInsert)
    .run()
  return id
}

describe('masking the command text stored events carry', () => {
  it('masks every old shape that quoted a command, and keeps what else it said', () => {
    const setupStarted = seed('testdrive.setup_started', `preparing environment: \`${SETUP}\``, { command: SETUP })
    const setupOk = seed('testdrive.setup_ok', `\`${SETUP}\` finished in 3s`, { command: SETUP, durationMs: 3000 })
    const setupFailed = seed('testdrive.setup_failed', `\`${SETUP}\` exited 1 after 2s\nAuthorization: Bearer ${KEY}`, {
      command: SETUP,
      exitCode: 1,
      timedOut: false,
      output: `using API_KEY=${KEY}\nfailed`,
    })
    const devStarted = seed('testdrive.dev_started', `dev server spawned: ${DEV}`, { paneId: 'drive-feat_ABCDEFGHIJ1234567890' })
    const drift = seed('testdrive.db_drift', `The drive changed the database. Rebuild it with: ${RESET}`, {
      files: ['drizzle/0001_x.sql'],
      resetCommand: RESET,
    })
    const design = seed('design.server_started', 'design server at http://localhost:4600', { url: 'http://localhost:4600', port: 4600, command: DEV })
    const workerFailed = seed('worker.failed', 'worker "Header" could not set up its folder', {
      failure: `the setup command \`${SETUP}\` failed (exit 1): no such file`,
    })
    const burn = seed('burn.setup', 'preparing cache slot 2 + deps install: ( bun install --frozen-lockfile )', { slot: 2 })
    const burnWarm = seed('burn.setup', 'ticket 5: cache slot 1 warm — synced in 0.1s, installed in 0.0s', { slot: 1, cold: false })
    const prep = seed('prep.setup', 'attempting a dependency install before the agent starts (best-effort): ( npm ci || npm install )', null)
    const established = seed('prep.established', `devCommand: ${DEV}`, { key: 'devCommand', value: DEV, evidence: `ran \`${DEV}\`: it serves` })
    const knownFailures = seed('prep.established', 'knownFailures: 3 tests red in api', { key: 'knownFailures', value: '3 tests red in api', evidence: 'ran the suite' })
    const workerId = seedWorker(`the setup command \`${SETUP}\` failed (exit 1): no such file`)

    const result = maskStoredCommandText(ctx)
    expect(result).toEqual({ ran: true, events: 10, workers: 1 })

    const after = everything()
    for (const secret of [SETUP, DEV, RESET, KEY, 'hunter2pass']) expect(after).not.toContain(secret)

    expect(read(setupStarted)).toMatchObject({ message: 'preparing environment: `***`', data: { command: '***' } })
    expect(read(setupOk)).toMatchObject({ message: '`***` finished in 3s', data: { command: '***', durationMs: 3000 } })
    expect(read(setupFailed)?.message).toBe('`***` exited 1 after 2s\nAuthorization: Bearer ***')
    expect(read(setupFailed)?.data).toEqual({ command: '***', exitCode: 1, timedOut: false, output: 'using API_KEY=***\nfailed' })
    // An id beside the command is no key: only the fields that held one are masked.
    expect(read(devStarted)).toMatchObject({ message: 'dev server spawned: ***', data: { paneId: 'drive-feat_ABCDEFGHIJ1234567890' } })
    expect(read(drift)).toMatchObject({
      message: 'The drive changed the database. Rebuild it with: ***',
      data: { files: ['drizzle/0001_x.sql'], resetCommand: '***' },
    })
    expect(read(design)?.data).toEqual({ url: 'http://localhost:4600', port: 4600, command: '***' })
    expect(read(workerFailed)?.data).toEqual({ failure: 'the setup command `***` failed (exit 1): no such file' })
    expect(read(established)).toMatchObject({ message: 'devCommand: ***', data: { key: 'devCommand', value: '***', evidence: 'ran `***`: it serves' } })
    expect(read(knownFailures)?.data).toEqual({ key: 'knownFailures', value: '3 tests red in api', evidence: 'ran the suite' })
    expect(read(burn)?.message).toBe('preparing cache slot 2 + deps install: ***')
    expect(read(burnWarm)?.message).toBe('ticket 5: cache slot 1 warm — synced in 0.1s, installed in 0.0s')
    expect(read(prep)?.message).toBe('attempting a dependency install before the agent starts (best-effort): ***')
    expect(ctx.db.select().from(workers).where(eq(workers.id, workerId)).get()?.failure).toBe(
      'the setup command `***` failed (exit 1): no such file',
    )
  })

  it('rewrites an old command setting change to name the setting, at either scope, and leaves other settings alone', () => {
    const set = seed('settings.updated', `scenarioRunner override set to ${RUNNER}`, { key: 'scenarioRunner', scope: 'project', value: RUNNER }, { featureId: null })
    const cleared = seed('settings.updated', 'devCommand override cleared', { key: 'devCommand', scope: 'project', value: null }, { featureId: null })
    const global = seed('settings.updated', `setupCommand set to ${SETUP}`, { key: 'setupCommand', scope: 'global', value: SETUP }, { featureId: null, projectId: 'global' })
    const other = seed('settings.updated', 'driveInstructions override set to sign in as admin', {
      key: 'driveInstructions',
      scope: 'project',
      value: 'sign in as admin',
    }, { featureId: null })

    expect(maskStoredCommandText(ctx).events).toBe(3)
    expect(read(set)).toMatchObject({ message: 'the "Scenario runner" command changed', data: { key: 'scenarioRunner', scope: 'project' } })
    expect(read(set)?.data).not.toHaveProperty('value')
    expect(read(cleared)).toMatchObject({ message: 'the "Dev server" command cleared', data: { key: 'devCommand', scope: 'project' } })
    expect(read(global)).toMatchObject({ message: 'the "Setup" command changed', data: { key: 'setupCommand', scope: 'global' } })
    expect(read(other)?.message).toBe('driveInstructions override set to sign in as admin')
  })

  it("masks a command known only from today's settings, and never touches other event types", () => {
    ctx.db.update(projects).set({ driveStopCommand: `KILL_TOKEN=${KEY} docker compose down` }).where(eq(projects.id, projectId)).run()
    const teardown = seed('testdrive.teardown_failed', `\`KILL_TOKEN=${KEY} docker compose down\` exited 2 after 1s`, { exitCode: 2 })
    const unrelated = seed('feature.created', `commit 4f2a9c81d3e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3, running KILL_TOKEN=${KEY}`, { sha: '4f2a9c81d3e7b6a5c4d3e2f1a0b9c8d7e6f5a4b3' })
    const before = read(unrelated)

    maskStoredCommandText(ctx)
    expect(read(teardown)?.message).toBe('`***` exited 2 after 1s')
    expect(read(unrelated)).toEqual(before)
  })

  it('masks only old setup failures among worker failures, so a branch name in another failure survives', () => {
    const branchLine = 'container closed; its commits are on branch runcastle/worker/nscf0fktex9a8b7c6d5e4f3'
    const workerId = seedWorker(branchLine)
    const otherEvent = seed('worker.failed', 'worker "Header" failed', { failure: branchLine })
    const before = read(otherEvent)

    expect(maskStoredCommandText(ctx)).toEqual({ ran: true, events: 0, workers: 0 })
    expect(ctx.db.select().from(workers).where(eq(workers.id, workerId)).get()?.failure).toBe(branchLine)
    expect(read(otherEvent)).toEqual(before)
  })

  it("masks the burn engine's old unrunnable verification line", () => {
    const verify = `PW_TOKEN=${KEY} pnpm test:e2e`
    const id = seed('ticket.gate_unrunnable', `ticket 1 could not run verification: ${verify}`, { command: verify, error: `browserType.launch failed with PW_TOKEN=${KEY}` })
    maskStoredCommandText(ctx)
    expect(read(id)).toMatchObject({
      message: 'ticket 1 could not run verification: ***',
      data: { command: '***', error: 'browserType.launch failed with PW_TOKEN=***' },
    })
  })

  it('leaves an event already in the new wording as it is', () => {
    const fresh = seed('testdrive.setup_started', 'preparing environment: running the "Before a test drive" command', { setting: 'Before a test drive' })
    const before = read(fresh)
    expect(maskStoredCommandText(ctx).events).toBe(0)
    expect(read(fresh)).toEqual(before)
  })

  it('runs once per install and records what it masked', () => {
    seed('testdrive.setup_started', `preparing environment: \`${SETUP}\``, { command: SETUP })
    expect(maskStoredCommandTextOnce(ctx)).toEqual({ ran: true, events: 1, workers: 0 })
    expect(existsSync(commandTextMaskMarkerPath())).toBe(true)
    expect(JSON.parse(readFileSync(commandTextMaskMarkerPath(), 'utf8'))).toMatchObject({ events: 1, workers: 0 })

    const later = seed('testdrive.setup_started', `preparing environment: \`${SETUP}\``, { command: SETUP })
    expect(maskStoredCommandTextOnce(ctx)).toEqual({ ran: false, events: 0, workers: 0 })
    expect(read(later)?.data).toEqual({ command: SETUP })
  })
})
