/**
 * Scenario: done work beside questions (docs/features/a-green-dot-when-work-is-done).
 *
 * Three projects. **done-demo**, the one the drive opens on, holds:
 *
 * - **Payments** (teal epic): **Coupon codes** asks "Which codes stack?" and
 *   **Receipt emails** is ready to test. A question wins: its count stays teal.
 * - **Exports** (green epic): **Export CSV** and **Export PDF** both ready to
 *   test, so its count is green with a check, even though the epic is green too.
 * - **Search** (violet epic): its features shipped and its agent offered to
 *   complete it, so its head wears the green done mark.
 * - Two quick features: **Dark toggle** ready to test (green check), **Font
 *   size** asking "Which sizes?" (plain dot).
 *
 * On the projects rail, **done-ready** has only a ready feature (green check
 * on its tile) and **done-asks** has a question (amber dot). Opening a done
 * row's chat turns its mark gray, keeping the check.
 *
 * Nothing runs, so every wait stands. Run by the project's scenario runner
 * (`bun {file}`) inside a test drive; a second run seeds nothing twice.
 */
import type { EpicColor, EpicIconId } from '../../../packages/core/src/epic-look.ts'
import { readyToTestWhy } from '../../../packages/core/src/feature-need.ts'
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { offerCloseEpic } from '../../../packages/server/src/services/epic-close.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { setWait } from '../../../packages/server/src/services/waits.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { demoProject, exec, HOUR, MINUTE, MODEL, runScenario, seedEpic, timedLog } from '../_fixtures/drive-seed.ts'

/** A started feature whose lead waits on the human: a question, or ready to test when `asks` is null. */
async function waitingFeature(ctx: AppCtx, project: Project, epicId: string | null, title: string, asks: string | null, now: number): Promise<void> {
  const feature = await createFeature(ctx, { projectId: project.id, title, oneLiner: 'Seeded by the Done work waiting scenario.' })
  exec(ctx, 'UPDATE features SET chat_id = ?, created_at = ? WHERE id = ?', epicId, now - 2 * HOUR, feature.id)
  const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, feature), model: MODEL })
  markSessionEnded(ctx, lead.id)
  const said = asks ? `Planned. One question first: ${asks}` : 'Built and checked. Ready for your test drive.'
  seedThreadLog(
    lead.id,
    timedLog(now - 30 * MINUTE, [
      [0, { type: 'prompt', id: 'p_1', text: `Build ${title}.`, source: 'human' }],
      [1, { type: 'turn_started' }],
      [40, { type: 'agent_text', messageId: 'm_1', text: said }],
      [41, { type: 'turn_ended', reason: 'end_turn' }],
    ]),
  )
  setWait(ctx, lead.id, asks ?? readyToTestWhy(''))
}

function epic(ctx: AppCtx, project: Project, name: string, color: EpicColor, icon: EpicIconId, now: number): string {
  return seedEpic(
    ctx,
    project.id,
    project.repoPath,
    { name, color, icon, startedAgo: 3 * HOUR, said: `Plan ${name.toLowerCase()}.`, answered: `Cut ${name.toLowerCase()} into features.` },
    now,
  )
}

await runScenario('done-work-waiting', async (ctx, dataDir) => {
  const demo = await demoProject(ctx, dataDir, 'done-demo')
  const ready = await demoProject(ctx, dataDir, 'done-ready')
  const asks = await demoProject(ctx, dataDir, 'done-asks')
  if (projectSessions(ctx, demo.id, 'project').length === 0) {
    const now = Date.now()
    const payments = epic(ctx, demo, 'Payments', 'teal', 'database', now)
    await waitingFeature(ctx, demo, payments, 'Coupon codes', 'Which codes stack?', now)
    await waitingFeature(ctx, demo, payments, 'Receipt emails', null, now)
    const exports = epic(ctx, demo, 'Exports', 'green', 'rocket', now)
    await waitingFeature(ctx, demo, exports, 'Export CSV', null, now)
    await waitingFeature(ctx, demo, exports, 'Export PDF', null, now)
    const search = epic(ctx, demo, 'Search', 'violet', 'compass', now)
    const shipped = await createFeature(ctx, { projectId: demo.id, title: 'Search box', oneLiner: 'Seeded by the Done work waiting scenario.' })
    exec(ctx, "UPDATE features SET chat_id = ?, status = 'shipped' WHERE id = ?", search, shipped.id)
    offerCloseEpic(ctx, search)
    await waitingFeature(ctx, demo, null, 'Dark toggle', null, now)
    await waitingFeature(ctx, demo, null, 'Font size', 'Which sizes?', now)
    await waitingFeature(ctx, ready, null, 'Offline mode', null, now)
    await waitingFeature(ctx, asks, null, 'Sync settings', 'Sync on Wi-Fi only?', now)
  }
  return `/p/${encodeURIComponent(demo.id)}`
})
