/**
 * Scenario: one open epic whose branch holds a merged feature main lacks, so
 * its "Merge to main" shows: on desktop in the epic's top bar, and on a phone in
 * the epic bar's "⋯" sheet (docs/features/merge-from-the-phone, decision 2).
 *
 * The project, epic-ahead-demo, holds one orchestrator chat, **Pinned Notes**,
 * with its own `epic/pinned-notes` branch. Its feature **Pin a note** was cut
 * from that branch and merged back into it through the real merge flow, so the
 * branch, the merge commit and the "1 feature not on main" count are all real.
 * Pressing Merge to main in the drive really merges into the demo repo's main.
 *
 * Nothing runs (a scenario starts no agent). Run by the project's scenario
 * runner (`bun {file}`) inside a test drive of runcastle (see
 * feature-with-workers.ts for the drive and its env); it prints the epic's chat
 * as `ENTRY_URL=…`. The project is a copy of the tiny-notes fixture under
 * `epic-ahead-demo/` in the drive's data dir. A second run reuses the epic and
 * its merged feature, finishing only what an earlier run left undone. Once the
 * epic has been merged to main there is nothing left to merge: a fresh drive
 * brings the button back.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { inCheckoutOf } from '../../../packages/server/src/services/git.ts'
import { mergeFeatureFlow } from '../../../packages/server/src/services/merge.ts'
import { demoProject, HOUR, runScenario, seedEpic } from '../_fixtures/drive-seed.ts'

const NAME = 'epic-ahead-demo'
const FEATURE = 'Pin a note'
const AUTHOR = ['-c', 'user.name=Scenario', '-c', 'user.email=scenario@example.com']

function git(cwd: string, args: string[]): void {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
}

/** The epic's chat: the project's one orchestrator thread, seeded on the first run. */
function epicChat(ctx: AppCtx, project: Project): string {
  const known = projectSessions(ctx, project.id, 'project')[0]
  if (known) return known.id
  return seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: 'Pinned Notes',
      color: 'teal',
      icon: 'compass',
      startedAgo: 3 * HOUR,
      said: 'I want to keep my important notes at the top of the list.',
      answered: 'One feature, Pin a note. It is merged into this epic’s branch; merge the epic to main when you like.',
    },
    Date.now(),
  )
}

/** The epic's feature: cut from the epic's branch, given one commit of code, and merged back into it. */
async function mergedFeature(ctx: AppCtx, project: Project, epicId: string): Promise<void> {
  const row = featureRow(ctx, project.id)
  if (row?.status === 'shipped') return
  // `epicId` is what makes createFeature cut the epic's branch and base the feature on it.
  const feature =
    row ??
    (await createFeature(ctx, {
      projectId: project.id,
      title: FEATURE,
      oneLiner: 'Pinned notes stay at the top of the list.',
      epicId,
    }))
  const branch = row?.branch ?? (feature as { branch: string }).branch
  await inCheckoutOf(project.repoPath, branch, async (root) => {
    const file = join(root, 'src', 'pins.ts')
    if (existsSync(file)) return
    writeFileSync(
      file,
      `/** Pinned notes first, otherwise the order given. */
export function pinnedFirst<T extends { pinned?: boolean }>(notes: T[]): T[] {
  return [...notes].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
}
`,
    )
    git(root, ['add', 'src/pins.ts'])
    git(root, [...AUTHOR, 'commit', '-m', 'feat(notes): pinned notes come first'])
  })
  const merged = await mergeFeatureFlow(ctx, feature.id)
  if (!merged.ok) throw new Error(`merging ${FEATURE} into ${merged.base} stopped on: ${merged.files.join(', ')}`)
}

/** The seeded feature as the drive's database holds it, from this run or an earlier one. */
function featureRow(ctx: AppCtx, projectId: string): { id: string; branch: string; status: string } | null {
  const client = (ctx.db as unknown as {
    $client: { query(sql: string): { get(...params: string[]): { id: string; branch: string; status: string } | null } }
  }).$client
  return client.query('SELECT id, branch, status FROM features WHERE project_id = ? AND title = ?').get(projectId, FEATURE)
}

await runScenario('epic-ahead-of-main', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, NAME)
  // The merges commit here, from this run and from the button: a local identity, whatever the global config holds.
  git(project.repoPath, ['config', 'user.name', 'Scenario'])
  git(project.repoPath, ['config', 'user.email', 'scenario@example.com'])
  const epicId = epicChat(ctx, project)
  await mergedFeature(ctx, project, epicId)
  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(epicId)}`
})
