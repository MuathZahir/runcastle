/**
 * Scenario: eight open projects, to see the project rail and the All projects
 * page with a real crowd. runcastle-demo is the entry; beside it sit
 * terminal-wait-game, JanaLearn_Updated, clawflow, jev-browser-extension,
 * jewellery-system, mlNotebookSync and tiny-notes.
 *
 * Two projects need the human (clawflow and JanaLearn_Updated): each has an
 * active feature whose lead has asked a question, so the rail shows an amber
 * dot and the All projects page draws a card for each. One project works
 * (terminal-wait-game): a feature with a worker in status "working" and a run
 * marked running, so its tile shows the spinner until the driven server
 * restarts. The other five stay quiet, with no features.
 *
 * Four projects have an icon (terminal-wait-game, clawflow, jewellery-system
 * and tiny-notes), plain stand-ins; jewellery-system is set back to its
 * letters, for the settings row's "Use the icon". The rest show letters.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, with the drive identity, the `.runcastle/drive.env` overlay and a
 * fresh `RUNCASTLE_SCENARIO_RUN` in its env. It seeds the DRIVEN instance — the
 * overlay's `RUNCASTLE_DATA_DIR` — and prints runcastle-demo's project page as
 * `ENTRY_URL=…`, which the drive resolves against its own URL.
 *
 * Each project is a small git repo (one commit) under `many-projects/` in the
 * drive's data dir, so it goes away with the drive. Opening is idempotent:
 * a second run reuses the projects and the features it seeded. The worker and
 * the run are rows only; no agent is started.
 *
 * `SCENARIO_PROJECT` names the project whose page is the entry (default
 * runcastle-demo); it is opened if it is not already.
 */
import { cpSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Project } from '../../../packages/core/src/schemas.ts'
import { runs, workers } from '../../../packages/core/src/db-schema.ts'
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createFeature, list as listFeatures } from '../../../packages/server/src/services/features.ts'
import { setWait } from '../../../packages/server/src/services/waits.ts'
import { closeProject, listProjects, openProject } from '../../../packages/server/src/services/projects.ts'
import { setProjectIcon, showProjectLetters } from '../../../packages/server/src/services/project-icon.ts'
import { createSessionRow, markSessionEnded, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { MODEL, MINUTE, findRegistered, goesBy, oneCommitRepo, runScenario, TINY_NOTES } from '../_fixtures/drive-seed.ts'

const ENTRY = process.env.SCENARIO_PROJECT || 'runcastle-demo'
const NAMES = [
  ENTRY,
  'terminal-wait-game',
  'JanaLearn_Updated',
  'clawflow',
  'jev-browser-extension',
  'jewellery-system',
  'mlNotebookSync',
  'tiny-notes',
]
/**
 * The project called `name`. A project that gets seeded features always lives
 * in its own repo under `root`: a drive's database may be a copy of the
 * owner's, where a project of the same name points at their real repo, and
 * creating a feature there would cut a real branch and worktree in it. A quiet
 * project (no features seeded) may reuse a registered one, since nothing is
 * written to its repo.
 */
async function projectNamed(ctx: AppCtx, root: string, name: string, seeded: boolean): Promise<Project> {
  const repo = join(root, name)
  const known = seeded ? listProjects(ctx).find((p) => resolve(p.repoPath) === resolve(repo)) : findRegistered(ctx, name)
  if (known) return known
  oneCommitRepo(repo, (r) =>
    name === 'tiny-notes'
      ? cpSync(TINY_NOTES, r, { recursive: true })
      : writeFileSync(join(r, 'README.md'), `# ${name}\n\nSeeded by the Many projects scenario.\n`),
  )
  return openProject(ctx, repo)
}

/** A feature titled `title` in `project`, created once. */
async function featureIn(ctx: AppCtx, project: Project, title: string) {
  const existing = listFeatures(ctx, project.id).find((f) => f.title === title)
  if (existing) return { id: existing.id, fresh: false, project }
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: 'Seeded by the Many projects scenario.' })
  return { id: feature.id, fresh: true, project, feature }
}

/** The projects this scenario creates features in; each gets its own repo under the drive. */
const SEEDED = new Set(['clawflow', 'JanaLearn_Updated', 'terminal-wait-game'])

/** Stand-in icons, one shape each, for projects made up by this scenario. */
const LINE = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
const ICONS: Record<string, { svg: string; drawnFrom: string }> = {
  'terminal-wait-game': { svg: `<svg ${LINE}><path d="M7 3h10M7 21h10M8 3v4l4 5 4-5V3M8 21v-4l4-5 4 5v4"/></svg>`, drawnFrom: 'assets/logo.png' },
  clawflow: { svg: `<svg ${LINE}><path d="M6 3c-2 6 0 12 6 18M12 3c-1 6 0 12 4 17M18 3c0 5 0 10 2 14"/></svg>`, drawnFrom: 'public/favicon.svg' },
  'jewellery-system': { svg: `<svg ${LINE}><path d="M7 4h10l4 6-9 11L3 10zM3 10h18"/></svg>`, drawnFrom: 'web/public/logo.svg' },
  'tiny-notes': { svg: `<svg ${LINE}><path d="M5 3h10l4 4v14H5zM9 11h6M9 15h6"/></svg>`, drawnFrom: 'icon.svg' },
}

await runScenario('many-projects', async (ctx, dataDir) => {
  const root = join(dataDir, 'many-projects')
  const opened: Record<string, Project> = {}
  for (const name of NAMES) opened[name] = await projectNamed(ctx, root, name, SEEDED.has(name))

  // On a copy of the owner's database, a seeded project's namesake (their real
  // repo) is open too, so the rail would show it twice. Close the namesake in
  // this drive's database only: closing writes a row here and touches no repo.
  for (const name of SEEDED) {
    const own = opened[name]!.id
    for (const p of listProjects(ctx)) {
      if (p.id === own || !goesBy(p, name)) continue
      try {
        closeProject(ctx, p.id)
      } catch {
        // A run in flight keeps it open; a duplicate tile beats a failed scenario.
      }
    }
  }

  for (const [name, icon] of Object.entries(ICONS)) {
    const project = opened[name]!
    if (project.icon) continue
    setProjectIcon(ctx, project.id, icon)
    if (name === 'jewellery-system') showProjectLetters(ctx, project.id, true)
  }

  // Needs you: an active feature whose lead has asked something and waits.
  for (const [name, title, ask] of [
    ['clawflow', 'Retry failed claws', 'Retry once, or keep going until it works?'],
    ['JanaLearn_Updated', 'Lesson streaks', 'Should a missed day reset the streak?'],
  ] as const) {
    const f = await featureIn(ctx, opened[name]!, title)
    if (f.fresh) {
      const lead = createSessionRow(ctx, { featureId: f.id, kind: 'chat', worktreePath: opened[name]!.repoPath })
      markSessionEnded(ctx, lead.id)
      setWait(ctx, lead.id, ask)
    }
  }

  // Working: a feature with a worker at work and a run marked running, as rows only.
  const wait = opened['terminal-wait-game']!
  const running = await featureIn(ctx, wait, 'Wait screen animation')
  if (running.fresh && running.feature) {
    const feature = running.feature
    const now = Date.now()
    const session = createSessionRow(ctx, {
      featureId: feature.id,
      kind: 'worker',
      worktreePath: join(dataDir, 'many-projects', 'worktree-not-started'),
      model: MODEL,
    })
    setSessionTitle(ctx, session.id, 'Animation')
    markSessionEnded(ctx, session.id)
    ctx.db
      .insert(workers)
      .values({
        id: session.id,
        featureId: feature.id,
        projectId: wait.id,
        label: 'Animation',
        purpose: 'Animate the waiting screen',
        kind: 'on-its-own',
        goal: 'Animate the waiting screen',
        doneWhen: 'Its tests pass',
        model: MODEL.id,
        runtime: 'claude-code',
        startedBy: 'lead',
        status: 'working',
        failure: null,
        folder: featureWorktreeDir(wait.id, feature),
        featureBranch: feature.branch,
        createdAt: now - 20 * MINUTE,
        updatedAt: now - MINUTE,
      })
      .run()
  }
  // The run is what makes the feature read as working; a server that restarted since closed it.
  const run = { id: `run_${running.id}`, featureId: running.id, workflow: 'burn', status: 'running' as const, startedAt: Date.now() }
  ctx.db.insert(runs).values(run).onConflictDoUpdate({ target: runs.id, set: { status: 'running', endedAt: null, summary: null } }).run()

  return `/p/${encodeURIComponent(opened[ENTRY]!.id)}`
})
