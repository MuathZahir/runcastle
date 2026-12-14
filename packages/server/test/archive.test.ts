import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppCtx } from '../src/db/types'
import { sessions } from '../src/db/schema'
import { newId } from '@runcastle/core'
import { scenarioDataDir } from '@runcastle/core/paths'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { emit, listAfter } from '../src/services/events'
import { archiveFeature, unarchiveFeature } from '../src/services/features'
import { getSessionRow } from '../src/launcher/sessions'
import { getFeatureRow } from '../src/services/repo'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'

/** A live session row for `featureId`, inserted directly (no PTY spawned). */
function seedLiveSession(ctx: AppCtx, featureId: string): string {
  const id = newId('sess')
  ctx.db
    .insert(sessions)
    .values({
      id,
      featureId,
      kind: 'chat',
      ccSessionId: null,
      transcriptPath: null,
      status: 'live',
      worktreePath: '/tmp/wt',
    })
    .run()
  return id
}

describe('feature archive / unarchive', () => {
  let ctx: AppCtx
  let projectId: string
  // Archive probes the feature's talk worktree under the data dir — pin it.
  let home: string
  let restoreDataDir: () => void

  beforeEach(async () => {
    home = tmpRepo()
    restoreDataDir = useDataDir(home)
    ctx = await makeTestCtx()
    projectId = seedProject(ctx).id
  })

  afterEach(() => {
    restoreDataDir()
    rmTemp(home)
  })

  it('archives from any phase, sets status=archived, and emits feature.archived', async () => {
    const f = seedFeature(ctx, projectId, { status: 'active' })

    const archived = await archiveFeature(ctx, f.id)

    expect(archived.status).toBe('archived')
    const events = listAfter(ctx, f.id, 0)
    expect(events.some((e) => e.type === 'feature.archived')).toBe(true)
  })

  it('keeps the feature’s scenario-data folder, so an unarchive finds it', async () => {
    const f = seedFeature(ctx, projectId, { status: 'active' })
    const dataDir = scenarioDataDir(f.id)
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(join(dataDir, 'copy.sql'), 'select 1;\n')

    await archiveFeature(ctx, f.id)

    expect(existsSync(join(dataDir, 'copy.sql'))).toBe(true)
  })

  it('ends a live session before archiving', async () => {
    const f = seedFeature(ctx, projectId, { status: 'active' })
    const sessionId = seedLiveSession(ctx, f.id)

    await archiveFeature(ctx, f.id)

    expect(getSessionRow(ctx, sessionId)?.status).toBe('ended')
    const events = listAfter(ctx, f.id, 0)
    expect(events.some((e) => e.type === 'session.ended')).toBe(true)
  })

  it('archives a shipped feature (any status except archived)', async () => {
    const f = seedFeature(ctx, projectId, { status: 'shipped' })
    expect((await archiveFeature(ctx, f.id)).status).toBe('archived')
  })

  it('refuses to archive an already-archived feature', async () => {
    const f = seedFeature(ctx, projectId, { status: 'archived' })
    await expect(archiveFeature(ctx, f.id)).rejects.toThrow(/already archived/)
  })

  it('unarchives a non-shipped feature back to active', () => {
    const f = seedFeature(ctx, projectId, { status: 'archived' })

    const restored = unarchiveFeature(ctx, f.id)

    expect(restored.status).toBe('active')
    expect(listAfter(ctx, f.id, 0).some((e) => e.type === 'feature.unarchived')).toBe(true)
  })

  it('archives a draft off up next, and brings it back to the backlog', async () => {
    const f = seedFeature(ctx, projectId, { slug: 'parked', status: 'draft', baseBranch: null, upNext: true })
    expect(await archiveFeature(ctx, f.id)).toMatchObject({ status: 'archived', upNext: false })
    expect(unarchiveFeature(ctx, f.id).status).toBe('draft')
    expect(getFeatureRow(ctx, f.id)).toMatchObject({ status: 'draft', upNext: false })
  })

  it('unarchives a feature whose merge landed back to shipped', () => {
    const f = seedFeature(ctx, projectId, { status: 'archived' })
    emit(ctx, f.id, { type: 'feature.shipped', message: 'merged to main' })
    expect(unarchiveFeature(ctx, f.id).status).toBe('shipped')
  })

  it('refuses to unarchive a feature that is not archived', () => {
    const f = seedFeature(ctx, projectId, { status: 'active' })
    expect(() => unarchiveFeature(ctx, f.id)).toThrow(/not archived/)
  })
})
