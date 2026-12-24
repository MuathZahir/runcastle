import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { foldThread, RuncastleConfig, type ThreadEvent } from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/sql-js'
import { simpleGit } from 'simple-git'
import initSqlJs from 'sql.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { designs, features, readyDeclarations, reviewFindings, schema, sessions, tickets, workers } from '../src/db/schema'
import { runMigrations } from '../src/db/migrate'
import type { AppCtx, Db } from '../src/db/types'
import { openProject } from '../src/services/projects'
import { resolveBun } from './helpers/bun'
import { rmTemp } from './helpers/fixtures'

/**
 * Runcastle's dogfood scenario, `.runcastle/scenarios/review/feature-at-review.ts`,
 * run the way the scenario runner (`bun {file}`) runs it: a bun child at the
 * repo root, env in, `ENTRY_URL=` out. The suite runs under node, which cannot
 * open `bun:sqlite`, so the drive's db file is written and read back here with
 * sql.js, and the child is the only bun in the picture.
 */

const BUN = resolveBun()
const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..')
const SCENARIO = join('.runcastle', 'scenarios', 'review', 'feature-at-review.ts')

/** The child's env: nothing runcastle inherited, plus what a drive would hand it. */
function scenarioEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('RUNCASTLE_')) env[key] = value
  }
  return {
    ...env,
    RUNCASTLE_MIGRATIONS_DIR: join(REPO_ROOT, 'packages', 'server', 'drizzle'),
    ...extra,
  }
}

function runScenario(extra: Record<string, string>, scenario = SCENARIO): { status: number | null; stdout: string; stderr: string } {
  const out = spawnSync(BUN as string, [scenario], {
    cwd: REPO_ROOT,
    env: scenarioEnv(extra),
    encoding: 'utf8',
    timeout: 60_000,
  })
  return { status: out.status, stdout: out.stdout, stderr: out.stderr }
}

async function openDbFile(path: string): Promise<{ ctx: AppCtx; save: () => void }> {
  const SQL = await initSqlJs()
  let sqlite: InstanceType<typeof SQL.Database>
  try {
    sqlite = new SQL.Database(readFileSync(path))
  } catch {
    sqlite = new SQL.Database()
  }
  const db = drizzle(sqlite, { schema }) as unknown as Db
  return {
    ctx: { db, config: RuncastleConfig.parse({}) },
    save: () => writeFileSync(path, Buffer.from(sqlite.export())),
  }
}

describe.skipIf(!BUN)('dogfood scenario: Feature at review', () => {
  let root: string
  let dataDir: string
  let repoPath: string
  let projectId: string

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'rc-scenario-'))
    dataDir = join(root, `.runcastle-drive-test-${Math.random().toString(16).slice(2, 8)}`)
    mkdirSync(dataDir)
    repoPath = join(root, 'runcastle-demo')
    mkdirSync(repoPath)
    const g = simpleGit(repoPath)
    await g.init(['-b', 'main'])
    await g.addConfig('user.email', 'test@runcastle.dev')
    await g.addConfig('user.name', 'Runcastle Test')
    await g.addConfig('core.autocrlf', 'false')
    writeFileSync(join(repoPath, 'README.md'), 'base\n')
    await g.add(['README.md'])
    await g.commit('initial commit')

    const { ctx, save } = await openDbFile(join(dataDir, 'runcastle.db'))
    runMigrations(ctx.db)
    projectId = (await openProject(ctx, repoPath)).id
    save()
  })

  afterEach(() => rmTemp(root))

  it('seeds a feature declared ready, whose Review worker handed back with findings and a package, and prints its page', async () => {
    const out = runScenario({
      RUNCASTLE_DATA_DIR: dataDir,
      RUNCASTLE_SCENARIO_RUN: 'abc123',
    })
    expect(out.stderr).not.toMatch(/\[feature-at-review\]/)
    expect(out.status).toBe(0)

    const entries = out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))
    expect(entries).toEqual([`ENTRY_URL=/p/${projectId}/f/scenario-feature-abc123`])

    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const feature = ctx.db.select().from(features).where(eq(features.slug, 'scenario-feature-abc123')).get()
    expect(feature).toMatchObject({ projectId, status: 'active' })
    expect(ctx.db.select().from(tickets).where(eq(tickets.featureId, feature!.id)).all()).toEqual([])
    const [review] = ctx.db.select().from(workers).where(eq(workers.featureId, feature!.id)).all()
    expect(review).toMatchObject({ kind: 'review', label: 'Review', status: 'handed-back', reviewMode: 'drive' })
    expect(review!.handbackSummary).toMatch(/^Drive review: /)
    const found = ctx.db.select().from(reviewFindings).where(eq(reviewFindings.featureId, feature!.id)).all()
    expect(found.map((f) => [f.kind, f.reviewWorkerId, f.reviewTicketId])).toEqual([
      ['defect', review!.id, null],
      ['observation', review!.id, null],
    ])
    expect(readFileSync(join(dataDir, 'reviews', review!.id, 'saw', 'saw.jsonl'), 'utf8')).toContain('"kind":"shot"')
    const lead = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all().find((s) => s.kind === 'chat')!
    const leadLog = readFileSync(join(dataDir, 'sessions', lead.id, 'thread.jsonl'), 'utf8')
    expect(leadLog).toContain(`"reviewPackage":{"workerId":"${review!.id}","label":"Review"}`)
    const declared = ctx.db.select().from(readyDeclarations).where(eq(readyDeclarations.featureId, feature!.id)).all()
    expect(declared).toEqual([expect.objectContaining({ scenario: '', scenarios: [] })])

    const branches = await simpleGit(repoPath).branchLocal()
    expect(branches.all).toContain('feature/scenario-feature-abc123')
  })

  // `.runcastle/scenarios/workers/feature-with-workers.ts` (interactive-workers): the drive lands on its page.
  it('seeds a feature with a lead chat, a worker in every status and an old side chat, and prints its page', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'abc123' },
      join('.runcastle', 'scenarios', 'workers', 'feature-with-workers.ts'),
    )
    expect(out.stderr).not.toMatch(/\[feature-with-workers\]/)
    expect(out.status).toBe(0)
    expect(out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))).toEqual([
      `ENTRY_URL=/p/${projectId}/f/workers-feature-abc123`,
    ])

    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const feature = ctx.db.select().from(features).where(eq(features.slug, 'workers-feature-abc123')).get()
    const rows = ctx.db.select().from(workers).where(eq(workers.featureId, feature!.id)).all()
    expect(rows.map((w) => w.status).sort()).toEqual(
      ['dropped', 'failed', 'handed-back', 'landed', 'needs-you', 'needs-you', 'working', 'working', 'working'],
    )
    expect(rows.filter((w) => w.handbackSummary).length).toBe(3)
    const kinds = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all().map((s) => s.kind)
    expect(kinds.filter((k) => k === 'chat')).toHaveLength(1)
    expect(kinds.filter((k) => k === 'side')).toHaveLength(1)
    expect(kinds.filter((k) => k === 'worker')).toHaveLength(rows.length)
    // The lead's chat folds its worker starts into one card per turn (calmer-worker-chats decision 6).
    const lead = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all().find((s) => s.kind === 'chat')!
    const leadLog = readFileSync(join(dataDir, 'sessions', lead.id, 'thread.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as ThreadEvent)
    const cards = foldThread(leadLog).items.flatMap((x) => (x.kind === 'workers_card' ? [x.rows.length] : []))
    expect(cards).toEqual([rows.length - 1, 1])
  })

  // `.runcastle/scenarios/workers/lead-replied-workers-at-work.ts` (calmer-worker-chats decision 13): nobody waits on the human.
  it('seeds a lead that replied while its workers are only at work, and prints its page', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'abc123' },
      join('.runcastle', 'scenarios', 'workers', 'lead-replied-workers-at-work.ts'),
    )
    expect(out.stderr).not.toMatch(/\[feature-with-workers\]/)
    expect(out.status).toBe(0)
    expect(out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))).toEqual([
      `ENTRY_URL=/p/${projectId}/f/workers-at-work-abc123`,
    ])

    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const feature = ctx.db.select().from(features).where(eq(features.slug, 'workers-at-work-abc123')).get()
    const rows = ctx.db.select().from(workers).where(eq(workers.featureId, feature!.id)).all()
    expect(rows.map((w) => w.status).sort()).toEqual(['working', 'working', 'working'])
    const kinds = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all().map((s) => s.kind)
    expect(kinds.filter((k) => k === 'side')).toHaveLength(0)
    // The lead's last turn is a plain reply with no handback after it: the quiet "replied" state.
    const lead = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all().find((s) => s.kind === 'chat')!
    const leadLog = readFileSync(join(dataDir, 'sessions', lead.id, 'thread.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as ThreadEvent)
    expect(leadLog.at(-1)).toMatchObject({ type: 'turn_ended', reason: 'end_turn' })
    expect(leadLog.some((e) => e.type === 'prompt' && e.source === 'runcastle')).toBe(false)
  })

  // `.runcastle/scenarios/workers/feature-held-by-the-usage-limit.ts` (a-calmer-sidebar-again): the lead and its worker wait for the limit.
  it('seeds a feature whose lead and worker the usage limit holds, and prints its page', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'abc123' },
      join('.runcastle', 'scenarios', 'workers', 'feature-held-by-the-usage-limit.ts'),
    )
    expect(out.stderr).not.toMatch(/\[feature-held-by-the-usage-limit\]/)
    expect(out.status).toBe(0)
    expect(out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))).toEqual([
      `ENTRY_URL=/p/${projectId}/f/held-by-the-limit-abc123`,
    ])

    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const feature = ctx.db.select().from(features).where(eq(features.slug, 'held-by-the-limit-abc123')).get()
    const rows = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all()
    expect(rows.map((s) => s.kind).sort()).toEqual(['chat', 'worker'])
    for (const row of rows) expect(row.limitWakeAt).toBeGreaterThan(Date.now())
  })

  // `.runcastle/scenarios/chat/words-between-work.ts` (every-word-the-agent-writes-stays-in-view): a project chat to read.
  it('seeds a project chat whose turns have words between their work, and prints its page', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'abc123' },
      join('.runcastle', 'scenarios', 'chat', 'words-between-work.ts'),
    )
    expect(out.stderr).not.toMatch(/\[words-between-work\]/)
    expect(out.status).toBe(0)
    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const chat = ctx.db.select().from(sessions).where(eq(sessions.projectId, projectId)).all().find((s) => s.kind === 'project')!
    expect(out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))).toEqual([`ENTRY_URL=/p/${projectId}/chat?thread=${chat.id}`])

    const log = readFileSync(join(dataDir, 'sessions', chat.id, 'thread.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as ThreadEvent)
    const view = foldThread(log)
    expect(view.items.map((x) => x.kind)).toEqual([
      'user', 'work', 'agent', 'work', 'agent', 'work', 'agent', 'work', 'agent', 'shown', 'agent', 'changes',
      'user', 'agent',
      'user', 'agent', 'work', 'agent', 'work', 'agent', 'work', 'agent', 'work', 'agent', 'work', 'agent', 'changes',
    ])
    const shown = view.items.find((x) => x.kind === 'shown')
    const file = shown?.kind === 'shown' ? shown.files[0] : undefined
    expect(readFileSync(join(dataDir, 'sessions', chat.id, 'shown', file!.src.split('/').pop()!), 'utf8')).toContain('<svg')
  })

  // `.runcastle/scenarios/chat/progress-updates.ts` (the-agent-s-progress-updates-stay-in-view).
  it('seeds a chat whose progress updates read as words and whose reasoning stays folded, and prints its page', async () => {
    const out = runScenario({ RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'abc123' }, join('.runcastle', 'scenarios', 'chat', 'progress-updates.ts'))
    expect(out.stderr).not.toMatch(/\[progress-updates\]/)
    expect(out.status).toBe(0)
    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const chat = ctx.db.select().from(sessions).where(eq(sessions.projectId, projectId)).all().find((s) => s.kind === 'project')!
    expect(out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))).toEqual([`ENTRY_URL=/p/${projectId}/chat?thread=${chat.id}`])
    const log = readFileSync(join(dataDir, 'sessions', chat.id, 'thread.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as ThreadEvent)
    const view = foldThread(log)
    expect(view.items.map((x) => (x.kind === 'work' ? `work: ${x.steps.map((s) => s.kind).join(' ')}` : x.kind))).toEqual([
      'user', 'agent', 'work: tools thought', 'agent', 'work: tools thought', 'agent', 'work: tools', 'agent', 'changes',
      'user', 'agent', 'work: tools', 'agent', 'work: tools', 'agent', 'changes',
    ])
    expect(view.items.find((x) => x.kind === 'agent' && x.text.includes('One thing is yours'))).toBeDefined()
  })

  // `.runcastle/scenarios/workers/feature-with-drive-workers.ts` (drive-chats-become-workers): the drive lands on its page.
  it('seeds a feature with its drive workers and an old drive chat, the project’s own Scenarios worker, and prints its page', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'abc123' },
      join('.runcastle', 'scenarios', 'workers', 'feature-with-drive-workers.ts'),
    )
    expect(out.stderr).not.toMatch(/\[feature-with-drive-workers\]/)
    expect(out.status).toBe(0)
    expect(out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))).toEqual([
      `ENTRY_URL=/p/${projectId}/f/drive-workers-feature-abc123`,
    ])

    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const feature = ctx.db.select().from(features).where(eq(features.slug, 'drive-workers-feature-abc123')).get()
    const rows = ctx.db.select().from(workers).where(eq(workers.projectId, projectId)).all()
    const owned = (w: (typeof rows)[number]) => [w.featureId === feature!.id ? 'feature' : w.featureId === null ? 'project' : 'other', w.kind, w.status, w.featureBranch]
    expect(rows.map(owned).sort()).toEqual(
      [
        ['feature', 'fix-drive', 'handed-back', feature!.branch],
        ['feature', 'on-its-own', 'working', feature!.branch],
        ['feature', 'scenario', 'needs-you', feature!.branch],
        ['project', 'scenario', 'handed-back', 'main'],
      ].sort(),
    )
    const fix = rows.find((w) => w.kind === 'fix-drive')!
    expect(fix.handbackFiles).toEqual(['.runcastle/drive-setup.sh'])
    const kinds = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all().map((s) => s.kind)
    expect(kinds.filter((k) => k === 'drive-fix')).toHaveLength(1)
    const lead = ctx.db.select().from(sessions).where(eq(sessions.featureId, feature!.id)).all().find((s) => s.kind === 'chat')!
    const leadLog = readFileSync(join(dataDir, 'sessions', lead.id, 'thread.jsonl'), 'utf8')
    expect(leadLog).toContain('"held":true')
    expect(leadLog).toContain(`"branch":"${feature!.branch}"`)
  })

  // `.runcastle/scenarios/designs/feature-with-designs-waiting.ts` (agents-see-the-tweaks-you-picked).
  it('seeds a feature with three waiting designs and a recorded design server command, and prints its page', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'abc123' },
      join('.runcastle', 'scenarios', 'designs', 'feature-with-designs-waiting.ts'),
    )
    expect(out.stderr).not.toMatch(/\[feature-with-designs-waiting\]/)
    expect(out.status).toBe(0)
    expect(out.stdout.split(/\r?\n/).filter((l) => l.startsWith('ENTRY_URL='))).toEqual([
      `ENTRY_URL=/p/${projectId}/f/designs-waiting-abc123`,
    ])

    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const feature = ctx.db.select().from(features).where(eq(features.slug, 'designs-waiting-abc123')).get()
    const rows = ctx.db.select().from(designs).where(eq(designs.featureId, feature!.id)).all()
    expect(rows.map((d) => [d.title, d.path, d.state]).sort()).toEqual([
      ['Invoice list', '/preview/invoice-list.html', 'waiting'],
      ['Profile', '/preview/profile.html', 'waiting'],
      ['Settings', '/preview/settings.html', 'waiting'],
    ])
    const tree = join(dataDir, 'worktrees', projectId, feature!.slug)
    const recorded = JSON.parse(readFileSync(join(tree, '.runcastle', 'design.json'), 'utf8')) as { command: string }
    expect(recorded.command).toContain('$RUNCASTLE_DESIGN_PORT')
    expect(readFileSync(join(tree, 'preview', 'invoice-list.html'), 'utf8')).toContain('runcastle-design-report')
    expect(readFileSync(join(tree, 'preview', 'settings.html'), 'utf8')).not.toContain('runcastle-design-report')
  })

  // `.runcastle/scenarios/designs/slow-design-server.ts` (the-design-tab-shows-it-is-loading).
  it('seeds a feature whose one design is served late, by a server that starts late', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'def456' },
      join('.runcastle', 'scenarios', 'designs', 'slow-design-server.ts'),
    )
    expect(out.stderr).not.toMatch(/\[slow-design-server\]/)
    expect(out.status).toBe(0)
    expect(out.stdout).toContain(`ENTRY_URL=/p/${projectId}/f/slow-design-def456`)

    const { ctx } = await openDbFile(join(dataDir, 'runcastle.db'))
    const feature = ctx.db.select().from(features).where(eq(features.slug, 'slow-design-def456')).get()
    const rows = ctx.db.select().from(designs).where(eq(designs.featureId, feature!.id)).all()
    expect(rows.map((d) => [d.title, d.path, d.state])).toEqual([['Slow page', '/preview/slow-page.html', 'waiting']])
    const tree = join(dataDir, 'worktrees', projectId, feature!.slug)
    const recorded = JSON.parse(readFileSync(join(tree, '.runcastle', 'design.json'), 'utf8')) as { command: string }
    expect(recorded.command).toBe('python3 .runcastle/slow-design-server.py')
    expect(readFileSync(join(tree, '.runcastle', 'slow-design-server.py'), 'utf8')).toContain('RUNCASTLE_DESIGN_PORT')
    const page = readFileSync(join(tree, 'preview', 'slow-page.html'), 'utf8')
    expect(page).toContain('location.search')
    expect(page.match(/rel="stylesheet"/g)).toHaveLength(40)
    expect(readFileSync(join(tree, 'preview', 'assets', 's39.css'), 'utf8')).toContain('.s39')
  })

  // `.runcastle/scenarios/designs/design-from-a-dev-server.ts` (designs-open-ready).
  it('seeds a feature whose one design is served by a real dev server', async () => {
    const out = runScenario(
      { RUNCASTLE_DATA_DIR: dataDir, RUNCASTLE_SCENARIO_RUN: 'fed789' },
      join('.runcastle', 'scenarios', 'designs', 'design-from-a-dev-server.ts'),
    )
    expect(out.stderr).not.toMatch(/\[design-from-a-dev-server\]/)
    expect(out.status).toBe(0)
    expect(out.stdout).toContain(`ENTRY_URL=/p/${projectId}/f/module-design-fed789`)
    const tree = join(dataDir, 'worktrees', projectId, 'module-design-fed789')
    const recorded = JSON.parse(readFileSync(join(tree, '.runcastle', 'design.json'), 'utf8')) as { command: string }
    const vite = /^node "([^"]+)"/.exec(recorded.command)?.[1]
    expect(vite && existsSync(vite)).toBe(true)
    expect(readFileSync(join(tree, 'preview', 'main.js'), 'utf8')).toContain('./parts/words.js')
  })

  it('exits non-zero with a readable message when the project is not registered', () => {
    const out = runScenario({ RUNCASTLE_DATA_DIR: dataDir, SCENARIO_PROJECT: 'no-such-project' })
    expect(out.status).toBe(1)
    expect(out.stderr).toContain("no-such-project is not registered in this drive's data dir")
    expect(out.stdout).not.toContain('ENTRY_URL=')
  })

  it('refuses the real data dir', () => {
    const out = runScenario({ RUNCASTLE_DATA_DIR: join(homedir(), '.runcastle') })
    expect(out.status).toBe(1)
    expect(out.stderr).toContain('refusing to seed')
    expect(out.stdout).not.toContain('ENTRY_URL=')
  })
})
