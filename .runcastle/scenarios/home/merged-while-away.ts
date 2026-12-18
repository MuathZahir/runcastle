/**
 * Scenario: merged while away (a-catch-up-after-time-away): the project home
 * of a project where work landed overnight, so the "While you were away"
 * panel sits under the message box.
 *
 * The project, away-demo, has one epic, Notes polish, started eleven hours ago,
 * and was last marked caught up ten hours ago. Since then:
 *
 * - **Export notes as Markdown** merged itself into main 1h ago, with two
 *   decisions made without the human. Its summary names one as worth knowing
 *   and one thing left undone.
 * - **Undo for deleted notes** merged itself 4h ago, with one, folded away in
 *   its summary.
 * - **Faster search** had its pull request #42 merged on GitHub 7h ago, before
 *   summaries: it shows as merges did, with no summary.
 * - **Pinned notes** was merged by the human (a click), 5h ago: it must NOT
 *   show.
 *
 * Each feature with a summary has a lead chat that ends with its summary card,
 * where the catch-up's "Open the summary" link lands.
 *
 * Each self-merge is a real merge commit in the demo repo, so the undo command
 * the panel shows is one that works there. "Mark caught up" empties the panel
 * for good; run the scenario again for a fresh copy (each run seeds its own
 * project). The entry is the home's own address, `/p/<id>/chat`. Portfolio Home
 * (`/`) lists the same merges, each naming away-demo.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle (see feature-with-workers.ts for the drive and its env).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newId } from '../../../packages/core/src/ids.ts'
import { features } from '../../../packages/server/src/db/schema.ts'
import { markCaughtUp } from '../../../packages/server/src/services/catch-up.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { emit } from '../../../packages/server/src/services/events.ts'
import { createSessionRow, markSessionEnded } from '../../../packages/server/src/launcher/sessions.ts'
import { appendThreadEvent } from '../../../packages/server/src/threads/log.ts'
import type { FeatureSummary } from '../../../packages/core/src/feature-summary.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import { AUTHOR, demoProject, exec, git, HOUR, MODEL, runScenario, scenarioRun, seedEpic } from '../_fixtures/drive-seed.ts'

/** A shipped feature and its `feature.shipped`, dated `ago` back. */
function shipped(ctx: AppCtx, project: Project, epicId: string, title: string, ago: number, data: Record<string, unknown>): void {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const at = Date.now() - ago
  const id = newId('feat')
  ctx.db
    .insert(features)
    .values({
      id,
      projectId: project.id,
      slug,
      title,
      oneLiner: 'Seeded by the Merged while away scenario.',
      branch: `feature/${slug}`,
      baseBranch: 'main',
      status: 'shipped',
      createdAt: at - 3 * HOUR,
      involvement: 'nothing',
      chatId: epicId,
    })
    .run()
  // The lead's chat ends with its summary card, as the ready call posts it, so the catch-up's link lands on it.
  if (data.summary) {
    const lead = createSessionRow(ctx, { featureId: id, kind: 'chat', worktreePath: project.repoPath, model: MODEL })
    markSessionEnded(ctx, lead.id)
    appendThreadEvent(lead.id, { type: 'turn_started' })
    appendThreadEvent(lead.id, { type: 'agent_text', messageId: 'm_ready', text: 'The checks pass, and it is ready.' })
    appendThreadEvent(lead.id, { type: 'feature_summary', summary: data.summary as FeatureSummary, featureId: id })
    appendThreadEvent(lead.id, { type: 'turn_ended', reason: 'end_turn' })
  }
  const event = emit(ctx, id, { type: 'feature.shipped', message: 'merged to main', data: { base: 'main', outcome: null, ...data } })
  // Dated back: the merge flow stamps it now.
  exec(ctx, 'UPDATE events SET ts = ? WHERE id = ?', at, event.id)
}

/** A real merge of a one-file branch into main; returns the merge commit. */
function mergeCommit(repo: string, slug: string, file: string): string {
  git(repo, ['checkout', '-q', '-b', `feature/${slug}`, 'main'])
  writeFileSync(join(repo, file), `// ${slug}\n`)
  git(repo, ['add', file])
  git(repo, [...AUTHOR, 'commit', '-q', '-m', `feat: ${slug}`])
  git(repo, ['checkout', '-q', 'main'])
  git(repo, [...AUTHOR, 'merge', '--no-ff', '-q', '-m', `Merge branch 'feature/${slug}'`, `feature/${slug}`])
  return git(repo, ['rev-parse', 'HEAD'])
}

async function seed(ctx: AppCtx, dataDir: string): Promise<string> {
  const run = scenarioRun()
  const project = await demoProject(ctx, dataDir, `away-demo-${run}`, 'away-demo')
  const entry = `/p/${encodeURIComponent(project.id)}/chat`
  markCaughtUp(ctx, { projectId: project.id, at: Date.now() - 10 * HOUR })
  // The epic the human left running: without a started chat the project opens on "Start the project", not its home.
  const epic = seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: 'Notes polish',
      color: 'teal',
      icon: null,
      startedAgo: 11 * HOUR,
      said: 'Polish the notes app while I sleep: search, undo, export.',
      answered: 'Cut into four features. They run on their own overnight.',
    },
    Date.now(),
  )

  const repo = project.repoPath
  shipped(ctx, project, epic, 'Faster search', 7 * HOUR, {
    sha: null,
    mergedBy: null,
    pullRequest: { number: 42, url: 'https://github.com/example/tiny-notes/pull/42' },
    decidedWithoutYou: [],
  })
  shipped(ctx, project, epic, 'Pinned notes', 5 * HOUR, { sha: mergeCommit(repo, 'pinned-notes', 'pins.ts'), mergedBy: null, decidedWithoutYou: [] })
  shipped(ctx, project, epic, 'Undo for deleted notes', 4 * HOUR, {
    sha: mergeCommit(repo, 'undo-for-deleted-notes', 'trash.ts'),
    mergedBy: 'runcastle',
    decidedWithoutYou: [{ n: 3, title: 'Deleted notes are kept for 30 days' }],
    summary: {
      got: 'A deleted note can be brought back from the trash.',
      worthKnowing: [],
      otherDecisions: [{ n: 3, title: 'Deleted notes are kept for 30 days' }],
      leftUndone: [],
    },
  })
  shipped(ctx, project, epic, 'Export notes as Markdown', 1 * HOUR, {
    sha: mergeCommit(repo, 'export-notes-as-markdown', 'export.ts'),
    mergedBy: 'runcastle',
    decidedWithoutYou: [
      { n: 2, title: 'One file per note, named after its title' },
      { n: 4, title: 'Attachments go in a folder beside the notes' },
    ],
    summary: {
      got: 'Every note can be saved as a Markdown file, one file per note.',
      worthKnowing: [
        {
          n: 2,
          title: 'One file per note, named after its title',
          line: 'One file per note, not one big file; two notes with the same title get a number added.',
        },
      ],
      otherDecisions: [{ n: 4, title: 'Attachments go in a folder beside the notes' }],
      leftUndone: ['Importing Markdown back in.'],
    },
  })
  return entry
}

await runScenario('merged-while-away', seed)
