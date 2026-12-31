/**
 * Scenario: the backlog of a project whose parked features came from several
 * epics (docs/features/a-backlog-you-can-see).
 *
 * The project, backlog-demo, opens on All features → Backlog, whose groups read,
 * top to bottom:
 *
 * - **Notes Sync** (open): two drafts of its own, and "Faster first sync", a
 *   quick draft that belongs to no epic and only remembers it came from this one.
 * - **Onboarding Tour** (completed 3 days ago): two drafts left when it completed.
 * - **Search** (open): one draft, up for weeks.
 * - **No epic**: two drafts, one of them the newest of all, and one routed from a
 *   hidden New chat of before the one orchestrator, which is no epic.
 *
 * Eight parked in all, the number on the sidebar's Backlog row. One feature in
 * motion, one up next, one shipped and one archived are on the other shelves or
 * in the sidebar, never in the backlog.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it seeds the DRIVEN instance and prints the backlog's address as
 * `ENTRY_URL=…`. A second run reuses the project, seeding nothing twice.
 */
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { HOUR, MODEL, demoProject, exec, runScenario, seedEpic, timedLog } from '../_fixtures/drive-seed.ts'

const DAY = 24 * HOUR

/** Where a feature belongs, or only came from. */
type Home = { epic: string } | { from: string } | undefined

/** A feature in `status`, last moved `ago` before now. */
async function seedFeature(
  ctx: AppCtx,
  project: Project,
  title: string,
  ago: number,
  home: Home,
  as: 'parked' | 'up-next' | 'active' | 'shipped' | 'archived' = 'parked',
): Promise<void> {
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title,
    oneLiner: 'Seeded by the Backlog by epic scenario.',
    brief: `## Purpose\n\n${title}. Parked to look at later.\n`,
    ...(as === 'active' ? {} : { draft: true }),
  })
  const at = Date.now() - ago
  exec(
    ctx,
    'UPDATE features SET chat_id = ?, started_in_thread_id = ?, status = ?, up_next = ?, created_at = ? WHERE id = ?',
    home && 'epic' in home ? home.epic : null,
    home && 'from' in home ? home.from : null,
    as === 'shipped' || as === 'archived' ? as : feature.status,
    as === 'up-next' ? 1 : 0,
    at,
    feature.id,
  )
  // A feature's newest event is when it last moved: the order and the age on its row.
  exec(ctx, 'UPDATE events SET ts = ? WHERE feature_id = ?', at, feature.id)
}

/** An old New chat whose work went to its own places, kept out of every list. */
function seedHiddenNewChat(ctx: AppCtx, project: Project): string {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: project.repoPath, model: MODEL })
  markSessionEnded(ctx, row.id)
  seedThreadLog(
    row.id,
    timedLog(Date.now() - 6 * DAY, [
      [0, { type: 'prompt', id: 'p_1', text: 'Notes should print nicely.', source: 'human' }],
      [1, { type: 'turn_started' }],
      [30, { type: 'agent_text', messageId: 'm_1', text: 'Parked as a quick feature.' }],
      [31, { type: 'turn_ended', reason: 'end_turn' }],
    ]),
  )
  exec(ctx, 'UPDATE sessions SET hidden = 1 WHERE id = ?', row.id)
  return row.id
}

await runScenario('backlog-by-epic', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'backlog-demo')
  if (projectSessions(ctx, project.id, 'project').length === 0) {
    const now = Date.now()
    const epic = (name: string, color: 'teal' | 'violet' | 'green', icon: 'database' | 'compass' | null, days: number, said: string, answered: string) =>
      seedEpic(ctx, project.id, project.repoPath, { name, color, icon, startedAgo: days * DAY, said, answered }, now)
    const sync = epic('Notes Sync', 'teal', 'database', 8, 'Notes should sync between my laptop and my phone.', 'Cut the sync engine, and parked the rest for later.')
    const tour = epic('Onboarding Tour', 'violet', 'compass', 20, 'New users should get a short tour of the app.', 'Shipped the welcome tour. Two ideas are parked.')
    const search = epic('Search', 'green', null, 40, 'Find notes by any word in them.', 'Shipped. One idea is parked.')
    exec(ctx, 'UPDATE sessions SET closed_at = ? WHERE id = ?', now - 3 * DAY, tour)
    const asked = seedHiddenNewChat(ctx, project)

    await seedFeature(ctx, project, 'Share a note by link', 2 * DAY, { epic: sync })
    await seedFeature(ctx, project, 'Pause sync on metered data', 5 * DAY, { epic: sync })
    await seedFeature(ctx, project, 'Faster first sync', 3 * HOUR, { from: sync })
    await seedFeature(ctx, project, 'Tour in other languages', 4 * DAY, { epic: tour })
    await seedFeature(ctx, project, 'Replay the tour from Settings', 9 * DAY, { epic: tour })
    await seedFeature(ctx, project, 'Search inside attachments', 30 * DAY, { epic: search })
    await seedFeature(ctx, project, 'Keyboard shortcuts sheet', HOUR, undefined)
    await seedFeature(ctx, project, 'Print a note', 6 * DAY, { from: asked })
    await seedFeature(ctx, project, 'Sync engine', HOUR, { epic: sync }, 'active')
    await seedFeature(ctx, project, 'Offline edits', DAY, { epic: sync }, 'up-next')
    await seedFeature(ctx, project, 'Welcome tour', 4 * DAY, { epic: tour }, 'shipped')
    await seedFeature(ctx, project, 'Regex search', 35 * DAY, { epic: search }, 'archived')
  }
  return `/p/${encodeURIComponent(project.id)}/features`
})
