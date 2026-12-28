import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Feature, ReviewFindingInput, WorkerRow } from '@runcastle/core'
import type { AppCtx } from '../src/db/types'
import { GateError } from '../src/errors'
import { createSessionRow, getSessionRow, markSessionEnded, markSessionLive } from '../src/launcher/sessions'
import { resolvedThreadRun } from '../src/threads/launch'
import { sessionAudience, toolReportFinding, toolReviewDrive, toolsForAudience, toolResolveFinding, toolReviewHandBack, toolStartReview } from '../src/mcp/server'
import { resetAccountHoldsForTests } from '../src/services/account-holds'
import { listByFeature as listFindings, reportFinding } from '../src/services/review-findings'
import { reviewPackage, workerPass } from '../src/services/review-package'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { threadLifecycle } from '../src/threads/lifecycle'
import { readThreadEvents } from '../src/threads/log'
import type { AgentHost } from '../src/threads/types'
import { type DriveTaken, hostReviewEnv, reviewAssignment, type ReviewDriveHost, setReviewDriveHostForTests } from '../src/workers/review'
import { projects } from '../src/db/schema'
import { eq } from 'drizzle-orm'
import { agentBrowserEnv, browsersDir } from '../src/services/agent-browsers'
import { captureReviewShot } from '../src/services/review-capture'
import {
  dropDriveWaitsForTests,
  dropWorker,
  getWorker,
  keptConversationPath,
  landWorker,
  listWorkers,
  resumeDriveReviewWaits,
  setReviewDriveRetryForTests,
  workerStallBounds,
  workerTurnSlot,
} from '../src/workers/service'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH, type FakeAcp, type FakeTurn } from './support/fake-acp-agent'
import { commitOn, initRepo } from './support/fake-workers'
import { promptsOf } from './support/thread-launch'

/**
 * The end-of-feature review as a Review worker (burns-become-workers decisions
 * 3–5): a drive review runs on the host while it holds the drive slot, a gates
 * review in the feature's folder; both report findings against themselves and hand
 * back with the Review Package; a verify review is given only its findings.
 */

let ctx: AppCtx
let home: string
let restoreDataDir: () => void
let repo: string
let feature: Feature
let lead: string
let host: AgentHost | undefined
let drive: FakeDrive

/** The human's machine as a drive review sees it: a drive slot the test hands out, and whether it can drive at all. */
interface FakeDrive extends ReviewDriveHost {
  /** What each ask for the slot answers, in turn; then it is taken. */
  answers: DriveTaken[]
  asks: number
  given: string[]
  canDrive: boolean
}

function fakeDrive(): FakeDrive {
  const d: FakeDrive = {
    answers: [],
    asks: 0,
    given: [],
    canDrive: true,
    withheld: () => (d.canDrive ? undefined : 'Drive was unavailable: no browser.'),
    take: async () => {
      d.asks++
      return d.answers.shift() ?? { ok: true }
    },
    give: async (_project, _feature, passId) => {
      d.given.push(passId)
    },
  }
  return d
}

beforeEach(async () => {
  home = tmpRepo()
  restoreDataDir = useDataDir(home)
  ctx = await makeTestCtx()
  repo = initRepo('work')
  feature = seedFeature(ctx, seedProject(ctx, repo).id, { slug: 'work' })
  lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repo }).id
  markSessionLive(ctx, lead, { ccSessionId: `cc-${lead}` })
  markSessionEnded(ctx, lead)
  drive = fakeDrive()
  setReviewDriveHostForTests(drive)
  setReviewDriveRetryForTests(5)
  resetAccountHoldsForTests()
  vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'test-token')
})

afterEach(async () => {
  await host?.stopAll('shutdown')
  host = undefined
  setAgentHostForTests(undefined)
  setReviewDriveHostForTests(undefined)
  setReviewDriveRetryForTests(undefined)
  vi.unstubAllEnvs()
  restoreDataDir()
  rmTemp(home)
  rmTemp(repo)
})

const leadSession = () => getSessionRow(ctx, lead)!
const review = (): WorkerRow | undefined => listWorkers(ctx, feature.id).find((w) => w.kind === 'review')

async function until(done: () => boolean, ms = 3000): Promise<void> {
  const deadline = Date.now() + ms
  while (!done()) {
    if (Date.now() > deadline) throw new Error('never got there')
    await new Promise((r) => setTimeout(r, 5))
  }
}

function realHost(fake: FakeAcp): AgentHost {
  host = createAgentHost({
    ctx,
    transport: fake.transport,
    launch: FAKE_LAUNCH,
    lifecycle: threadLifecycle(ctx),
    turnSlot: workerTurnSlot(ctx),
    stallBounds: workerStallBounds({ silenceMs: 60_000, commandMs: 60_000 }),
    readUsage: async () => ({}),
    idleMs: 60_000,
  })
  setAgentHostForTests(host)
  return host
}

const text = (t: FakeTurn) => t.prompt.map((b) => (b.type === 'text' ? b.text : '')).join('')

const defect = (title: string): ReviewFindingInput => ({
  kind: 'defect',
  severity: 'high',
  title,
  location: 'Settings › Theme',
  citation: 'spec.md: the theme persists',
  detail: 'It did not persist.',
  reproStep: 'Pick dark, reload.',
})

/** A review agent: on its assignment it does `work`, then ends its turn; every other turn (the lead's) just ends. */
function reviewer(work: (w: WorkerRow) => Promise<void> | void): FakeAcp {
  return createFakeAcp({
    turn: async (t) => {
      if (!/^# (Review this feature|Verify these fixes)/m.test(text(t))) return
      await work(review()!)
      await t.say('Handed back.')
    },
  })
}

const leadPackages = () => promptsOf(lead).filter((p) => p.display && 'reviewPackage' in p.display)

describe("a drive review's browser and the server's captures", () => {
  // agent-browser relaunches a session whose launch settings differ, so a setting
  // the reviewer's process carries and the server's calls do not makes every
  // capture a fresh blank page (the blank shots of this feature's first review).
  it('share one browser config: the reviewer gets only its session name and folder, and the capture uses the same', async () => {
    const env = hostReviewEnv('wkr_1')
    expect(env).toEqual({ AGENT_BROWSER_SESSION: 'review-wkr_1', AGENT_BROWSER_SOCKET_DIR: browsersDir('wkr_1'), AGENT_BROWSER_NAMESPACE: '' })
    expect(env).toEqual(agentBrowserEnv('wkr_1', 'review-wkr_1'))
    const calls: string[][] = []
    const envs: unknown[] = []
    const res = await captureReviewShot('wkr_1', '/tmp/shot.png', {
      findBrowser: () => 'agent-browser',
      listSessions: async (_bin, listEnv) => {
        envs.push(listEnv)
        return '→ review-wkr_1'
      },
      run: async (_bin, args, runEnv) => {
        calls.push([...args])
        envs.push(runEnv)
        return true
      },
      fileExists: () => true,
    })
    expect(res).toEqual({ ok: true })
    expect(calls).toEqual([['--session', 'review-wkr_1', 'screenshot', '/tmp/shot.png']])
    expect(envs).toEqual([env, env])
  })
})

describe('a drive review', () => {
  it('waits queued for the drive slot, runs on the host in the checkout, and gives the slot back at handback with its Review Package', async () => {
    drive.answers = [{ ok: false, retriable: true, reason: 'A test drive of feature/work is running — stop it first' }]
    realHost(
      reviewer((w) => {
        const session = getSessionRow(ctx, w.id)!
        toolReportFinding(ctx, { session }, defect('The theme does not persist'))
        toolReviewHandBack(ctx, session, { summary: 'Drive review: the theme picker works but forgets · 1 defect\n\nThe long account.' })
      }),
    )

    const started = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    expect(started).toMatchObject({ mode: 'drive', status: 'queued' })
    await until(() => review()?.status === 'handed-back')

    const w = review()!
    expect(drive.asks).toBe(2)
    expect(drive.given).toEqual([w.id])
    // No branch: its thread runs in the project's own checkout.
    expect(getSessionRow(ctx, w.id)?.worktreePath).toBe(repo)
    expect(promptsOf(w.id)[0]?.text).toContain('# Review this feature')

    const [finding] = listFindings(ctx, feature.id)
    expect(finding).toMatchObject({ reviewWorkerId: w.id, reviewTicketId: null, fixTicketId: null, title: 'The theme does not persist' })

    expect(leadPackages()).toEqual([expect.objectContaining({ display: { reviewPackage: { workerId: w.id, label: 'Review' } } })])
    expect(leadPackages()[0]?.text).toContain(`The theme does not persist (${finding!.id})`)
    const pack = await reviewPackage(ctx, workerPass(w), feature, repo)
    expect(pack).toMatchObject({ ticketId: w.id, seq: null, verdict: 'Drive review: the theme picker works but forgets' })
    // It keeps the commit it drove, so its pictures can say when the branch moved on.
    expect(w.reviewedCommit).toBe(execFileSync('git', ['rev-parse', 'feature/work'], { cwd: repo, encoding: 'utf8' }).trim())
    expect(pack.commitsSince).toBe(0)

    // The lead closes it as it closes any finding.
    toolResolveFinding(ctx, leadSession(), { findingId: finding!.id, disposition: 'addressed', note: 'Fixed in abc1234.' })
    expect(listFindings(ctx, feature.id)[0]).toMatchObject({ status: 'fixed', resolvedBy: 'session' })

    // A review lands nothing, and no longer takes findings once it handed back.
    await expect(landWorker(ctx, w.id)).rejects.toBeInstanceOf(GateError)
    expect(() => toolReportFinding(ctx, { session: getSessionRow(ctx, w.id)! }, defect('Late'))).toThrow(GateError)
  })

  it('gives the slot back when it is dropped or stopped, and fails when the drive cannot start', async () => {
    realHost(reviewer(() => {}))
    const { workerId } = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    await until(() => readThreadEvents(workerId).some((e) => e.type === 'turn_ended'))
    await dropWorker(ctx, workerId)
    expect(drive.given).toContain(workerId)

    // Stopped mid-turn, it gives the drive back too.
    let reviewing = false
    await host!.stopAll('shutdown')
    realHost(
      createFakeAcp({
        turn: async (t) => {
          if (!/^# Review this feature/m.test(text(t))) return
          reviewing = true
          await t.cancelled
          return 'cancelled' as const
        },
      }),
    )
    const stopped = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    await until(() => reviewing)
    await host!.cancel(stopped.workerId)
    await until(() => drive.given.includes(stopped.workerId))

    drive.answers = [{ ok: false, retriable: false, reason: 'uncommitted files: notes.txt' }]
    const second = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    expect(getWorker(ctx, second.workerId)).toMatchObject({ status: 'failed', failure: expect.stringContaining('uncommitted files') })
    expect(drive.given).toContain(second.workerId)
  })

  it('records its tokens from its conversation file on the host as it hands back, keeping a copy beside its thread log', async () => {
    const claudeDir = join(home, 'claude-config')
    vi.stubEnv('CLAUDE_CONFIG_DIR', claudeDir)
    const usage = (output: number) =>
      JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { id: `m${output}`, role: 'assistant', usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: output } } })
    realHost(
      reviewer((w) => {
        // Claude Code wrote its conversation where it keeps every project's: on the host, since a drive review runs there.
        const conversation = getSessionRow(ctx, w.id)?.ccSessionId ?? 'conv-review'
        markSessionLive(ctx, w.id, { ccSessionId: conversation })
        mkdirSync(join(claudeDir, 'projects', '-work'), { recursive: true })
        writeFileSync(join(claudeDir, 'projects', '-work', `${conversation}.jsonl`), `${usage(30)}\n${usage(12)}\n`)
        toolReviewHandBack(ctx, getSessionRow(ctx, w.id)!, { summary: 'Drive review: fine' })
      }),
    )
    const { workerId } = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    await until(() => getWorker(ctx, workerId)?.status === 'handed-back')

    expect(getWorker(ctx, workerId)?.tokens).toBe(42)
    expect(readFileSync(keptConversationPath(workerId), 'utf8')).toContain('"output_tokens":30')
  })

  it('queued for the drive slot when the server restarts, waits again after boot and starts when the slot frees', async () => {
    const held = { ok: false, retriable: true, reason: 'A test drive of feature/work is running — stop it first' } as const
    setReviewDriveRetryForTests(60_000)
    drive.answers = [held]
    realHost(reviewer((w) => toolReviewHandBack(ctx, getSessionRow(ctx, w.id)!, { summary: 'Drive review: fine' })))
    const { workerId } = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    expect(getWorker(ctx, workerId)?.status).toBe('queued')

    // The server dies: its re-ask timer goes with it, and nothing asks for the slot again.
    dropDriveWaitsForTests()
    setReviewDriveRetryForTests(5)
    await new Promise((r) => setTimeout(r, 30))
    expect(drive.asks).toBe(1)

    // Boot: the human still drives once, then the slot frees and the review starts on its assignment.
    drive.answers = [held]
    expect(await resumeDriveReviewWaits(ctx)).toBe(1)
    expect(getWorker(ctx, workerId)?.status).toBe('queued')
    await until(() => getWorker(ctx, workerId)?.status === 'handed-back')
    expect(drive.asks).toBe(3)
    expect(promptsOf(workerId)).toHaveLength(1)
    expect(promptsOf(workerId)[0]?.text).toContain('# Review this feature')
    // Nothing waits any more, so another boot arms nothing.
    expect(await resumeDriveReviewWaits(ctx)).toBe(0)
  })
})

describe('a gates review', () => {
  it('runs on the host in the feature’s folder, reports findings through the main MCP server, and hands back its package', async () => {
    drive.canDrive = false
    realHost(
      reviewer((w) => {
        const session = getSessionRow(ctx, w.id)!
        toolReportFinding(ctx, { session }, defect('The typecheck fails'))
        toolReviewHandBack(ctx, session, { summary: 'Gates review: typecheck red · 1 defect' })
      }),
    )

    const started = await toolStartReview(ctx, leadSession(), { mode: 'gates' })
    expect(started.mode).toBe('gates')
    await until(() => review()?.status === 'handed-back')

    const w = review()!
    // It reads the feature's own folder, on no branch of its own.
    expect(w.branch).toBeNull()
    expect(w.folder).toBeTruthy()
    expect(getSessionRow(ctx, w.id)?.worktreePath).toBe(w.folder)
    expect(listFindings(ctx, feature.id)).toEqual([expect.objectContaining({ reviewWorkerId: w.id, title: 'The typecheck fails' })])
    expect(leadPackages()).toHaveLength(1)
    expect(leadPackages()[0]?.text).toContain('The typecheck fails')
    expect(drive.asks).toBe(0)
    // The commit it read, and how far the branch has moved since.
    expect(w.reviewedCommit).toBe(execFileSync('git', ['rev-parse', 'feature/work'], { cwd: repo, encoding: 'utf8' }).trim())
    commitOn(repo, 'feature/work', 'later.txt', 'x', 'a later commit')
    expect((await reviewPackage(ctx, workerPass(w), feature, repo)).commitsSince).toBe(1)
  })

  it('is offered report_finding and hand_back, and review_drive is refused to it when called', async () => {
    realHost(reviewer(() => {}))
    const { workerId } = await toolStartReview(ctx, leadSession(), { mode: 'gates' })
    const session = getSessionRow(ctx, workerId)!
    const audience = sessionAudience(ctx, session)
    expect(audience).toBe('review')
    const offered = toolsForAudience(audience)
    expect(offered).toContain('report_finding')
    expect(offered).toContain('hand_back')
    await expect(toolReviewDrive(ctx, { session }, { action: 'start' })).rejects.toBeInstanceOf(GateError)
    expect(drive.asks).toBe(0)
  })

  it('is what a lead that asks for one gets, and a drive is refused where this machine cannot drive', async () => {
    realHost(reviewer(() => {}))
    expect((await toolStartReview(ctx, leadSession(), { mode: 'gates' })).mode).toBe('gates')
    drive.canDrive = false
    await expect(toolStartReview(ctx, leadSession(), { mode: 'drive' })).rejects.toBeInstanceOf(GateError)
  })
})

describe('a verify review', () => {
  it('is given only the findings and fix commits it was handed', async () => {
    realHost(reviewer(() => {}))
    // The first review's findings, two of them.
    const first = await toolStartReview(ctx, leadSession(), { mode: 'gates' })
    const firstRow = getWorker(ctx, first.workerId)!
    const fixed = reportFinding(ctx, { featureId: feature.id, reviewWorker: firstRow, input: defect('The theme does not persist') }).finding
    reportFinding(ctx, { featureId: feature.id, reviewWorker: firstRow, input: defect('The header overflows') })

    const verify = await toolStartReview(ctx, leadSession(), {
      mode: 'gates',
      verify: { findingIds: [fixed.id], commits: ['abc1234 fix: persist the theme'] },
    })
    const assignment = promptsOf(verify.workerId)[0]?.text ?? ''
    expect(getWorker(ctx, verify.workerId)?.label).toBe('Review: verify')
    expect(assignment).toContain('# Verify these fixes')
    expect(assignment).toContain('The theme does not persist')
    expect(assignment).toContain('abc1234 fix: persist the theme')
    expect(assignment).not.toContain('The header overflows')

    await expect(toolStartReview(ctx, leadSession(), { mode: 'gates', verify: { findingIds: ['finding_nope'], commits: [] } })).rejects.toThrow(/no finding finding_nope/)
  })
})

/**
 * The Review worker's model (faster-cheaper-reviews decisions 1, 5, 6): with no
 * model named it runs on the `review` step (the Settings "Review" row), whose
 * unset default is the runtime's review model, never the chat's.
 */
describe("a review's model", () => {
  const modelOf = (id: string) => getWorker(ctx, id)?.model

  it('follows the Default row while Reviewing is unset, for gates, drive and verify reviews', async () => {
    expect(ctx.config.steps.review).toBeUndefined()
    ctx.config.model = 'claude-sonnet-5-5'
    realHost(reviewer(() => {}))
    const gates = await toolStartReview(ctx, leadSession(), { mode: 'gates' })
    expect(modelOf(gates.workerId)).toBe('claude-sonnet-5-5')
    const fixed = reportFinding(ctx, { featureId: feature.id, reviewWorker: getWorker(ctx, gates.workerId)!, input: defect('Broken') }).finding
    const verify = await toolStartReview(ctx, leadSession(), { mode: 'gates', verify: { findingIds: [fixed.id], commits: [] } })
    expect(modelOf(verify.workerId)).toBe('claude-sonnet-5-5')
    drive.answers = [{ ok: false, retriable: true, reason: 'busy' }]
    const driven = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    expect(driven.mode).toBe('drive')
    expect(modelOf(driven.workerId)).toBe('claude-sonnet-5-5')
  })

  it('is the Reviewing row when set, and a project’s Default beats it', async () => {
    ctx.config.steps = { ...ctx.config.steps, review: { model: 'claude-haiku-4-5' } }
    realHost(reviewer(() => {}))
    const set = await toolStartReview(ctx, leadSession(), { mode: 'gates' })
    expect(modelOf(set.workerId)).toBe('claude-haiku-4-5')
    ctx.db.update(projects).set({ modelRows: { default: { model: 'claude-opus-5[1m]' } } }).where(eq(projects.id, feature.projectId)).run()
    const project = await toolStartReview(ctx, leadSession(), { mode: 'gates' })
    expect(modelOf(project.workerId)).toBe('claude-opus-5[1m]')
    // It starts on the Reviewing row's fast mode, which the project's Default does not set.
    ctx.config.steps = { review: { model: 'claude-haiku-4-5', fast: true } }
    expect(resolvedThreadRun(ctx, getSessionRow(ctx, project.workerId)!)).toMatchObject({ id: 'claude-opus-5[1m]', fast: true })
  })

  it('is the model the lead names when it has a note, and refused when it has none', async () => {
    ctx.config.steps = { ...ctx.config.steps, review: { model: 'claude-haiku-4-5' } }
    ctx.config.models = [{ id: 'claude-opus-5', runtime: 'claude-code', note: 'opus — screens' }]
    realHost(reviewer(() => {}))
    const named = await toolStartReview(ctx, leadSession(), { mode: 'gates', model: 'claude-opus-5' })
    expect(modelOf(named.workerId)).toBe('claude-opus-5')
    await expect(toolStartReview(ctx, leadSession(), { mode: 'gates', model: 'claude-sonnet-5' })).rejects.toThrow(/has no note/)
  })
})

describe("the lead's passed checks", () => {
  const checksPassed = { commit: 'abc1234def', commands: ['bun run typecheck', 'bun run test'] }

  it("reach a gates review's assignment, and a verify review's", async () => {
    realHost(reviewer(() => {}))
    const first = await toolStartReview(ctx, leadSession(), { mode: 'gates', checksPassed })
    const assignment = promptsOf(first.workerId)[0]?.text ?? ''
    expect(assignment).toContain("git diff --quiet abc1234def HEAD -- . ':!docs/features/work/'")
    expect(assignment).toContain('bun run test')
    const fixed = reportFinding(ctx, { featureId: feature.id, reviewWorker: getWorker(ctx, first.workerId)!, input: defect('Broken') }).finding
    const verify = await toolStartReview(ctx, leadSession(), { mode: 'gates', verify: { findingIds: [fixed.id], commits: [] }, checksPassed })
    expect(promptsOf(verify.workerId)[0]?.text ?? '').toContain("the lead's pass on `abc1234def`")
  })

  it("reach a drive review's kept assignment", async () => {
    drive.answers = [{ ok: false, retriable: true, reason: 'busy' }]
    realHost(reviewer(() => {}))
    const { workerId } = await toolStartReview(ctx, leadSession(), { mode: 'drive', checksPassed })
    expect(reviewAssignment(workerId)).toContain('commit `abc1234def`')
  })
})

describe("a review in the lead's workers card", () => {
  const started = () =>
    readThreadEvents(lead).flatMap((e) => (e.type === 'worker_started' ? [{ workerId: e.workerId, label: e.label, purpose: e.purpose, kind: e.kind }] : []))

  it("appends a worker_started event to the lead's chat for a gates review and a verify review", async () => {
    realHost(reviewer(() => {}))
    const first = await toolStartReview(ctx, leadSession(), { mode: 'gates' })
    const fixed = reportFinding(ctx, { featureId: feature.id, reviewWorker: getWorker(ctx, first.workerId)!, input: defect('The theme does not persist') }).finding
    const verify = await toolStartReview(ctx, leadSession(), { mode: 'gates', verify: { findingIds: [fixed.id], commits: ['abc1234 fix'] } })
    expect(started()).toEqual([
      { workerId: first.workerId, label: getWorker(ctx, first.workerId)!.label, purpose: 'Reads the feature for review', kind: 'review' },
      { workerId: verify.workerId, label: 'Review: verify', purpose: 'Verifies 1 fixed finding(s)', kind: 'review' },
    ])
  })

  it('appends one for a drive review as it starts queued', async () => {
    drive.answers = [{ ok: false, retriable: true, reason: 'A test drive of feature/work is running — stop it first' }]
    realHost(reviewer(() => {}))
    const { workerId } = await toolStartReview(ctx, leadSession(), { mode: 'drive' })
    expect(started()).toEqual([expect.objectContaining({ workerId, kind: 'review', purpose: 'Drives the feature for review' })])
  })
})
