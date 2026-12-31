import { writeFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { join } from 'node:path'
import type { Project, SessionRow } from '@runcastle/core'
import { simpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { InvalidInputError } from '../src/errors'
import { createSessionRow, getSessionRow, markSessionLive } from '../src/launcher/sessions'
import { buildMcpServer, toolCreateFeature, toolGetProjectContext, toolsForAudience } from '../src/mcp/server'
import { epicParked } from '../src/services/epic-siblings'
import { mayAct } from '../src/services/epic-acts'
import { deleteFeature, getFeatureFull, list, startDraft } from '../src/services/features'
import { openProject } from '../src/services/projects'
import { emit } from '../src/services/events'
import * as git from '../src/services/git'
import { getFeatureRow, requireProjectById } from '../src/services/repo'
import { startDone, startsDone } from '../src/services/new-work'
import { chooseNewWorkBranch } from '../src/services/new-work-branch'
import { launchLeadByLevel } from '../src/services/lead-start'
import { createAgentHost, setAgentHostForTests } from '../src/threads/host'
import { appendThreadEvent, readThreadEvents, type AgentHost } from '../src/threads/types'
import { writeEpicName } from '../src/threads/epic-name'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, tmpRepo } from './helpers/fixtures'
import { createFakeAcp, FAKE_LAUNCH } from './support/fake-acp-agent'
import { promptsOf } from './support/thread-launch'

/**
 * Features started or parked by an agent: quick features the orchestrator
 * starts behind its answer (features-start-faster), an epic's and a lead's own
 * quick features, and a lead's parked draft joining its feature's epic.
 */

/**
 * The quick feature's lead launch, called through to the real one, tracked so a
 * test can wait for the launches the answer does not wait for, and holdable so a
 * test can make one slow (clicks-respond-at-once decision 5).
 */
const leads = vi.hoisted(() => ({ pending: [] as Promise<unknown>[], hold: null as Promise<void> | null }))
vi.mock('../src/services/lead-start', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/lead-start')>()
  return {
    ...actual,
    launchLeadByLevel: vi.fn((...args: Parameters<typeof actual.launchLeadByLevel>) => {
      const hold = leads.hold
      const run = hold ? hold.then(() => actual.launchLeadByLevel(...args)) : actual.launchLeadByLevel(...args)
      leads.pending.push(run.catch(() => undefined))
      return run
    }),
  }
})
/** Wait for everything a start left running after its answer: branches, folders and lead launches. */
const leadsLaunched = async () => {
  await startsDone()
  while (leads.pending.length) await Promise.all(leads.pending.splice(0))
}

let ctx: AppCtx
let host: AgentHost
let repoPath: string
let project: Project
let restoreDataDir: () => void

beforeEach(async () => {
  restoreDataDir = withTempDataDir()
  ctx = await makeTestCtx()
  host = createAgentHost({ ctx, transport: createFakeAcp().transport, launch: FAKE_LAUNCH })
  setAgentHostForTests(host)
  repoPath = tmpRepo()
  const g = simpleGit(repoPath)
  await g.init(['-b', 'main'])
  await g.addConfig('user.email', 'test@runcastle.dev')
  await g.addConfig('user.name', 'Runcastle Test')
  await g.addConfig('core.autocrlf', 'false')
  writeFileSync(join(repoPath, 'README.md'), 'base\n')
  await g.add(['README.md'])
  await g.commit('initial commit')
  project = await openProject(ctx, repoPath)
  ctx.config.models = [{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }]
})

afterEach(async () => {
  leads.hold = null
  await leadsLaunched()
  vi.mocked(launchLeadByLevel).mockClear()
  await host.stopAll('shutdown')
  setAgentHostForTests(undefined)
  git.__resetTestDriveState()
  restoreDataDir()
  rmTemp(repoPath)
})

/** A project chat with a log: the human's first words in it. */
function projectChat(words = 'Add CSV export, and fix the checkout button'): SessionRow {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: repoPath })
  markSessionLive(ctx, row.id, { ccSessionId: `cc-${row.id}` })
  appendThreadEvent(row.id, { type: 'prompt', id: `p-${row.id}`, text: words, source: 'human' })
  return getSessionRow(ctx, row.id) as SessionRow
}

/** An open epic: a project chat its orchestrator named. */
function epicChat(name: string): SessionRow {
  const row = projectChat(`work for ${name}`)
  writeEpicName(row.id, name)
  return row
}

/** The project's one orchestrator chat. */
async function orchestrator(): Promise<SessionRow> {
  const { threadId } = await createCallerFactory(appRouter)(ctx).thread.new({ projectId: project.id })
  return getSessionRow(ctx, threadId) as SessionRow
}
/** A quick feature the orchestrator starts. */
const quick = (chat: SessionRow, title: string) =>
  toolCreateFeature(ctx, chat, { title, oneLiner: 'one line', brief: `# ${title}`, quick: true }, { spawn: false })
const listed = (featureId: string) => list(ctx, project.id).find((f) => f.id === featureId)

/** Hold every feature branch cut until released. */
function holdCuts(): { release: () => void } {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const real = git.cutFeatureBranch
  vi.spyOn(git, 'cutFeatureBranch').mockImplementation((...args) => held.then(() => real(...args)))
  return { release }
}

describe('a quick feature the orchestrator starts', () => {
  it('answers once the feature is saved, before any git work, reading as starting until its lead is up', async () => {
    const cut = holdCuts()

    const chat = await orchestrator()
    const featureId = (await quick(chat, 'Export CSV')).id
    expect(getFeatureRow(ctx, featureId)).toMatchObject({ status: 'draft', brief: '# Export CSV', startedInThreadId: chat.id })
    expect(getFeatureFull(ctx, featureId)).toMatchObject({ busy: { kind: 'starting' }, startFailed: null })
    expect(listed(featureId)).toMatchObject({ starting: true, startFailed: null })
    // Pressing Start meanwhile starts nothing twice.
    await expect(startDraft(ctx, featureId)).rejects.toThrow(/already starting/)
    await expect(deleteFeature(ctx, featureId)).rejects.toThrow(/already starting/)
    // A message sent meanwhile waits for the start, which `startDone` tells it.
    let done = false
    const waited = startDone(featureId).then(() => (done = true))
    await Promise.resolve()
    expect(done).toBe(false)

    cut.release()
    await leadsLaunched()
    await waited
    const full = getFeatureFull(ctx, featureId)
    expect(full).toMatchObject({ feature: { status: 'active', baseBranch: 'main' }, busy: null, startFailed: null })
    expect(full.sessions.some((s) => s.kind === 'chat')).toBe(true)
    expect(launchLeadByLevel).toHaveBeenCalledTimes(1)
  })

  it('a branch that cannot be made leaves a backlog feature that says why, and Start works later', async () => {
    const chat = await orchestrator()
    vi.spyOn(git, 'cutFeatureBranch').mockRejectedValueOnce(new Error("fatal: cannot lock ref 'refs/heads/feature/export-csv'"))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const failed = (await quick(chat, 'Export CSV')).id
    const other = (await quick(chat, 'Fix button')).id
    await leadsLaunched()
    logged.mockRestore()

    const reason = "cannot lock ref 'refs/heads/feature/export-csv'"
    expect(getFeatureFull(ctx, failed)).toMatchObject({
      feature: { status: 'draft', brief: '# Export CSV' },
      busy: null,
      startFailed: reason,
    })
    expect(listed(failed)).toMatchObject({ starting: false, startFailed: reason })
    // The other one started all the same.
    expect(getFeatureRow(ctx, other).status).toBe('active')

    // A retry refused for another reason says the new one.
    vi.spyOn(git, 'cutFeatureBranch').mockRejectedValueOnce(new Error('fatal: no space left on device\nfatal: ref updates aborted'))
    await expect(startDraft(ctx, failed)).rejects.toThrow("couldn't start: no space left on device")
    expect(getFeatureFull(ctx, failed)).toMatchObject({ feature: { status: 'draft' }, startFailed: 'no space left on device' })

    await startDraft(ctx, failed)
    expect(getFeatureFull(ctx, failed)).toMatchObject({ feature: { status: 'active' }, startFailed: null })
  })

  it('a lead that does not launch after the branch is made is said on the feature', async () => {
    leads.hold = Promise.reject(new Error('no runtime'))
    leads.hold.catch(() => undefined)
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const { id } = await quick(await orchestrator(), 'Export CSV')
    await leadsLaunched()

    expect(getFeatureFull(ctx, id)).toMatchObject({
      feature: { status: 'active' },
      busy: null,
      startFailed: 'no runtime',
    })
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/did not start/), expect.any(Error))
    logged.mockRestore()
  })

  it('a start that a stopped runcastle cut off says so on the backlog feature', () => {
    const feature = seedFeature(ctx, project.id, { status: 'draft' })
    emit(ctx, feature.id, { type: 'feature.starting', message: 'making its branch and folder' })
    expect(getFeatureFull(ctx, feature.id).startFailed).toBe('runcastle stopped before it was ready')
  })
})

describe('a branch only the remote has', () => {
  it('gets its local branch when the human picks it, which new work starts from', async () => {
    const g = simpleGit(repoPath)
    await g.addRemote('origin', repoPath)
    // A remote's `dev` as a fetch leaves it, with no local twin.
    await g.raw(['update-ref', 'refs/remotes/origin/dev', 'HEAD'])
    await expect(chooseNewWorkBranch(ctx, project.id, 'origin/nope')).rejects.toThrow(InvalidInputError)

    expect(await chooseNewWorkBranch(ctx, project.id, 'origin/dev')).toBe('dev')

    expect((await g.raw(['rev-parse', '--abbrev-ref', 'dev@{upstream}'])).trim()).toBe('origin/dev')
    expect(requireProjectById(ctx, project.id).sessionBranch).toBe('dev')
    const { id } = await quick(await orchestrator(), 'Export CSV')
    await leadsLaunched()
    expect(getFeatureRow(ctx, id).baseBranch).toBe('dev')
  })

  it('a remembered branch that is gone: refused, naming it, until the human picks another', async () => {
    const g = simpleGit(repoPath)
    await g.branch(['dev'])
    await chooseNewWorkBranch(ctx, project.id, 'dev')
    await g.branch(['-D', 'dev'])
    const chat = await orchestrator()

    await expect(quick(chat, 'Export CSV')).rejects.toThrow(/`dev`/)
    await chooseNewWorkBranch(ctx, project.id, 'main')
    const { id } = await quick(chat, 'Export CSV')
    await leadsLaunched()
    expect(getFeatureRow(ctx, id).baseBranch).toBe('main')
  })
})

describe('the open epics', () => {
  it('lists the open epics, with their features, in the project context', async () => {
    const epic = epicChat('Payments')
    seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const chat = await orchestrator()
    const out = await toolGetProjectContext(ctx, chat)
    expect(out.openEpics).toEqual([{ chatId: epic.id, name: 'Payments', features: ['Refunds'] }])
  })

  it('counts an unnamed chat that cut features as an open epic, as the picker does', async () => {
    const unnamed = projectChat('old work, never named')
    seedFeature(ctx, project.id, { slug: 'exports', title: 'Exports', chatId: unnamed.id })
    const chat = await orchestrator()
    const out = await toolGetProjectContext(ctx, chat)
    expect(out.openEpics.map((e) => e.chatId)).toEqual([unnamed.id])
    expect(out.openEpics[0]?.features).toEqual(['Exports'])
  })
})

describe('a draft a feature lead parks', () => {
  it("joins that feature's epic", async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })

    const out = await toolCreateFeature(ctx, lead, { title: 'Partial refunds', oneLiner: 'refund part', draft: true, brief: 'later' })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({ status: 'draft', chatId: epic.id })
  })

  it('is told to the epic, held for its next prompt and waking nothing', async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })

    const out = await toolCreateFeature(ctx, lead, { title: 'Partial refunds', oneLiner: 'refund part', draft: true, brief: 'later' })

    expect(promptsOf(epic.id).filter((p) => p.source === 'runcastle')).toEqual([
      expect.objectContaining({
        source: 'runcastle',
        held: true,
        text: expect.stringContaining('[runcastle] partial-refunds parked in this epic by an agent of refunds: Partial refunds.'),
        display: { news: [{ featureId: out.id, title: 'Partial refunds', events: [{ tone: 'info', words: 'Parked by Refunds' }] }] },
      }),
    ])
    expect(host.isRunning(epic.id)).toBe(false)
  })

  it('joins no epic when its feature has none', async () => {
    const feature = seedFeature(ctx, project.id, { slug: 'solo', title: 'Solo' })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })
    const out = await toolCreateFeature(ctx, lead, { title: 'Later bit', oneLiner: 'later', draft: true, brief: 'later' })
    expect(getFeatureRow(ctx, out.id).chatId).toBeNull()
  })
})

describe('a quick feature an epic’s agent or a lead creates (an-epic-s-agent-can-create-a-quick-feature)', () => {
  it('started by an epic: no epic, cut from the base branch not the epic’s, its "created" line in the epic, said where it started', async () => {
    const epic = epicChat('Payments')
    const own = await toolCreateFeature(ctx, epic, { title: 'Refunds', oneLiner: 'refund' }, { spawn: false })
    expect(getFeatureRow(ctx, own.id).baseBranch).toMatch(/^epic\//)

    const out = await toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', quick: true }, { spawn: false })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({
      status: 'active',
      chatId: null,
      baseBranch: 'main',
      startedInThreadId: epic.id,
    })
    expect(readThreadEvents(epic.id)).toContainEqual(
      expect.objectContaining({ type: 'feature_acted', featureId: out.id, action: 'created' }),
    )
  })

  it('parked by an epic: no epic, so none of its parked lists, merge news or Complete offer name it', async () => {
    const epic = epicChat('Payments')
    const kept = await toolCreateFeature(ctx, epic, { title: 'Payouts', oneLiner: 'p', draft: true })
    const out = await toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({ status: 'draft', chatId: null })
    expect(epicParked(ctx, epic.id).map((p) => p.slug)).toEqual([kept.slug])
  })

  it('parked by a lead: joins no epic and the epic is not told, but it remembers where it came from (a-backlog-you-can-see)', async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })

    const out = await toolCreateFeature(ctx, lead, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true })

    expect(getFeatureRow(ctx, out.id)).toMatchObject({ chatId: null, startedInThreadId: epic.id })
    expect(promptsOf(epic.id).filter((p) => p.source === 'runcastle')).toEqual([])
    expect(epicParked(ctx, epic.id)).toEqual([])
  })

  it('parked by the lead of a feature with no epic: takes the epic that one remembers, quick or not', async () => {
    const epic = epicChat('Payments')
    const source = seedFeature(ctx, project.id, { slug: 'dark-mode', startedInThreadId: epic.id })
    const lead = createSessionRow(ctx, { featureId: source.id, kind: 'chat', worktreePath: repoPath })
    for (const quick of [true, undefined]) {
      const out = await toolCreateFeature(ctx, lead, { title: 'Contrast', oneLiner: 'c', draft: true, ...(quick ? { quick } : {}) })
      expect(getFeatureRow(ctx, out.id)).toMatchObject({ chatId: null, startedInThreadId: epic.id })
    }
  })

  it('parked by the lead of a feature that only came from a New chat, or from nowhere: remembers nothing', async () => {
    for (const from of [projectChat().id, null]) {
      const source = seedFeature(ctx, project.id, { slug: `lone-${from}`, startedInThreadId: from })
      const lead = createSessionRow(ctx, { featureId: source.id, kind: 'chat', worktreePath: repoPath })
      const out = await toolCreateFeature(ctx, lead, { title: 'Contrast', oneLiner: 'c', draft: true, quick: true })
      expect(getFeatureRow(ctx, out.id)).toMatchObject({ chatId: null, startedInThreadId: null })
    }
  })

  it('refuses a base branch, so a quick feature is never cut from an epic’s', async () => {
    const epic = epicChat('Payments')
    await expect(
      toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', quick: true, baseBranch: 'main' }, { spawn: false }),
    ).rejects.toThrow(InvalidInputError)
  })

  it('refuses to wait on an epic’s feature, whose code reaches the base branch only when the epic completes', async () => {
    const epic = epicChat('Payments')
    const feature = seedFeature(ctx, project.id, { slug: 'refunds', title: 'Refunds', chatId: epic.id })
    const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })
    await expect(
      toolCreateFeature(ctx, lead, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true, dependsOn: ['refunds'] }),
    ).rejects.toThrow(/cannot wait on `refunds`/)
  })

  it('is not the epic’s to start: the refusal sends the human to its page, or takes it first when they asked', async () => {
    const epic = epicChat('Payments')
    const out = await toolCreateFeature(ctx, epic, { title: 'Dark mode', oneLiner: 'dark', draft: true, quick: true })
    const verdict = mayAct(ctx, epic.id, getFeatureRow(ctx, out.id), 'start')
    expect(verdict).toMatchObject({ ok: false, reason: expect.stringContaining('is a quick feature that came from this epic') })
    expect(verdict.ok ? '' : verdict.reason).toContain('If the human asked you to run it, take it first with take_feature')
  })

  it('is offered to an epic’s agent and to a lead', async () => {
    for (const audience of ['project', 'chat'] as const) {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const client = new Client({ name: 'quick-feature-schema-test', version: '1' })
      await Promise.all([buildMcpServer(audience).connect(serverTransport), client.connect(clientTransport)])
      const tool = (await client.listTools()).tools.find((t) => t.name === 'create_feature')
      await client.close()
      expect(Object.keys(tool?.inputSchema.properties ?? {}), audience).toContain('quick')
    }
  })
})
