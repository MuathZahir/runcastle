import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newId } from '@runcastle/core'
import { projectNotePath } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { simpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { projectNotes, runs, workers } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { GateError, InvalidInputError, NotFoundError } from '../src/errors'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, getSessionRow, markSessionLive } from '../src/launcher/sessions'
import { claimEpicBranch } from '../src/services/epic-branch'
import { ensureEpicWorktree } from '../src/services/git'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import mcpApp, {
  FEATURE_INDEX_SHIPPED_CAP,
  buildMcpServer,
  toolCreateFeature,
  toolGetFeatureContext,
  toolGetProjectContext,
  toolGetWorkRecord,
  toolAddProjectNote,
  toolListProjectNotes,
  toolReadAdr,
  toolReadFeatureBrief,
  toolRecordEvent,
  toolTriageProjectNote,
  toolUpdateProjectNote,
} from '../src/mcp/server'
import { MCP_READ_CEILING_CHARS, serializedLength } from '../src/mcp/read-ceiling'
import { emit, listByProject } from '../src/services/events'
import { list as listFeatures } from '../src/services/features'
import { openProject } from '../src/services/projects'
import {
  addNote as addProjectNote,
  attachScreenshot,
  getNote as getProjectNote,
} from '../src/services/project-notes'
import { getFeatureRow, listSessionsByFeature, requireProjectById, setFeatureStatus } from '../src/services/repo'
import { listByFeature } from '../src/services/tickets'
import { storeTickets, updateTicket } from './helpers/tickets'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, tmpRepo } from './helpers/fixtures'

/**
 * The orchestrator's MCP surface (decisions 15, 19, 21): exactly four tools,
 * and deliberately none of the pipeline's nine.
 *
 * The invariants worth pinning are the ones a session cannot recover from on
 * its own: which half of the surface each kind may call (and that the refusal
 * SAYS so, since there is no human to ask), and that the two read tools return
 * the present rather than a decayed copy of it.
 */

/** A real git repo with a seed commit on `main` — branch creation needs one. */
async function gitRepo(): Promise<string> {
  const dir = tmpRepo()
  const g = simpleGit(dir)
  await g.init(['-b', 'main'])
  await g.addConfig('user.email', 'test@runcastle.dev')
  await g.addConfig('user.name', 'Runcastle Test')
  await g.addConfig('core.autocrlf', 'false')
  writeFileSync(join(dir, 'README.md'), 'base\n')
  await g.add(['README.md'])
  await g.commit('initial commit')
  return dir
}

function write(root: string, relPath: string, body: string): void {
  const path = join(root, ...relPath.split('/'))
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, body, 'utf8')
}

describe('project-session MCP tools', () => {
  let ctx: AppCtx
  let repoPath: string
  let projectId: string
  let session: ReturnType<typeof createSessionRow>
  let restoreDataDir: () => void

  beforeEach(async () => {
    // `create_feature` cuts the feature's talk worktree to commit its brief onto
    // the feature branch, so the data dir has to be a temp tree.
    restoreDataDir = withTempDataDir()
    ctx = await makeTestCtx()
    repoPath = await gitRepo()
    projectId = (await openProject(ctx, repoPath)).id
    // The orchestrator works in its OWN worktree, never the human's checkout;
    // the repo path stands in for it here (same shape, one less git worktree).
    session = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: repoPath })
    setRuntimeCtx(ctx)
  })

  afterEach(() => {
    clearRuntimeCtx()
    restoreDataDir()
    rmTemp(repoPath)
  })

  // --- scoping ---------------------------------------------------------------

  it('refuses every pipeline tool with a message naming the project scope', () => {
    const calls: [string, () => unknown][] = [
      ['get_feature_context', () => toolGetFeatureContext(ctx, session)],
    ]

    for (const [name, call] of calls) {
      let thrown: unknown
      try {
        call()
      } catch (e) {
        thrown = e
      }
      expect(thrown, name).toBeInstanceOf(GateError)
      const message = (thrown as GateError).message
      expect(message, name).toMatch(/project-scoped/i)
      // The refusal points at the half of the surface this session DOES have.
      expect(message, name).toMatch(/create_feature/)
      expect(message, name).toMatch(/list_project_notes/)
      expect(message, name).toMatch(/triage_project_note/)
      expect(message, name).toMatch(/update_project_note/)
    }
  })

  it('refuses the three project tools from a feature session, and says what to use instead', async () => {
    const feature = seedFeature(ctx, projectId, { slug: 'dark-mode' })
    const featureSession = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'chat',
      worktreePath: repoPath,
    })

    await expect(
      toolCreateFeature(ctx, featureSession, { title: 'T', oneLiner: 'o' }),
    ).rejects.toThrow(GateError)
    await expect(toolGetProjectContext(ctx, featureSession)).rejects.toThrow(GateError)
    expect(() => toolGetWorkRecord(ctx, featureSession, { featureSlug: 'dark-mode' })).toThrow(
      GateError,
    )

    const thrown = await toolGetProjectContext(ctx, featureSession).catch((e: unknown) => e)
    expect((thrown as GateError).message).toMatch(/get_feature_context/)
  })

  it('lists only open notes oldest first and describes screenshots only when present', () => {
    const newer = addProjectNote(ctx, projectId, 'newer plain note')
    const oldest = addProjectNote(ctx, projectId, 'oldest illustrated note')
    ctx.db.update(projectNotes).set({ createdAt: 10 }).where(eq(projectNotes.id, oldest.id)).run()
    ctx.db.update(projectNotes).set({ createdAt: 20 }).where(eq(projectNotes.id, newer.id)).run()
    attachScreenshot(ctx, oldest.id, Uint8Array.from([0x89, 0x50, 0x4e, 0x47]))
    toolTriageProjectNote(ctx, session, { noteIds: [newer.id], outcome: 'dismissed' })
    const latestOpen = addProjectNote(ctx, projectId, 'latest open note')
    ctx.db.update(projectNotes).set({ createdAt: 30 }).where(eq(projectNotes.id, latestOpen.id)).run()

    expect(toolListProjectNotes(ctx, session)).toEqual([
      {
        id: oldest.id,
        text: 'oldest illustrated note',
        createdAt: 10,
        screenshotPath: projectNotePath(oldest.id),
        attachmentSentence:
          `A screenshot of the problem is at .runcastle-attachments/${oldest.id}.png in your workspace — Read it before starting.`,
      },
      { id: latestOpen.id, text: 'latest open note', createdAt: 30 },
    ])
  })

  it('triages a batch and rewrites only open notes', () => {
    const first = addProjectNote(ctx, projectId, 'first')
    const second = addProjectNote(ctx, projectId, 'second')
    const feature = seedFeature(ctx, projectId, { slug: 'notes-destination' })

    const triaged = toolTriageProjectNote(ctx, session, {
      noteIds: [first.id, second.id],
      outcome: '→ new feature Notes destination',
      featureId: feature.id,
    })
    expect(triaged.notes.map((note) => note.status)).toEqual(['triaged', 'triaged'])
    expect(getProjectNote(ctx, first.id)).toMatchObject({
      outcome: '→ new feature Notes destination',
      featureId: feature.id,
    })
    expect(() => toolUpdateProjectNote(ctx, session, { noteId: first.id, text: 'changed' })).toThrow(
      /cannot edit.*triaged/,
    )

    const open = addProjectNote(ctx, projectId, 'rough')
    expect(toolUpdateProjectNote(ctx, session, { noteId: open.id, text: 'sharpened' }).note.text).toBe(
      'sharpened',
    )
  })

  it('adds a note, and dismisses one as the human’s Dismiss does', () => {
    const { note } = toolAddProjectNote(ctx, session, { text: 'the header flickers' })
    expect(toolListProjectNotes(ctx, session)).toMatchObject([{ id: note.id, text: 'the header flickers' }])

    toolTriageProjectNote(ctx, session, { noteIds: [note.id], outcome: 'Dismissed' })
    expect(getProjectNote(ctx, note.id)).toMatchObject({ status: 'triaged', outcome: 'dismissed' })
    expect(listByProject(ctx, projectId).map((e) => e.type)).toContain('project_note.dismissed')
  })

  it('refuses project-note tools at call time outside an orchestrator', () => {
    const scenario = createSessionRow(ctx, { projectId, kind: 'scenario', worktreePath: repoPath })
    const feature = seedFeature(ctx, projectId, { slug: 'feature-session' })
    const chat = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repoPath })

    for (const caller of [scenario, chat]) {
      expect(() => toolListProjectNotes(ctx, caller)).toThrow(GateError)
      expect(() =>
        toolTriageProjectNote(ctx, caller, { noteIds: ['pnote_x'], outcome: 'dismissed' }),
      ).toThrow(GateError)
      expect(() => toolUpdateProjectNote(ctx, caller, { noteId: 'pnote_x', text: 'x' })).toThrow(
        GateError,
      )
    }
  })

  it('record_event stays available to both kinds, at each one’s own scope', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'dark-mode' })
    const featureSession = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'chat',
      worktreePath: repoPath,
    })

    expect(toolRecordEvent(ctx, session, { type: 'intake.note', message: 'three features' })).toEqual(
      { ok: true },
    )
    expect(
      toolRecordEvent(ctx, featureSession, { type: 'decision.recorded', message: 'chose sqlite' }),
    ).toEqual({ ok: true })

    const stream = listByProject(ctx, projectId)
    const projectNote = stream.find((e) => e.type === 'intake.note')
    expect(projectNote?.message).toBe('three features')
    // Project-scoped: no feature id at all (the events table already allows it).
    expect(projectNote?.featureId).toBeUndefined()
    expect(stream.find((e) => e.type === 'decision.recorded')?.featureId).toBe(feature.id)
  })

  // --- create_feature --------------------------------------------------------

  it('create_feature writes the passed brief verbatim and launches the lead by its level', async () => {
    const brief = [
      '# Promotion at merge',
      '',
      'Exists because a decision that binds a stranger must not stay in one feature’s docs.',
      'It must NOT swallow the charter’s lifecycle — that is its own feature.',
    ].join('\n')

    const out = await toolCreateFeature(ctx, session, {
      title: 'Promotion at merge',
      oneLiner: 'promote nominated decisions into ADRs when a feature merges',
      brief,
    }, { spawn: false })

    expect(out).toEqual({
      id: expect.any(String),
      slug: 'promotion-at-merge',
      branch: 'feature/promotion-at-merge',
      status: 'active',
      sessionId: expect.any(String),
      lead: 'asksFirst',
    })
    expect(listByFeature(ctx, out.id)).toHaveLength(0)

    // On the FEATURE branch, which is what the grill worktree is cut from — the
    // whole point of passing a brief is that the ideation agent reads it there.
    const onBranch = await simpleGit(repoPath).show([
      `feature/${out.slug}:docs/features/${out.slug}/brief.md`,
    ])
    expect(onBranch.trim()).toBe(brief.trim())

    // Creating starts it or parks it, nothing in between
    // (creating-a-feature-starts-it-or-parks-it): a started feature's lead is
    // launched by the create itself, so no feature is active with nobody on it.
    expect(listSessionsByFeature(ctx, out.id).map((s) => [s.id, s.kind])).toEqual([[out.sessionId, 'chat']])
  })

  it('create_feature stores the epic’s pick of a noted model and effort', async () => {
    ctx.config.models = [{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }]
    const out = await toolCreateFeature(
      ctx,
      session,
      { title: 'Picked', oneLiner: 'p', model: 'claude-sonnet-5', effort: 'high' },
      { spawn: false },
    )
    const feature = getFeatureRow(ctx, out.id)
    expect([feature.model, feature.effort]).toEqual(['claude-sonnet-5', 'high'])
  })

  it('create_feature refuses a model without a note, naming the noted ones, and makes nothing', async () => {
    ctx.config.models = [{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }]
    const thrown = await toolCreateFeature(
      ctx,
      session,
      { title: 'Unnoted', oneLiner: 'u', model: 'claude-opus-5' },
      { spawn: false },
    ).catch((e: unknown) => e)
    expect(thrown).toBeInstanceOf(InvalidInputError)
    expect((thrown as Error).message).toMatch(/"claude-opus-5" has no note/)
    expect((thrown as Error).message).toMatch(/claude-sonnet-5/)
    expect(listFeatures(ctx, projectId).map((f) => f.slug)).not.toContain('unnoted')
  })

  it('a feature created with no pick stores none', async () => {
    const out = await toolCreateFeature(ctx, session, { title: 'Unpicked', oneLiner: 'u' }, { spawn: false })
    const feature = getFeatureRow(ctx, out.id)
    expect([feature.model, feature.effort]).toEqual([null, null])
  })

  it('get_project_context lists the noted models an epic may pick, with their notes', async () => {
    ctx.config.models = [{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }]
    const out = await toolGetProjectContext(ctx, session)
    expect(out.annotatedModels).toEqual([{ id: 'claude-sonnet-5', runtime: 'claude-code', note: 'Most work' }])
  })

  it('create_feature below Everything launches a lead that plans alone', async () => {
    const out = await toolCreateFeature(
      ctx,
      session,
      { title: 'Quiet export', oneLiner: 'export quietly', involvement: 'resultOnly' },
      { spawn: false },
    )
    expect(out.lead).toBe('plansAlone')
    expect(listSessionsByFeature(ctx, out.id).map((s) => s.id)).toEqual([out.sessionId])
  })

  it('create_feature cuts the feature from the epic’s own branch, which holds the epic’s commits, and records it as the base', async () => {
    const project = requireProjectById(ctx, projectId)
    const branch = await claimEpicBranch(ctx, project, session.id)
    const wt = await ensureEpicWorktree(project, branch, 'main')
    writeFileSync(join(wt, 'drive-setup.ts'), '// prepared\n')
    await simpleGit(wt).add(['drive-setup.ts']).commit('orchestrator: drive-setup.ts')

    // The base it names is overruled: an epic's features are cut from its branch (an-epic-has-its-own-branch decision 2).
    const out = await toolCreateFeature(ctx, session, { title: 'Prepared', oneLiner: 'p', baseBranch: 'main' }, { spawn: false })

    expect(branch).toMatch(/^epic\//)
    expect(getFeatureRow(ctx, out.id).baseBranch).toBe(branch)
    expect(await simpleGit(repoPath).raw(['show', `${out.branch}:drive-setup.ts`])).toBe('// prepared\n')
    // main is untouched: nothing landed
    expect(await simpleGit(repoPath).raw(['ls-tree', '--name-only', 'main'])).not.toContain('drive-setup.ts')
  })

  it('create_feature claims the epic’s branch the first time an epic open since before the upgrade needs one', async () => {
    expect(getSessionRow(ctx, session.id)?.epicBranch).toBeUndefined()
    const out = await toolCreateFeature(ctx, session, { title: 'First', oneLiner: 'f' }, { spawn: false })
    const branch = getSessionRow(ctx, session.id)?.epicBranch
    expect(branch).toMatch(/^epic\//)
    expect(getFeatureRow(ctx, out.id).baseBranch).toBe(branch)
  })

  it('create_feature falls back to the generated brief stub when none is passed', async () => {
    const out = await toolCreateFeature(ctx, session, {
      title: 'Fork door',
      oneLiner: 'branch-from prefilled from the parent feature',
    }, { spawn: false })
    const body = await simpleGit(repoPath).show([
      `feature/${out.slug}:docs/features/${out.slug}/brief.md`,
    ])
    expect(body).toContain('# Fork door')
    expect(body).toContain('branch-from prefilled from the parent feature')
    expect(body).toContain('- Slug: fork-door')
  })

  /**
   * Quick changes are retired (decision 10): a feature is a title, a one-liner
   * and a brief, and its own agent judges the work — so no shape of the door
   * takes tickets, and a created feature has none.
   */
  it('create_feature has no tickets parameter for any audience, and creates a feature with no tickets', async () => {
    for (const audience of ['project', 'chat'] as const) {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const client = new Client({ name: 'create-feature-schema-test', version: '1' })
      await Promise.all([buildMcpServer(audience).connect(serverTransport), client.connect(clientTransport)])
      const tool = (await client.listTools()).tools.find((t) => t.name === 'create_feature')
      await client.close()
      expect(Object.keys(tool?.inputSchema.properties ?? {}), audience).not.toContain('tickets')
      expect(tool?.inputSchema.required, audience).toEqual(expect.arrayContaining(['title', 'oneLiner']))
    }

    const out = await toolCreateFeature(ctx, session, { title: 'Darker empty state', oneLiner: 'darker' }, { spawn: false })
    expect(listByFeature(ctx, out.id)).toEqual([])
  })

  /**
   * Parking (draft-features decisions 5–6). A draft is a DB row and nothing
   * else, so what is worth pinning is the absence: no branch cut, no docs on
   * disk — and, from a feature session, that parking is the ONLY move the door
   * opens.
   */
  it('create_feature with draft: true parks the feature — brief in the row, repo untouched', async () => {
    const brief = 'Parked mid-intake: real, but not this week.'
    const out = await toolCreateFeature(ctx, session, {
      title: 'Fork door',
      oneLiner: 'branch-from prefilled from the parent feature',
      brief,
      draft: true,
    })

    expect(out).toEqual({
      id: expect.any(String),
      slug: 'fork-door',
      branch: 'feature/fork-door',
      status: 'draft',
    })
    const row = getFeatureRow(ctx, out.id)
    expect(row.status).toBe('draft')
    expect(row.brief).toBe(brief)

    expect((await simpleGit(repoPath).branchLocal()).all).not.toContain('feature/fork-door')
    expect(existsSync(join(repoPath, 'docs', 'features', 'fork-door'))).toBe(false)
  })

  it('create_feature parks a draft from a feature session, in that feature’s project', async () => {
    const feature = seedFeature(ctx, projectId, { slug: 'dark-mode' })
    const grill = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'chat',
      worktreePath: repoPath,
    })

    const out = await toolCreateFeature(ctx, grill, {
      title: 'Theme editor',
      oneLiner: 'let the human tune the palette',
      brief: 'Deferred out of the dark-mode grill — it is its own feature.',
      draft: true,
    })

    const row = getFeatureRow(ctx, out.id)
    expect(row.status).toBe('draft')
    // The project came from the session's own feature, not from a projectId it
    // does not have.
    expect(row.projectId).toBe(projectId)
    expect(row.brief).toContain('Deferred out of the dark-mode grill')
  })

  it('refuses a feature session anything but a draft, pointing at the orchestrator', async () => {
    const feature = seedFeature(ctx, projectId, { slug: 'dark-mode' })
    const grill = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'chat',
      worktreePath: repoPath,
    })

    const thrown = await toolCreateFeature(ctx, grill, {
      title: 'Theme editor',
      oneLiner: 'tune the palette',
    }).catch((e: unknown) => e)
    expect(thrown).toBeInstanceOf(GateError)
    expect((thrown as GateError).message).toMatch(/draft/i)
    expect((thrown as GateError).message).toMatch(/orchestrator/)
  })

  it('allows a chat session to park a draft', async () => {
    const feature = seedFeature(ctx, projectId, { slug: 'dark-mode' })
    const qa = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'chat',
      worktreePath: repoPath,
    })

    const created = await toolCreateFeature(ctx, qa, {
      title: 'Theme editor',
      oneLiner: 'tune the palette',
      draft: true,
    })
    expect(created.slug).toBe('theme-editor')
  })

  // --- get_project_context ---------------------------------------------------

  it('returns the charter in full, an index of the live ADRs, and a one-line feature index', async () => {
    write(repoPath, 'CONTEXT.md', '# Runcastle\n\n## Language\n\n**Seam**: an observable boundary.\n')
    write(repoPath, 'docs/adr/0001-bun-everywhere.md', '# ADR-0001\n\nWe use Bun, never npm.\n')
    write(
      repoPath,
      'docs/adr/0004-agile-toggle.md',
      '# ADR-0004\n\nStatus: superseded by ADR-0009\n\nWe had a mode toggle.\n',
    )
    write(repoPath, 'docs/adr/0009-no-modes.md', '# ADR-0009\n\nsupersedes: 0004\n')

    const shipped = seedFeature(ctx, projectId, {
      slug: 'laps',
      title: 'Laps',
      oneLiner: 'one trip round the pipeline',
    })
    setFeatureStatus(ctx, shipped.id, 'shipped')
    const inFlight = seedFeature(ctx, projectId, {
      slug: 'promotion-at-merge',
      title: 'Promotion at merge',
      oneLiner: 'this one-liner must not appear — it is not real yet',
    })
    storeTickets(ctx, inFlight.id, [
      { title: 'a', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: [], blockedBy: [] },
      { title: 'b', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: [], blockedBy: [] },
    ])

    const out = await toolGetProjectContext(ctx, session)

    expect(out.project.id).toBe(projectId)
    expect(out.charter).toContain('**Seam**: an observable boundary.')

    // The ADRs are an INDEX now, not the arguments themselves: across every real
    // project in this repo's data ZERO ADRs are superseded, so decision 13's
    // pruning never fires and "live ADRs in full" was 73% of an 80 KB payload.
    // Nothing is unreachable — indexing is not truncation, and `read_adr` cashes
    // the index in — so decision 16's no-ceiling rule still holds.
    const adrPaths = out.adrs.map((a) => a.relPath)
    expect(adrPaths).toEqual(['docs/adr/0001-bun-everywhere.md', 'docs/adr/0009-no-modes.md'])
    expect(out.adrs[0].title).toBe('ADR-0001')
    expect(out.adrs[0].bytes).toBeGreaterThan(0)
    expect(JSON.stringify(out)).not.toContain('We use Bun, never npm.')
    expect(out.adrsNote).toMatch(/read_adr/)

    expect(toolReadAdr(ctx, session, { relPath: 'docs/adr/0001-bun-everywhere.md' }).content).toContain(
      'We use Bun, never npm.',
    )
    // A bare filename is the same file — an agent echoing either spelling wins.
    expect(toolReadAdr(ctx, session, { relPath: '0001-bun-everywhere.md' }).content).toContain(
      'We use Bun, never npm.',
    )
    expect(() => toolReadAdr(ctx, session, { relPath: '../../CONTEXT.md' })).toThrow(
      InvalidInputError,
    )

    // Every line is `slug — title [state]`: the in-flight state carries what the
    // portfolio lookup is asked for (how many workers work, wait or need the human), and no line
    // carries a one-liner or a docs path — one note says where shipped docs live.
    expect(out.featureIndex).toEqual([
      'promotion-at-merge — Promotion at merge [in flight]',
      'laps — Laps [shipped]',
    ])
    expect(out.featureIndex.join('\n')).not.toContain('must not appear')
    expect(out.featureIndex.join('\n')).not.toContain('one trip round the pipeline')
    expect(out.featureIndex.join('\n')).not.toContain('docs/features/')
    expect(out.featureIndexNote).toContain('docs/features/<slug>/')
    expect(out.featureIndexNote).toContain('read_feature_brief')

    // The reading order: what the project is, then the charter, then the indexes.
    expect(Object.keys(out)).toEqual([
      'project',
      'baseBranches',
      'charter',
      'adrs',
      'adrsNote',
      'featureIndex',
      'featureIndexNote',
      'openEpics',
      'annotatedModels',
    ])
  })

  it('groups the index in flight, then drafts, then shipped most recently first', async () => {
    const olderShip = seedFeature(ctx, projectId, { slug: 'older-ship', title: 'Older ship' })
    setFeatureStatus(ctx, olderShip.id, 'shipped')
    seedFeature(ctx, projectId, { slug: 'parked', title: 'Parked', status: 'draft' })
    const newerShip = seedFeature(ctx, projectId, { slug: 'newer-ship', title: 'Newer ship' })
    setFeatureStatus(ctx, newerShip.id, 'shipped')
    const neverMarked = seedFeature(ctx, projectId, { slug: 'no-ship-event', title: 'No event' })
    setFeatureStatus(ctx, neverMarked.id, 'shipped')
    seedFeature(ctx, projectId, { slug: 'burning', title: 'Burning' })
    seedFeature(ctx, projectId, { slug: 'shelved', title: 'Shelved', status: 'archived' })
    // Ship order is the timeline's, not the feature rows' creation order.
    emit(ctx, newerShip.id, { type: 'feature.shipped', message: 'merged' })
    await new Promise((r) => setTimeout(r, 5))
    emit(ctx, olderShip.id, { type: 'feature.shipped', message: 'merged' })

    const out = await toolGetProjectContext(ctx, session)

    expect(out.featureIndex).toEqual([
      'burning — Burning [in flight]',
      'parked — Parked [draft]',
      'older-ship — Older ship [shipped]',
      'newer-ship — Newer ship [shipped]',
      'no-ship-event — No event [shipped]',
      '… 1 archived features not listed: search docs/features/*/brief.md on disk, or ' +
        'read_feature_brief({ slug }) if you know the slug.',
    ])
  })

  it('lists every in-flight feature and draft, but only the 50 most recently shipped', async () => {
    for (let i = 1; i <= 3; i++) seedFeature(ctx, projectId, { slug: `live-${i}`, title: `Live ${i}` })
    for (let i = 1; i <= 2; i++) {
      seedFeature(ctx, projectId, { slug: `draft-${i}`, title: `Draft ${i}`, status: 'draft' })
    }
    for (let i = 1; i <= 2; i++) {
      seedFeature(ctx, projectId, { slug: `gone-${i}`, title: `Gone ${i}`, status: 'archived' })
    }
    for (let i = 1; i <= FEATURE_INDEX_SHIPPED_CAP + 7; i++) {
      const shipped = seedFeature(ctx, projectId, { slug: `ship-${i}`, title: `Ship ${i}` })
      setFeatureStatus(ctx, shipped.id, 'shipped')
      emit(ctx, shipped.id, { type: 'feature.shipped', message: 'merged' })
    }

    const out = await toolGetProjectContext(ctx, session)

    const lines = out.featureIndex
    expect(lines.filter((l) => l.includes('[in flight'))).toHaveLength(3)
    expect(lines.filter((l) => l.endsWith('[draft]'))).toHaveLength(2)
    expect(lines.filter((l) => l.endsWith('[shipped]'))).toHaveLength(FEATURE_INDEX_SHIPPED_CAP)
    expect(lines.join('\n')).not.toContain('[archived]')
    expect(lines).toHaveLength(3 + 2 + FEATURE_INDEX_SHIPPED_CAP + 1)
    expect(lines.at(-1)).toBe(
      '… 7 older shipped and 2 archived features not listed: search docs/features/*/brief.md ' +
        'on disk, or read_feature_brief({ slug }) if you know the slug.',
    )
  })

  // --- read_feature_brief ----------------------------------------------------

  it('reads a shipped feature’s brief from brief.md in the session worktree', () => {
    const shipped = seedFeature(ctx, projectId, {
      slug: 'laps',
      title: 'Laps',
      oneLiner: 'one trip round the pipeline',
      brief: 'the stale copy in the database',
    })
    setFeatureStatus(ctx, shipped.id, 'shipped')
    write(repoPath, 'docs/features/laps/brief.md', '# Laps\n\nThe brief as it merged.\n')

    expect(toolReadFeatureBrief(ctx, session, { slug: 'laps' })).toEqual({
      slug: 'laps',
      title: 'Laps',
      oneLiner: 'one trip round the pipeline',
      status: 'shipped',
      brief: '# Laps\n\nThe brief as it merged.\n',
    })
  })

  it('reads an in-flight or draft feature’s brief from the database', () => {
    write(repoPath, 'docs/features/live/brief.md', 'a file that is not this branch’s truth')
    seedFeature(ctx, projectId, { slug: 'live', title: 'Live', brief: 'the brief in flight' })
    seedFeature(ctx, projectId, { slug: 'parked', status: 'draft', brief: 'a parked brief' })

    expect(toolReadFeatureBrief(ctx, session, { slug: 'live' }).brief).toBe('the brief in flight')
    expect(toolReadFeatureBrief(ctx, session, { slug: 'parked' }).brief).toBe('a parked brief')
  })

  it('omits the brief and says so when none was recorded; an unknown slug is not found', () => {
    const shipped = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    setFeatureStatus(ctx, shipped.id, 'shipped')

    const out = toolReadFeatureBrief(ctx, session, { slug: 'laps' })
    expect(out).not.toHaveProperty('brief')
    expect(out.note).toMatch(/no brief/i)
    expect(() => toolReadFeatureBrief(ctx, session, { slug: 'nope' })).toThrow(NotFoundError)
  })

  it('a repeat read sends the charter it already sent as unchanged, and trims the row and bases', async () => {
    write(repoPath, 'CONTEXT.md', '# Charter\n\nthe first version\n')

    const first = await toolGetProjectContext(ctx, session)
    expect(first.charter).toBe('# Charter\n\nthe first version\n')
    expect(Object.keys(first.project)).toEqual(['id', 'name', 'repoPath', 'sessionBranch'])
    expect(first.baseBranches).not.toHaveProperty('selectable')
    expect(first.baseBranches).toHaveProperty('detectedMain')

    const repeat = await toolGetProjectContext(ctx, session)
    expect(repeat.charter).toEqual({ unchanged: true, sha: expect.stringMatching(/^[0-9a-f]{64}$/) })

    // An edited charter comes whole again; `full` always resends everything.
    write(repoPath, 'CONTEXT.md', '# Charter\n\nthe second version\n')
    expect((await toolGetProjectContext(ctx, session)).charter).toContain('the second version')
    const full = await toolGetProjectContext(ctx, session, { full: true })
    expect(full.charter).toContain('the second version')
    expect(full.baseBranches).toHaveProperty('selectable')
    expect(full.project).toMatchObject({ id: projectId })
    expect(Object.keys(full.project).length).toBeGreaterThan(Object.keys(first.project).length)
  })

  it('reports an absent charter as absent, with no error', async () => {
    const out = await toolGetProjectContext(ctx, session)
    expect(out.charter).toBeUndefined()
    expect(out.adrs).toEqual([])
  })

  /**
   * Intake can only STATE the base it will cut from (decisions 1, 2, 7) if the
   * context says what that base is — so the payload carries the checkout's
   * branch, the bases a feature may fork off, and the main line to fall back on
   * suggesting.
   */
  it('reports the base a new feature would cut from: current, selectable, detected main', async () => {
    const g = simpleGit(repoPath)
    await g.raw(['branch', 'develop'])
    await g.checkout('develop')

    const out = await toolGetProjectContext(ctx, session, { full: true })

    expect(out.baseBranches.current).toBe('develop')
    expect(out.baseBranches.currentIsSelectable).toBe(true)
    expect(out.baseBranches.selectable).toEqual(expect.arrayContaining(['develop', 'main']))
    expect(out.baseBranches.detectedMain).toBe('main')
  })

  it('excludes talk branches from the selectable bases', async () => {
    const g = simpleGit(repoPath)
    await g.raw(['branch', 'feature/dark-mode'])

    const out = await toolGetProjectContext(ctx, session, { full: true })

    expect(out.baseBranches.selectable).not.toContain('feature/dark-mode')
  })

  /**
   * Mid test drive the checkout is parked on the feature's own talk branch, and
   * every silent substitution is wrong there — so the payload has to make the
   * "there is no default" case something the agent can SEE, not infer.
   */
  it('marks the checkout unselectable when it is parked on a feature branch', async () => {
    const g = simpleGit(repoPath)
    await g.raw(['branch', 'feature/dark-mode'])
    await g.checkout('feature/dark-mode')

    const out = await toolGetProjectContext(ctx, session, { full: true })

    expect(out.baseBranches.current).toBe('feature/dark-mode')
    expect(out.baseBranches.currentIsSelectable).toBe(false)
    // …and the suggestion to offer instead is right there.
    expect(out.baseBranches.detectedMain).toBe('main')
    expect(out.baseBranches.selectable).toContain('main')
  })

  it('marks the checkout unselectable when HEAD is detached, offering no sha as a base', async () => {
    const g = simpleGit(repoPath)
    const head = (await g.revparse(['HEAD'])).trim()
    await g.checkout(['--detach', head])

    const out = await toolGetProjectContext(ctx, session, { full: true })

    expect(out.baseBranches.current).toBe('')
    expect(out.baseBranches.currentIsSelectable).toBe(false)
    // A detached HEAD is no branch at all — the sha must not be offered as one.
    expect(out.baseBranches.selectable.join(' ')).not.toContain(head.slice(0, 7))
    expect(out.baseBranches.selectable).toContain('main')
  })

  // --- get_work_record -------------------------------------------------------

  it('returns facts only, by feature slug — never a ticket’s goal or acceptance criteria', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    const [ticket] = storeTickets(ctx, feature.id, [
      {
        title: 'Lap counter on features',
        goal: 'intent that decayed the moment the code landed',
        context: 'more decayed intent',
        acceptanceCriteria: ['the lap column exists'],
        seams: ['core pipeline functions', 'tRPC feature router'],
        blockedBy: [],
      },
    ])

    // The ship date lives on the timeline, not on the feature row.
    const shipped = emit(ctx, feature.id, { type: 'feature.shipped', message: 'merged to main' })

    const out = toolGetWorkRecord(ctx, session, { featureSlug: 'laps' })
    expect(out.features).toHaveLength(1)
    const [record] = out.features
    expect(record.slug).toBe('laps')
    expect(record.shippedAt).toBe(shipped.ts)
    expect(record.tickets).toEqual([
      {
        seq: ticket.seq,
        title: 'Lap counter on features',
        status: 'pending',
        seams: ['core pipeline functions', 'tRPC feature router'],
        commits: [],
      },
    ])
    const serialized = JSON.stringify(out)
    expect(serialized).not.toContain('decayed intent')
    expect(serialized).not.toContain('the lap column exists')
  })

  it('matches a seam as a case-insensitive substring, returning only the matching tickets', () => {
    const laps = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    storeTickets(ctx, laps.id, [
      {
        title: 'touches the router',
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: ['tRPC Feature Router'],
        blockedBy: [],
      },
      {
        title: 'touches the web shell',
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: ['features rail'],
        blockedBy: [],
      },
    ])
    const onboarding = seedFeature(ctx, projectId, { slug: 'onboarding', title: 'Onboarding' })
    storeTickets(ctx, onboarding.id, [
      {
        title: 'also the router',
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: ['the trpc router surface, project procedures'],
        blockedBy: [],
      },
    ])

    const out = toolGetWorkRecord(ctx, session, { seam: 'TRPC router' })
    expect(out.features.map((f) => f.slug)).toEqual(['onboarding'])

    const wider = toolGetWorkRecord(ctx, session, { seam: 'router' })
    expect(wider.features.map((f) => f.slug).sort()).toEqual(['laps', 'onboarding'])
    const lapsRecord = wider.features.find((f) => f.slug === 'laps')
    // only the tickets that matched — the web-shell one is not part of the answer
    expect(lapsRecord?.tickets.map((t) => t.title)).toEqual(['touches the router'])
  })

  it('serves a ticket’s digest, and omits the key on a ticket that has none', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    const [withDigest, without] = storeTickets(ctx, feature.id, [
      {
        title: 'Lap counter on features',
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: ['core pipeline functions'],
        blockedBy: [],
      },
      {
        title: 'never run a round',
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: ['core pipeline functions'],
        blockedBy: [],
      },
    ])
    const digest = 'Added the lap column.\n\nSurprise: the migration already half-existed.'
    updateTicket(ctx, withDigest.id, { status: 'done', commits: ['abc123'], digest })

    const [record] = toolGetWorkRecord(ctx, session, { featureSlug: 'laps' }).features
    const served = record.tickets.find((t) => t.seq === withDigest.seq)
    expect(served?.digest).toBe(digest)
    const bare = record.tickets.find((t) => t.seq === without.seq)
    expect(bare).not.toHaveProperty('digest')
  })

  it('lists seam-matched tickets as rows without digests', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    const [ticket] = storeTickets(ctx, feature.id, [
      {
        title: 'touches the router',
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: ['tRPC Feature Router'],
        blockedBy: [],
      },
    ])
    updateTicket(ctx, ticket.id, {
      status: 'failed',
      commits: ['abc123'],
      error: 'the router test timed out',
      digest: 'Rewired the router.',
    })

    const out = toolGetWorkRecord(ctx, session, { seam: 'router' })
    expect(out.features[0]?.slug).toBe('laps')
    expect(out.features[0]?.tickets).toEqual([
      {
        seq: ticket.seq,
        title: 'touches the router',
        status: 'failed',
        seams: ['tRPC Feature Router'],
        commits: ['abc123'],
        error: 'the router test timed out',
      },
    ])
    expect(JSON.stringify(out)).not.toContain('Rewired the router.')
  })

  it('returns one ticket with its digest for featureSlug + seq', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    const [first, second] = storeTickets(ctx, feature.id, [
      { title: 'one', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: [], blockedBy: [] },
      { title: 'two', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: [], blockedBy: [] },
    ])
    updateTicket(ctx, first.id, { status: 'done', digest: 'the first digest' })
    updateTicket(ctx, second.id, { status: 'done', digest: 'the second digest' })

    const out = toolGetWorkRecord(ctx, session, { featureSlug: 'laps', seq: second.seq })
    expect(out.features).toHaveLength(1)
    expect(out.features[0]?.tickets).toHaveLength(1)
    expect(out.features[0]?.tickets[0]).toMatchObject({ seq: second.seq, digest: 'the second digest' })

    expect(() => toolGetWorkRecord(ctx, session, { featureSlug: 'laps', seq: 99 })).toThrow(
      NotFoundError,
    )
    expect(() => toolGetWorkRecord(ctx, session, { seq: second.seq })).toThrow(InvalidInputError)
  })

  /** A worker row as a handback and a landing leave it. */
  function seedWorker(featureId: string, over: Partial<typeof workers.$inferInsert> = {}): void {
    const row = createSessionRow(ctx, { featureId, kind: 'worker', worktreePath: '/wt' })
    const now = Date.now()
    ctx.db
      .insert(workers)
      .values({
        id: row.id, featureId, projectId, label: 'Add laps', purpose: 'p', kind: 'on-its-own', model: 'm', runtime: 'claude-code',
        startedBy: 'lead', status: 'landed', engine: 'docker', featureBranch: 'feature/x', createdAt: now, updatedAt: now,
        ...over,
      })
      .run()
  }

  it('returns a feature’s workers by slug, and finds a worker by a file it changed or its assignment', () => {
    const built = seedFeature(ctx, projectId, { slug: 'built', title: 'Built' })
    seedWorker(built.id, {
      goal: 'count laps', doneWhen: 'the counter shows', handbackSummary: 'added the counter',
      handbackFiles: ['packages/server/src/laps.ts'], handbackCommits: ['abc1234'], tokens: 4200,
    })
    const old = seedFeature(ctx, projectId, { slug: 'old', title: 'Old' })
    storeTickets(ctx, old.id, [
      { title: 't', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: ['laps.ts seam'], blockedBy: [] },
    ])

    const [record] = toolGetWorkRecord(ctx, session, { featureSlug: 'built' }).features
    expect(record.tickets).toEqual([])
    expect(record.workers).toEqual([
      {
        label: 'Add laps', kind: 'on-its-own', goal: 'count laps', doneWhen: 'the counter shows', status: 'landed',
        summary: 'added the counter', filesChanged: ['packages/server/src/laps.ts'], commits: ['abc1234'], tokens: 4200,
      },
    ])
    expect(toolGetWorkRecord(ctx, session, { featureSlug: 'old' }).features[0]?.workers).toBeUndefined()

    const bySeam = toolGetWorkRecord(ctx, session, { seam: 'SERVER/SRC/LAPS' }).features
    expect(bySeam.map((f) => f.slug)).toEqual(['built'])
    expect(bySeam[0]?.workers?.[0]).not.toHaveProperty('summary')
    expect(toolGetWorkRecord(ctx, session, { seam: 'count laps' }).features.map((f) => f.slug)).toEqual(['built'])
    // The old ticket path is unchanged.
    expect(toolGetWorkRecord(ctx, session, { seam: 'laps.ts seam' }).features.map((f) => f.slug)).toEqual(['old'])
  })

  it('moves worker summaries out whole when the reply would cross the ceiling', () => {
    const built = seedFeature(ctx, projectId, { slug: 'built', title: 'Built' })
    for (let i = 0; i < 3; i++) {
      seedWorker(built.id, { label: `w${i}`, handbackSummary: 'x'.repeat(MCP_READ_CEILING_CHARS / 2) })
    }
    const out = toolGetWorkRecord(ctx, session, { featureSlug: 'built' })
    expect(serializedLength(out)).toBeLessThanOrEqual(MCP_READ_CEILING_CHARS)
    expect(out.features[0]?.workers?.some((w) => w.summaryNotInlined)).toBe(true)
    expect(out.features[0]?.workers).toHaveLength(3)
  })

  it('shows an index line’s workers instead of round and ticket counts', async () => {
    const f = seedFeature(ctx, projectId, { slug: 'busy', title: 'Busy' })
    storeTickets(ctx, f.id, [
      { title: 't', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: [], blockedBy: [] },
    ])
    seedWorker(f.id, { status: 'working' })
    seedWorker(f.id, { status: 'working' })
    seedWorker(f.id, { status: 'queued' })
    seedWorker(f.id, { status: 'stalled' })
    seedWorker(f.id, { status: 'landed' })
    const out = await toolGetProjectContext(ctx, session, { full: true })
    // As shown: no turn of them runs, so the two stored as working read idle (a-worker-never-shows-working-with-nothing-running decision 1).
    expect(out.featureIndex).toEqual(['busy — Busy [in flight: 1 queued, 1 stalled, 2 idle]'])
  })

  it('refuses seq sent with a seam but no featureSlug over MCP, instead of running a seam search', async () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    storeTickets(ctx, feature.id, [
      { title: 'one', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: ['server'], blockedBy: [] },
    ])
    markSessionLive(ctx, session.id)
    const app = new Hono()
    app.route('/mcp', mcpApp)

    const res = await app.request('/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'X-Runcastle-Session': session.id,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_work_record', arguments: { seam: 'server', seq: 1 } },
      }),
    })
    const body = (await res.json()) as { result?: { isError?: boolean; content?: { text: string }[] } }
    expect(body.result?.isError).toBe(true)
    expect(body.result?.content?.[0]?.text).toContain('seq only together with its featureSlug')
  })

  it('moves the oldest tickets’ digests out whole when the slug form would cross the ceiling', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    const digestChars = 8_000
    const stored = storeTickets(
      ctx,
      feature.id,
      Array.from({ length: 10 }, (_, i) => ({
        title: `ticket ${i + 1}`,
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: [],
        blockedBy: [],
      })),
    )
    for (const t of stored) {
      updateTicket(ctx, t.id, { status: 'done', digest: `#${t.seq} `.padEnd(digestChars, 'x') })
    }

    // Ten 8K digests are 80K; three moved out leaves ~57K with the rows.
    const out = toolGetWorkRecord(ctx, session, { featureSlug: 'laps' })

    expect(serializedLength(out)).toBeLessThanOrEqual(MCP_READ_CEILING_CHARS)
    const rows = out.features[0]?.tickets ?? []
    const moved = rows.filter((t) => t.digestNotInlined).map((t) => t.seq)
    const kept = rows.filter((t) => t.digest !== undefined).map((t) => t.seq)
    expect(moved).toEqual([1, 2, 3])
    expect(kept).toEqual([4, 5, 6, 7, 8, 9, 10])
    for (const t of rows) {
      if (t.digestNotInlined) expect(t).not.toHaveProperty('digest')
      else expect(t.digest).toHaveLength(digestChars)
    }
    expect(out.note).toContain('get_work_record({ featureSlug, seq })')
  })

  it('adds no note when every digest fits', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    const [ticket] = storeTickets(ctx, feature.id, [
      { title: 'one', goal: 'g', context: 'c', acceptanceCriteria: ['a'], seams: [], blockedBy: [] },
    ])
    updateTicket(ctx, ticket.id, { status: 'done', digest: 'small' })

    const out = toolGetWorkRecord(ctx, session, { featureSlug: 'laps' })
    expect(out).not.toHaveProperty('note')
    expect(out.features[0]?.tickets[0]).not.toHaveProperty('digestNotInlined')
  })

  // Decision 7: the run aggregate is the same digests re-concatenated, so it is
  // served to the UI only — returning it here would double the response with no
  // new information for an agent consumer.
  it('never serves a run’s digest aggregate — that one is the UI’s', () => {
    const feature = seedFeature(ctx, projectId, { slug: 'laps', title: 'Laps' })
    storeTickets(ctx, feature.id, [
      {
        title: 'Lap counter on features',
        goal: 'g',
        context: 'c',
        acceptanceCriteria: ['a'],
        seams: ['core pipeline functions'],
        blockedBy: [],
      },
    ])
    ctx.db
      .insert(runs)
      .values({
        id: newId('run'),
        featureId: feature.id,
        workflow: 'ticket-burner',
        status: 'succeeded',
        startedAt: 1,
        endedAt: 2,
        summary: '1 ticket burned',
        digest: '## 1 — Lap counter on features\n\nAdded the lap column.',
      })
      .run()

    const out = toolGetWorkRecord(ctx, session, { featureSlug: 'laps' })
    const [record] = out.features
    expect(record.runs).toEqual([
      { workflow: 'ticket-burner', status: 'succeeded', startedAt: 1, endedAt: 2, summary: '1 ticket burned' },
    ])
    expect(record.runs[0]).not.toHaveProperty('digest')
    expect(JSON.stringify(out)).not.toContain('Added the lap column')
  })

  it('needs at least one of featureSlug / seam', () => {
    expect(() => toolGetWorkRecord(ctx, session, {})).toThrow(InvalidInputError)
  })
})
