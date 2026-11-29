import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Feature, SessionRow } from '@runcastle/core'
import { sessionDir, worktreeDir } from '@runcastle/core/paths'
import { simpleGit } from 'simple-git'
import type { SimpleGit } from 'simple-git'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { GateError } from '../src/errors'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, getSessionRow, markSessionLive } from '../src/launcher/sessions'
import { toolAddToBrief, toolStartFeature, toolTakeFeature } from '../src/mcp/orchestrator-tools'
import { toolsForAudience } from '../src/mcp/server'
import { EPIC_JOINED, joinEpic } from '../src/services/epic-take'
import { listAfter } from '../src/services/events'
import { __resetTestDriveState, createFeatureBranch } from '../src/services/git'
import { openProject } from '../src/services/projects'
import { getFeatureRow } from '../src/services/repo'
import { writeEpicName } from '../src/threads/epic-name'
import { appendThreadEvent, readThreadEvents } from '../src/threads/log'
import { createCallerFactory } from '../src/trpc/context'
import { appRouter } from '../src/trpc/router'
import { withTempDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, tmpRepo } from './helpers/fixtures'

/**
 * `an-epic-can-take-a-feature-that-has-no-epic`: an open epic takes a feature
 * that belongs to no epic, by its `take_feature` or the human's "Move to an
 * epic" (decision 5), through one path (`joinEpic`). Only a feature with no
 * epic (1), a draft or one in progress (8); a draft is then the epic's in full
 * (3), a started one keeps its base branch (4); each take emits (6).
 */
describe('an epic takes a feature that has no epic', () => {
  let ctx: AppCtx
  let repoPath: string
  let g: SimpleGit
  let projectId: string
  let restoreDataDir: () => void
  const cleanup: string[] = []

  beforeEach(async () => {
    __resetTestDriveState()
    restoreDataDir = withTempDataDir()
    ctx = await makeTestCtx()
    repoPath = tmpRepo()
    g = simpleGit(repoPath)
    await g.init(['-b', 'main'])
    await g.addConfig('user.email', 'test@runcastle.dev')
    await g.addConfig('user.name', 'Runcastle Test')
    await g.addConfig('core.autocrlf', 'false')
    writeFileSync(join(repoPath, 'README.md'), 'base\n')
    await g.add(['README.md'])
    await g.commit('initial commit')
    projectId = (await openProject(ctx, repoPath)).id
    setRuntimeCtx(ctx)
  })

  afterEach(() => {
    __resetTestDriveState()
    clearRuntimeCtx()
    for (const d of cleanup.splice(0)) rmSync(d, { recursive: true, force: true })
    restoreDataDir()
    rmTemp(repoPath)
  })

  /** A live orchestrator chat, named so it is an open epic. */
  function epic(name: string): SessionRow {
    const row = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: repoPath })
    markSessionLive(ctx, row.id, { ccSessionId: `cc-${row.id}` })
    appendThreadEvent(row.id, { type: 'prompt', id: `p-${row.id}`, text: `work for ${name}`, source: 'human' })
    writeEpicName(row.id, name)
    return getSessionRow(ctx, row.id) as SessionRow
  }

  function draft(slug: string, overrides: Partial<Feature> = {}): Feature {
    cleanup.push(worktreeDir(projectId, slug))
    return seedFeature(ctx, projectId, { slug, status: 'draft', baseBranch: null, chatId: null, ...overrides })
  }

  async function refusal(call: () => unknown): Promise<string> {
    try {
      await call()
    } catch (e) {
      expect(e).toBeInstanceOf(GateError)
      return (e as GateError).message
    }
    throw new Error('expected a refusal')
  }

  it('is offered to the orchestrator only', () => {
    expect(toolsForAudience('project')).toContain('take_feature')
    expect(toolsForAudience('chat')).not.toContain('take_feature')
  })

  it('takes a draft, which is then the epic’s in full and is cut from the epic’s branch', async () => {
    const session = epic('Pre-Launch Polish')
    const f = draft('parked')

    expect(await refusal(() => toolAddToBrief(ctx, session, { slug: 'parked', text: 'x' }))).toMatch(/take_feature/)
    expect(toolTakeFeature(ctx, session, { slug: 'parked' })).toEqual({ slug: 'parked', status: 'draft', baseBranch: null })

    expect(getFeatureRow(ctx, f.id).chatId).toBe(session.id)
    const joined = listAfter(ctx, f.id).find((e) => e.type === EPIC_JOINED)
    expect(joined?.message).toBe('parked joined the epic "Pre-Launch Polish"')
    expect(joined?.data).toMatchObject({ chatId: session.id, by: 'orchestrator', actor: 'orchestrator' })
    expect(readThreadEvents(session.id).some((e) => e.type === 'feature_acted' && e.action === 'taken')).toBe(true)

    toolAddToBrief(ctx, session, { slug: 'parked', text: 'more from the human' })
    const out = await toolStartFeature(ctx, session, { slug: 'parked', baseBranch: 'main' }, { spawn: false })
    cleanup.push(sessionDir(out.sessionId))
    expect(out.baseBranch).toBe(getSessionRow(ctx, session.id)?.epicBranch)
    expect(out.baseBranch).toMatch(/^epic\//)
  })

  it('takes a started feature, which keeps its base branch', async () => {
    const session = epic('Pre-Launch Polish')
    const f = seedFeature(ctx, projectId, { slug: 'going', chatId: null, baseBranch: 'main' })
    await createFeatureBranch({ id: projectId, name: 't', repoPath }, 'going', 'main')
    cleanup.push(worktreeDir(projectId, 'going'))

    expect(toolTakeFeature(ctx, session, { slug: 'going' })).toEqual({ slug: 'going', status: 'active', baseBranch: 'main' })
    expect(getFeatureRow(ctx, f.id)).toMatchObject({ chatId: session.id, baseBranch: 'main', branch: 'feature/going' })
  })

  it('refuses a feature of another epic, naming it, and changes nothing', async () => {
    const other = epic('Billing')
    const session = epic('Pre-Launch Polish')
    const f = draft('theirs', { chatId: other.id })
    expect(await refusal(() => toolTakeFeature(ctx, session, { slug: 'theirs' }))).toMatch(
      /belongs to the epic "Billing".*between epics is the human’s own act/,
    )
    expect(getFeatureRow(ctx, f.id).chatId).toBe(other.id)
    expect(listAfter(ctx, f.id).some((e) => e.type === EPIC_JOINED)).toBe(false)
  })

  it('refuses its own feature, and a merged or archived one', async () => {
    const session = epic('Pre-Launch Polish')
    draft('mine', { chatId: session.id })
    seedFeature(ctx, projectId, { slug: 'built', status: 'shipped', chatId: null })
    seedFeature(ctx, projectId, { slug: 'shelved', status: 'archived', chatId: null })
    expect(await refusal(() => toolTakeFeature(ctx, session, { slug: 'mine' }))).toMatch(/already one of this epic's/)
    expect(await refusal(() => toolTakeFeature(ctx, session, { slug: 'built' }))).toMatch(/is merged/)
    expect(await refusal(() => toolTakeFeature(ctx, session, { slug: 'shelved' }))).toMatch(/is archived/)
  })

  it('refuses a chat that is not an open epic yet', async () => {
    const row = createSessionRow(ctx, { projectId, kind: 'project', worktreePath: repoPath })
    markSessionLive(ctx, row.id, { ccSessionId: `cc-${row.id}` })
    const routing = getSessionRow(ctx, row.id) as SessionRow
    const f = draft('parked')
    expect(await refusal(() => toolTakeFeature(ctx, routing, { slug: 'parked' }))).toMatch(/not an open epic/)
    expect(getFeatureRow(ctx, f.id).chatId).toBeNull()
  })

  it('moves a feature by hand through the same path, saying the human did it', async () => {
    const session = epic('Pre-Launch Polish')
    const f = draft('parked')
    const caller = createCallerFactory(appRouter)(ctx)
    expect(await caller.feature.moveToEpic({ featureId: f.id, chatId: session.id })).toEqual({
      featureId: f.id,
      chatId: session.id,
      epicName: 'Pre-Launch Polish',
    })
    expect(getFeatureRow(ctx, f.id).chatId).toBe(session.id)
    const joined = listAfter(ctx, f.id).find((e) => e.type === EPIC_JOINED)
    expect(joined?.data).toMatchObject({ by: 'human' })
    expect((joined?.data as Record<string, unknown>).actor).toBeUndefined()
    // The human's move does not wake or write to the epic's chat (decision 9).
    expect(readThreadEvents(session.id).some((e) => e.type === 'feature_acted')).toBe(false)
    expect(() => joinEpic(ctx, f.id, session.id, 'human')).toThrow(/already one of this epic's/)
  })
})
