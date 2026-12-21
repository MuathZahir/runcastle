/**
 * Scenario: an epic whose page lists its features
 * (docs/features/an-epic-s-page-lists-its-features), with every group filled
 * and a long shipped list, beside a completed epic and one with no features.
 *
 * The project, epic-list-demo, holds three epics:
 *
 * - **Notes Sync** (teal), the page it opens on: 27 features and one archived.
 *   In progress: one ready to test, one asking a question, one the usage limit
 *   holds, one idle, one up next, and one up next that cannot start (what it
 *   waited on was archived). Parked: three, one of them blocked. Shipped: 18,
 *   from today back over ten weeks.
 * - **Onboarding Tour** (violet), completed 3 days ago: three shipped, one
 *   parked. All epics → Closed leads to it.
 * - **Release Tooling** (rust): no features yet.
 *
 * Nothing runs (a scenario starts no agent), so no row reads Working.
 *
 * Run like epics-in-all-states.ts (see it for the drive, the env and what
 * `ENTRY_URL=` means). A second run reuses the project and seeds nothing twice.
 */
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions, setLimitHold } from '../../../packages/server/src/launcher/sessions.ts'
import { setDependencies } from '../../../packages/server/src/services/dependencies.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { setWait } from '../../../packages/server/src/services/waits.ts'
import { HOUR, MINUTE, MODEL, demoProject, exec, runScenario, seedEpic } from '../_fixtures/drive-seed.ts'

const DAY = 24 * HOUR

interface FeatureSeed {
  title: string
  as: 'active' | 'up-next' | 'parked' | 'shipped' | 'archived'
  /** How long ago anything last happened in it: what dates a shipped row. */
  ago: number
  /** Its lead waits on the human with these words. */
  waiting?: string
  /** The usage limit holds its lead this much longer. */
  heldFor?: number
  /** Titles seeded before it, which must merge first. */
  after?: string[]
}

const shipped = (title: string, days: number): FeatureSeed => ({ title, as: 'shipped', ago: days * DAY + HOUR })

const NOTES_SYNC: FeatureSeed[] = [
  shipped('Sync engine', 0),
  shipped('Retry a failed sync', 2),
  shipped('Sync in the background', 4),
  shipped('Sync only what changed', 8),
  shipped('Pick which folders sync', 11),
  shipped('Sign in on a second device', 13),
  shipped('Device list in Settings', 19),
  shipped('Remove a lost device', 22),
  shipped('Faster first sync', 26),
  shipped('Sync attachments', 31),
  shipped('Skip files over 50 MB', 36),
  shipped('Sync status in the menu bar', 41),
  shipped('Pause and resume', 45),
  shipped('Sync log', 52),
  shipped('Deleted notes stay deleted', 58),
  shipped('Clock drift between devices', 61),
  shipped('Compress what is sent', 66),
  shipped('Sync over a slow line', 70),
  { title: 'Sync over Bluetooth', as: 'archived', ago: 30 * DAY },
  { title: 'Conflict handling', as: 'active', ago: 20 * MINUTE, waiting: 'Ready to test' },
  { title: 'Encrypt notes end to end', as: 'active', ago: 35 * MINUTE, waiting: 'Who holds the recovery key?' },
  { title: 'Offline edits', as: 'active', ago: 50 * MINUTE, heldFor: 3 * HOUR },
  { title: 'Sync history view', as: 'active', ago: 5 * HOUR },
  { title: 'Merge two versions by hand', as: 'up-next', ago: 6 * HOUR, after: ['Conflict handling'] },
  { title: 'Sync with a nearby phone', as: 'up-next', ago: 7 * HOUR, after: ['Sync over Bluetooth'] },
  { title: 'Share a note by link', as: 'parked', ago: 2 * DAY },
  { title: 'Pause sync on metered data', as: 'parked', ago: 3 * DAY },
  { title: 'Undo a merge', as: 'parked', ago: 4 * DAY, after: ['Merge two versions by hand'] },
]

const ONBOARDING: FeatureSeed[] = [
  shipped('Welcome tour', 4),
  shipped('Empty-state hints', 5),
  shipped('Sample notebook', 6),
  { title: 'Tour in other languages', as: 'parked', ago: 6 * DAY },
]

/** The epic's features, joined to it and dated back. */
async function seedFeatures(ctx: AppCtx, project: Project, epicId: string, seeds: FeatureSeed[], now: number): Promise<void> {
  const ids = new Map<string, string>()
  for (const seed of seeds) {
    const feature = await createFeature(ctx, {
      projectId: project.id,
      title: seed.title,
      oneLiner: 'Seeded by the Epic with a long list scenario.',
      ...(seed.as === 'active' ? {} : { draft: true }),
    })
    ids.set(seed.title, feature.id)
    if (seed.after) setDependencies(ctx, feature.id, seed.after.map((title) => ids.get(title)!))
    const status = seed.as === 'shipped' || seed.as === 'archived' ? seed.as : feature.status
    exec(
      ctx,
      'UPDATE features SET chat_id = ?, status = ?, up_next = ?, created_at = ? WHERE id = ?',
      epicId,
      status,
      seed.as === 'up-next' ? 1 : 0,
      now - seed.ago - DAY,
      feature.id,
    )
    if (seed.waiting || seed.heldFor !== undefined) {
      const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, feature), model: MODEL })
      markSessionEnded(ctx, lead.id)
      if (seed.waiting) setWait(ctx, lead.id, seed.waiting)
      if (seed.heldFor !== undefined) setLimitHold(ctx, lead.id, now + seed.heldFor, false)
    }
    // Last, over every event the calls above wrote: the newest one dates the row.
    exec(ctx, 'UPDATE events SET ts = ? WHERE feature_id = ?', now - seed.ago, feature.id)
  }
}

await runScenario('epic-with-a-long-list', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'epic-list-demo')
  const known = projectSessions(ctx, project.id, 'project')
  const page = (epicId: string) => `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(epicId)}`
  // Notes Sync is the one that started first.
  const first = [...known].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))[0]
  if (first) return page(first.id)

  const now = Date.now()
  const epic = (name: string, color: 'teal' | 'violet' | 'rust', startedAgo: number, said: string, answered: string) =>
    seedEpic(ctx, project.id, project.repoPath, { name, color, icon: null, startedAgo, said, answered }, now)

  const sync = epic(
    'Notes Sync',
    'teal',
    75 * DAY,
    'Notes should sync between my laptop and my phone.',
    'Started with the sync engine; conflict handling and offline edits follow.',
  )
  await seedFeatures(ctx, project, sync, NOTES_SYNC, now)
  const tour = epic(
    'Onboarding Tour',
    'violet',
    9 * DAY,
    'New users should get a short tour of the app.',
    'Shipped: the welcome tour, the empty-state hints and a sample notebook.',
  )
  await seedFeatures(ctx, project, tour, ONBOARDING, now)
  exec(ctx, 'UPDATE sessions SET closed_at = ? WHERE id = ?', now - 3 * DAY, tour)
  epic('Release Tooling', 'rust', 2 * HOUR, 'What would it take to publish releases from CI?', 'Two pieces: a changelog and a tagged build. Say when.')

  return page(sync)
})
