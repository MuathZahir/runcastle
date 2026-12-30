/**
 * Scenario: the project home (a-home-screen-worth-opening,
 * the-home-dots-move-on-their-own): the orchestrator's chat while it is
 * empty, in a project that has work, so the dot field sits behind the heading and the quick access panel
 * lists something under each heading.
 *
 * The project, home-demo, holds two epics, Notes Sync and Search. Its quick
 * access reads:
 *
 * - **Waiting on you**: the Notes Sync epic's question, two of its features'
 *   leads waiting on the human, and, after them, a feature ready to test.
 *   Four rows, the most the panel shows, so no "View all".
 * - **Open notes**: four open notes, of which the panel lists the newest three.
 *
 * Nothing runs (a scenario starts no agent). Do not press Triage: it starts a
 * real agent. The first message sent turns this screen into the conversation, and what
 * it listed moves to the Overview beside it. The entry is `/p/<id>/chat` with no chat named, the home's own
 * address. On a phone-sized window the app opens a chat at that address
 * instead (recorded as a finding, not changed: this feature's decision 5).
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle (see feature-with-workers.ts for the drive and its env). The
 * project is a copy of the tiny-notes fixture under `home-demo/` in the drive's
 * data dir. A second run reuses the seeded project and seeds nothing twice.
 */
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import { readyToTestWhy } from '../../../packages/core/src/feature-need.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { addNote } from '../../../packages/server/src/services/project-notes.ts'
import { setWait } from '../../../packages/server/src/services/waits.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import { demoProject, HOUR, MODEL, runScenario, seedEpic } from '../_fixtures/drive-seed.ts'

const NOTES = [
  'The export button is hard to find on a phone.',
  'Search should ignore accents: "cafe" finds "café".',
  'Pinned notes could sit above the rest.',
  'A note longer than a screen jumps when it saves.',
]

/** A feature of `epicId` whose lead waits on `why`. */
async function waitingFeature(ctx: AppCtx, project: Project, epicId: string, title: string, why: string): Promise<void> {
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: 'Seeded by the Project home scenario.', epicId })
  const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, feature), model: MODEL })
  markSessionEnded(ctx, lead.id)
  setWait(ctx, lead.id, why)
}

async function seed(ctx: AppCtx, dataDir: string): Promise<string> {
  const project = await demoProject(ctx, dataDir, 'home-demo')
  const entry = `/p/${encodeURIComponent(project.id)}/chat`
  if (projectSessions(ctx, project.id, 'project').length > 0) return entry

  const now = Date.now()
  const sync = seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: 'Notes Sync',
      color: 'teal',
      icon: 'database',
      startedAgo: 5 * HOUR,
      said: 'Notes should sync between my laptop and my phone.',
      answered: 'Cut into three: the sync engine, conflict handling and offline edits.',
    },
    now,
  )
  seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: 'Search',
      color: 'green',
      icon: 'compass',
      startedAgo: 2 * 24 * HOUR,
      said: 'Find notes by any word in them, fast.',
      answered: 'Full-text search shipped. Highlighting the matches is next when you want it.',
    },
    now,
  )

  // Oldest first: the panel lists the newest wait at the top, the ready feature after every wait.
  await waitingFeature(ctx, project, sync, 'Offline edits', readyToTestWhy('Edit a note offline'))
  setWait(ctx, sync, 'Which feature first? Pick one')
  await waitingFeature(ctx, project, sync, 'Sync engine', 'Should a conflict keep both copies?')
  await waitingFeature(ctx, project, sync, 'Conflict handling', 'Plan ready for your yes')

  for (const text of NOTES) addNote(ctx, project.id, text)
  return entry
}

await runScenario('project-home', seed)
