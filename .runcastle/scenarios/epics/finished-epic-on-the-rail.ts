/**
 * Scenario: a finished epic on the project rail
 * (docs/features/a-finished-epic-shows-on-the-project-rail).
 *
 * Four projects, each with one epic whose agent offered to complete it, unless
 * said otherwise. The drive opens on **rail-front**, so its own tile wears no mark.
 *
 * - **rail-front**: nothing waits.
 * - **rail-finished**: only **Search** is ready to complete. Green check.
 * - **rail-asks**: **Exports** is ready to complete and the quick feature
 *   **Font size** asks "Which sizes?". Amber dot.
 * - **rail-busy-again**: **Payments** offered, then its feature **Refunds**
 *   started. No mark.
 *
 * The tab counts three of these (Search, Exports, Font size), beside whatever
 * waits in the drive's other projects. On Home, Search and Exports each have a
 * "Ready to complete" line; opening Search from it takes its mark off the rail. Nothing runs. A second run seeds nothing twice.
 */
import type { EpicColor, EpicIconId } from '../../../packages/core/src/epic-look.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { offerCloseEpic } from '../../../packages/server/src/services/epic-close.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { setWait } from '../../../packages/server/src/services/waits.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { demoProject, exec, HOUR, MINUTE, MODEL, runScenario, seedEpic, timedLog } from '../_fixtures/drive-seed.ts'

const ONE_LINER = 'Seeded by the Finished epic on the rail scenario.'

/** An epic whose agent said its work is merged and offered to complete it. */
function offeredEpic(ctx: AppCtx, project: Project, name: string, color: EpicColor, icon: EpicIconId): string {
  const id = seedEpic(
    ctx,
    project.id,
    project.repoPath,
    { name, color, icon, startedAgo: 3 * HOUR, said: `Plan ${name.toLowerCase()}.`, answered: `Everything in ${name.toLowerCase()} is merged. The epic is ready to complete.` },
    Date.now(),
  )
  offerCloseEpic(ctx, id)
  return id
}

/** A started feature with an ended lead; it waits on `asks` when given. */
async function startedFeature(ctx: AppCtx, project: Project, epicId: string | null, title: string, asks?: string): Promise<void> {
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: ONE_LINER })
  exec(ctx, 'UPDATE features SET chat_id = ? WHERE id = ?', epicId, feature.id)
  const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, feature), model: MODEL })
  markSessionEnded(ctx, lead.id)
  seedThreadLog(
    lead.id,
    timedLog(Date.now() - 30 * MINUTE, [
      [0, { type: 'prompt', id: 'p_1', text: `Build ${title}.`, source: 'human' }],
      [1, { type: 'turn_started' }],
      [40, { type: 'agent_text', messageId: 'm_1', text: asks ? `One question first: ${asks}` : 'Planned; building next.' }],
      [41, { type: 'turn_ended', reason: 'end_turn' }],
    ]),
  )
  if (asks) setWait(ctx, lead.id, asks)
}

await runScenario('finished-epic-on-the-rail', async (ctx, dataDir) => {
  const front = await demoProject(ctx, dataDir, 'rail-front')
  const finished = await demoProject(ctx, dataDir, 'rail-finished')
  const asks = await demoProject(ctx, dataDir, 'rail-asks')
  const again = await demoProject(ctx, dataDir, 'rail-busy-again')
  if (projectSessions(ctx, finished.id, 'project').length === 0) {
    offeredEpic(ctx, finished, 'Search', 'violet', 'compass')
    offeredEpic(ctx, asks, 'Exports', 'green', 'rocket')
    await startedFeature(ctx, asks, null, 'Font size', 'Which sizes?')
    const payments = offeredEpic(ctx, again, 'Payments', 'teal', 'database')
    await startedFeature(ctx, again, payments, 'Refunds')
  }
  return `/p/${encodeURIComponent(front.id)}`
})
