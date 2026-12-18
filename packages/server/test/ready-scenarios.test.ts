import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Feature, Project, SessionRow } from '@runcastle/core'
import { reviewSawDir, reviewShotPath } from '@runcastle/core/paths'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { features, readyDeclarations, workers } from '../src/db/schema'
import type { AppCtx } from '../src/db/types'
import { clearRuntimeCtx, setRuntimeCtx } from '../src/launcher/runtime'
import { createSessionRow, getSessionRow } from '../src/launcher/sessions'
import { featureContext, toolDeclareReady } from '../src/mcp/server'
import { listAfter } from '../src/services/events'
import { listDriveScenarios } from '../src/services/git'
import { reviewPackage, workerPass } from '../src/services/review-package'
import { appendSaw } from '../src/services/review-saw'
import { readThreadEvents } from '../src/threads/log'
import { useDataDir } from './helpers/data-dir'
import { makeTestCtx } from './helpers/db'
import { rmTemp, seedFeature, seedProject, tmpRepo } from './helpers/fixtures'
import { commitOn, initRepo } from './support/fake-workers'

/**
 * ready-hands-you-what-to-test: the ready call hands the human committed
 * scenarios, each with a line on what to check; the drive listing and the
 * review package read that list back, and a ready that waits on the human
 * posts the review package again at the end of the lead's chat.
 */

const DIR = '.runcastle/scenarios'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])

let restoreDataDir: () => void
let ctx: AppCtx
let repo: string
let project: Project
let feature: Feature
let lead: SessionRow

beforeEach(async () => {
  restoreDataDir = useDataDir(tmpRepo())
  ctx = await makeTestCtx()
  setRuntimeCtx(ctx)
  repo = initRepo('notes')
  mkdirSync(join(repo, DIR, 'notes'), { recursive: true })
  commitOn(repo, 'main', `${DIR}/smoke.ts`, '', 'a shared scenario')
  execFileSync('git', ['branch', '-f', 'feature/notes', 'main'], { cwd: repo })
  commitOn(repo, 'feature/notes', `${DIR}/notes/empty-note.ts`, '', 'empty note')
  commitOn(repo, 'feature/notes', `${DIR}/notes/note-with-a-table.ts`, '', 'note with a table')
  commitOn(repo, 'feature/notes', `${DIR}/notes/shared-note.ts`, '', 'shared note')
  project = seedProject(ctx, repo)
  feature = seedFeature(ctx, project.id, { slug: 'notes' })
  lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: repo })
})

afterEach(() => {
  clearRuntimeCtx()
  restoreDataDir()
  rmTemp(repo)
})

const SUMMARY = { got: 'Notes export as Markdown.', leftUndone: ['Tables export as plain text.'] }

const ready = (scenarios: { file: string; check: string }[], checksPassed?: boolean) =>
  toolDeclareReady(ctx, getSessionRow(ctx, lead.id)!, { scenarios, ...(checksPassed ? { checksPassed } : {}), summary: SUMMARY })

const declarations = () => ctx.db.select().from(readyDeclarations).where(eq(readyDeclarations.featureId, feature.id)).all()

/** A Review worker that handed back, with what its log says it ran. */
function finishedReview(): string {
  const now = Date.now()
  const id = createSessionRow(ctx, { featureId: feature.id, kind: 'worker', worktreePath: repo }).id
  ctx.db
    .insert(workers)
    .values({ id, featureId: feature.id, projectId: project.id, label: 'Review', purpose: 'Review', kind: 'review', reviewMode: 'drive', model: 'm', runtime: 'claude-code', startedBy: 'lead', status: 'handed-back', handbackSummary: 'All good', featureBranch: feature.branch, createdAt: now, updatedAt: now })
    .run()
  mkdirSync(reviewSawDir(id), { recursive: true })
  writeFileSync(reviewShotPath(id, 'shot-1.png'), PNG)
  appendSaw(id, { kind: 'scenario', at: 1, file: `${DIR}/smoke.ts`, name: 'Smoke', ok: true, entryUrl: '/' })
  appendSaw(id, { kind: 'shot', at: 2, caption: 'Smoke ran', image: 'shot-1.png', scenario: `${DIR}/smoke.ts` })
  appendSaw(id, { kind: 'scenario', at: 3, file: `${DIR}/notes/empty-note.ts`, name: 'Empty note', ok: true, entryUrl: '/n' })
  appendSaw(id, { kind: 'shot', at: 4, caption: 'Export is off', image: 'shot-1.png', scenario: `${DIR}/notes/empty-note.ts` })
  appendSaw(id, { kind: 'scenario', at: 5, file: `${DIR}/notes/shared-note.ts`, name: 'Shared note', ok: false, failure: { reason: 'exit', exitCode: 1, outputTail: '' } })
  appendSaw(id, { kind: 'shot', at: 6, caption: 'Settings', image: 'shot-1.png' })
  return id
}

const summariesInLeadChat = () => readThreadEvents(lead.id).filter((e) => e.type === 'feature_summary')

describe('declare_ready', () => {
  it('keeps the scenarios in the lead’s order, names the first, and waits on it', async () => {
    const out = await ready([
      { file: `${DIR}/notes/note-with-a-table.ts`, check: '  Export at A4:\n the table fits.  ' },
      // Given without the folder, as the lead may write it.
      { file: 'notes/empty-note.ts', check: 'Export is off, with a line saying why.' },
    ])
    expect(out.need?.why).toBe('Ready to test · Note with a table')
    expect(declarations()).toEqual([
      expect.objectContaining({
        scenario: 'Note with a table',
        scenarios: [
          { file: `${DIR}/notes/note-with-a-table.ts`, check: 'Export at A4: the table fits.' },
          { file: `${DIR}/notes/empty-note.ts`, check: 'Export is off, with a line saying why.' },
        ],
      }),
    ])
    expect(featureContext(ctx, { featureId: feature.id }).latestReady?.scenarios).toHaveLength(2)
    const [event] = listAfter(ctx, feature.id, 0).filter((e) => e.type === 'feature.ready_declared')
    expect(event?.message).toBe('ready for you · test drive ▸ Note with a table')
  })

  it('takes an empty list, waiting as plain Ready to test', async () => {
    expect((await ready([])).need?.why).toBe('Ready to test')
    expect(declarations()).toEqual([expect.objectContaining({ scenario: '', scenarios: [] })])
  })

  it('refuses a file the branch has not committed, naming what it holds', async () => {
    mkdirSync(join(repo, DIR, 'notes'), { recursive: true })
    writeFileSync(join(repo, DIR, 'notes', 'draft.ts'), '')
    await expect(ready([{ file: `${DIR}/notes/draft.ts`, check: 'x' }])).rejects.toThrow(/notes\/draft\.ts is not a scenario on feature\/notes: commit it first.*empty-note\.ts/)
    expect(declarations()).toEqual([])
  })

  it('refuses a file listed twice, a blank or long check, and more than six', async () => {
    const file = `${DIR}/notes/empty-note.ts`
    await expect(ready([{ file, check: 'a' }, { file, check: 'b' }])).rejects.toThrow(/listed twice/)
    await expect(ready([{ file, check: '   ' }])).rejects.toThrow(/needs a line on what to check/)
    await expect(ready([{ file, check: 'x'.repeat(161) }])).rejects.toThrow(/at most 160/)
    await expect(ready(Array.from({ length: 7 }, () => ({ file, check: 'x' })))).rejects.toThrow(/at most 6/)
    expect(declarations()).toEqual([])
  })

  it('ignores the scenarios at "Involve me in: Nothing", where nobody drives', async () => {
    ctx.db.update(features).set({ involvement: 'nothing' }).where(eq(features.id, feature.id)).run()
    await ready([{ file: `${DIR}/notes/not-committed.ts`, check: 'x' }])
    expect(declarations()).toEqual([expect.objectContaining({ scenario: '', scenarios: [] })])
  })
})

describe('the drive’s scenario listing', () => {
  it('joins the latest ready’s list: each handed scenario’s place and line', async () => {
    const before = await listDriveScenarios(ctx, project.id, feature.id)
    expect(before.handedAtReady).toBe(false)
    expect(before.scenarios.some((s) => s.handed)).toBe(false)

    await ready([
      { file: `${DIR}/smoke.ts`, check: 'The app opens.' },
      { file: `${DIR}/notes/shared-note.ts`, check: 'A guest can export it.' },
    ])
    const after = await listDriveScenarios(ctx, project.id, feature.id)
    expect(after.handedAtReady).toBe(true)
    expect(Object.fromEntries(after.scenarios.map((s) => [s.name, s.handed ?? null]))).toEqual({
      'Empty note': null,
      'Note with a table': null,
      'Shared note': { order: 1, check: 'A guest can export it.' },
      Smoke: { order: 0, check: 'The app opens.' },
    })
  })

  it('reads an empty list as handed, apart from a declaration made before lists', async () => {
    ctx.db.insert(readyDeclarations).values({ id: 'old', featureId: feature.id, runId: null, scenario: 'Checkout', createdAt: 1 }).run()
    expect((await listDriveScenarios(ctx, project.id, feature.id)).handedAtReady).toBe(false)
    await ready([])
    expect((await listDriveScenarios(ctx, project.id, feature.id)).handedAtReady).toBe(true)
  })
})

describe('the review package at ready', () => {
  it('lists the handed scenarios first in the lead’s order, then the rest the review ran, then Other checks', async () => {
    const reviewId = finishedReview()
    await ready([
      { file: `${DIR}/notes/shared-note.ts`, check: 'A guest can export it.' },
      { file: `${DIR}/notes/note-with-a-table.ts`, check: 'The table fits.' },
      { file: `${DIR}/notes/empty-note.ts`, check: 'Export is off.' },
    ])
    const w = ctx.db.select().from(workers).where(eq(workers.id, reviewId)).get()!
    const pack = await reviewPackage(ctx, workerPass(w), feature, repo)
    expect(pack.groups.map((g) => ({ name: g.name, file: g.file, check: g.check, shots: g.shots.length, failure: g.failure }))).toEqual([
      { name: 'Shared note', file: `${DIR}/notes/shared-note.ts`, check: 'A guest can export it.', shots: 0, failure: 'it exited 1' },
      // Never run by the review: its row, with no pictures.
      { name: 'Note with a table', file: `${DIR}/notes/note-with-a-table.ts`, check: 'The table fits.', shots: 0, failure: undefined },
      { name: 'Empty note', file: `${DIR}/notes/empty-note.ts`, check: 'Export is off.', shots: 1, failure: undefined },
      { name: 'Smoke', file: `${DIR}/smoke.ts`, check: undefined, shots: 1, failure: undefined },
      { name: 'Other checks', file: undefined, check: undefined, shots: 1, failure: undefined },
    ])
  })

  it('keeps the review’s own order when nothing was handed', async () => {
    const reviewId = finishedReview()
    const w = ctx.db.select().from(workers).where(eq(workers.id, reviewId)).get()!
    const pack = await reviewPackage(ctx, workerPass(w), feature, repo)
    expect(pack.groups.map((g) => g.name)).toEqual(['Smoke', 'Empty note', 'Shared note', 'Other checks'])
    expect(pack.groups.every((g) => g.check === undefined)).toBe(true)
  })
})

describe('the summary at ready', () => {
  const BRIEF = [
    '## Decisions',
    '',
    '### 1. Asked',
    '**Decision:** the human chose it',
    '',
    '### 2. One file per note',
    '**Decision:** one file each',
    '**Decided without you.**',
    '**Worth knowing:** One file per note, not one archive; a big export is many files.',
    '',
    '### 3. Blue button',
    '**Decided without you.**',
  ].join('\n')

  it('stores the summary composed from the call and the branch’s brief on the declaration', async () => {
    mkdirSync(join(repo, 'docs/features/notes'), { recursive: true })
    commitOn(repo, 'feature/notes', 'docs/features/notes/brief.md', BRIEF, 'brief')
    await ready([])
    const summary = {
      got: 'Notes export as Markdown.',
      worthKnowing: [{ n: 2, title: 'One file per note', line: 'One file per note, not one archive; a big export is many files.' }],
      otherDecisions: [{ n: 3, title: 'Blue button' }],
      leftUndone: ['Tables export as plain text.'],
    }
    expect(declarations()[0]?.summary).toEqual(summary)
    expect(summariesInLeadChat()).toEqual([expect.objectContaining({ summary, featureId: feature.id })])
    expect(summariesInLeadChat()[0]).not.toHaveProperty('ticketId')
  })

  it('posts the summary with the newest review’s package each time the feature waits on the human, and no repost of the package', async () => {
    const reviewId = finishedReview()
    await ready([])
    await ready([{ file: `${DIR}/notes/empty-note.ts`, check: 'Export is off.' }])
    expect(summariesInLeadChat()).toEqual([
      expect.objectContaining({ ticketId: reviewId, featureId: feature.id }),
      expect.objectContaining({ ticketId: reviewId, featureId: feature.id }),
    ])
    expect(readThreadEvents(lead.id).some((e) => e.type === 'review_package')).toBe(false)
    expect(listAfter(ctx, feature.id, 0).filter((e) => e.type === 'feature.summary_posted')).toHaveLength(2)
  })

  it('refuses a blank "what you got"', async () => {
    await expect(toolDeclareReady(ctx, getSessionRow(ctx, lead.id)!, { scenarios: [], summary: { got: '  ', leftUndone: [] } })).rejects.toThrow(/summary\.got/)
    expect(declarations()).toEqual([])
  })
})
