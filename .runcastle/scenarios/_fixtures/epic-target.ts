/**
 * An epic cut from `main` in a repo whose human works on `dev`
 * (an-epic-names-its-real-target): what the epic-target scenarios share.
 *
 * The repo gets a `dev` branch at its first commit, then `main` moves on by
 * three commits `dev` lacks. The epic is cut from `main` after that, so it
 * carries those three: pointing it at `dev` asks "Merge into dev from now
 * on?" with "3 commits from main that dev lacks come along". The epic's one
 * feature is merged into its branch through the real merge flow, so the bar
 * reads "1 not on main". `gone` points the epic at `release-2`, a branch the
 * repo does not have, so the bar reads "release-2 is gone". `pullRequest`
 * points the epic at `dev` and gives the repo a GitHub-looking origin whose
 * pushes land in a bare copy on this machine (`url.<bare>.insteadOf`), so a
 * signed-in `gh` offers "Open pull request into dev…".
 *
 * Nothing runs (a scenario starts no agent). Changing the target in the drive
 * is real: it writes the epic's target and posts the waking line into its chat.
 * A second run reuses the project and its epic; a fresh drive starts over.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { inCheckoutOf } from '../../../packages/server/src/services/git.ts'
import { mergeFeatureFlow } from '../../../packages/server/src/services/merge.ts'
import { AUTHOR, demoProject, exec, git, HOUR, runScenario, seedEpic } from './drive-seed.ts'

const FEATURE = 'Tag a note'

/** `dev` at the first commit, then three commits on `main` that `dev` lacks. Once only. */
function devBehindMain(repo: string): void {
  const known = git(repo, ['branch', '--format=%(refname:short)']).split('\n').map((b) => b.trim())
  if (known.includes('dev')) return
  git(repo, ['branch', 'dev'])
  const changes: [string, string, string][] = [
    ['CHANGELOG.md', '# Changelog\n', 'docs: start a changelog'],
    ['src/version.ts', "export const VERSION = '0.2.0'\n", 'chore: version 0.2.0'],
    ['.editorconfig', 'root = true\n', 'chore: editorconfig'],
  ]
  for (const [file, body, message] of changes) {
    writeFileSync(join(repo, file), body)
    git(repo, ['add', file])
    git(repo, [...AUTHOR, 'commit', '-m', message])
  }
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
      name: 'Note Tags',
      color: 'violet',
      icon: 'compass',
      startedAgo: 2 * HOUR,
      said: 'Notes should have tags you can filter by.',
      answered: 'One feature, Tag a note. It is merged into this epic’s branch.',
    },
    Date.now(),
  )
}

/** The epic's feature: cut from the epic's branch (which cuts that from main), given a commit, merged back. */
async function mergedFeature(ctx: AppCtx, project: Project, epicId: string): Promise<void> {
  const client = (ctx.db as unknown as {
    $client: { query(sql: string): { get(...params: string[]): { id: string; branch: string; status: string } | null } }
  }).$client
  const row = client.query('SELECT id, branch, status FROM features WHERE project_id = ? AND title = ?').get(project.id, FEATURE)
  if (row?.status === 'shipped') return
  const feature =
    row ?? (await createFeature(ctx, { projectId: project.id, title: FEATURE, oneLiner: 'A note can carry tags.', epicId }))
  const branch = row?.branch ?? (feature as { branch: string }).branch
  await inCheckoutOf(project.repoPath, branch, async (root) => {
    const file = join(root, 'src', 'tags.ts')
    if (existsSync(file)) return
    writeFileSync(file, `/** The notes carrying \`tag\`. */\nexport function tagged<T extends { tags?: string[] }>(notes: T[], tag: string): T[] {\n  return notes.filter((n) => n.tags?.includes(tag))\n}\n`)
    git(root, ['add', 'src/tags.ts'])
    git(root, [...AUTHOR, 'commit', '-m', 'feat(notes): tag a note'])
  })
  const merged = await mergeFeatureFlow(ctx, feature.id)
  if (!merged.ok) throw new Error(`merging ${FEATURE} into ${merged.base} stopped on: ${merged.files.join(', ')}`)
}

/**
 * A GitHub address for origin that git rewrites to a bare repo in the drive's
 * data dir: runcastle reads the address from config and sees GitHub, while
 * pushes and `ls-remote` stay on this machine. The repo name does not exist on
 * GitHub, so pressing Open in the dialog fails at `gh pr create` and opens
 * nothing.
 */
const FAKE_ORIGIN = 'https://github.com/runcastle-scenario/no-such-repo.git'

function originOnThisMachine(repo: string, dataDir: string, name: string): void {
  const bare = join(dataDir, `${name}-origin.git`)
  if (!existsSync(bare)) {
    mkdirSync(bare, { recursive: true })
    git(bare, ['init', '-q', '--bare'])
  }
  const remotes = git(repo, ['remote']).split('\n').map((r) => r.trim())
  if (!remotes.includes('origin')) git(repo, ['remote', 'add', 'origin', FAKE_ORIGIN])
  git(repo, ['config', `url.${bare}.insteadOf`, FAKE_ORIGIN])
  git(repo, ['push', '-q', 'origin', 'main', 'dev'])
}

export async function epicTargetScenario({
  name,
  gone = false,
  pullRequest = false,
}: {
  name: string
  gone?: boolean
  pullRequest?: boolean
}): Promise<void> {
  await runScenario(name, async (ctx, dataDir) => {
    const project = await demoProject(ctx, dataDir, `${name}-demo`)
    git(project.repoPath, ['config', 'user.name', 'Scenario'])
    git(project.repoPath, ['config', 'user.email', 'scenario@example.com'])
    git(project.repoPath, ['checkout', '-q', 'main'])
    devBehindMain(project.repoPath)
    // The epic is cut while the checkout is on main: new work starts from the checkout's branch, and this epic is the one cut from the wrong one.
    const epicId = epicChat(ctx, project)
    await mergedFeature(ctx, project, epicId)
    // Then the human works on dev, as the brief's project does: the branch list marks it "your checkout".
    git(project.repoPath, ['checkout', '-q', 'dev'])
    // The epic merges into release-2, a branch this repo does not have (deleted since, as far as the bar can tell).
    if (gone) exec(ctx, 'UPDATE sessions SET epic_base = ? WHERE id = ?', 'release-2', epicId)
    if (pullRequest) {
      originOnThisMachine(project.repoPath, dataDir, name)
      exec(ctx, 'UPDATE sessions SET epic_base = ? WHERE id = ?', 'dev', epicId)
    }
    return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(epicId)}`
  })
}
