/**
 * Scenario: needs-you dots before and after the human opens the chat
 * (docs/features/dots-go-when-you-ve-seen-them).
 *
 * Two projects. **dots-demo**, the one the drive opens on, holds:
 *
 * - **Payments**, an epic whose own chat asks "Card or bank first?": its head
 *   carries the epic-coloured dot (no chat icon). Not opened yet.
 * - Under it, **Coupon codes**, whose lead waits on "Which codes stack?", not
 *   opened yet, and **Receipt emails**, whose lead waits on "Plain text or
 *   HTML?" and which the human has already opened: its dot is gray and the
 *   epic's count leaves it out.
 * - **Dark toggle**, a quick feature (no epic) waiting on "Where does the
 *   toggle go?", not opened yet.
 *
 * **dots-other** holds one quick feature, **Export CSV**, waiting unseen: from
 * dots-demo its tile on the projects rail carries the dot. Opening that
 * project and its feature's chat takes the rail dot away and drops the tab
 * title's count by one.
 *
 * Nothing runs (a scenario starts no agent), so every wait stands and no row
 * reads Working. The drive opens dots-demo's Epics page, the sidebar beside it.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive, with
 * the `.runcastle/drive.env` overlay. A second run finds both projects seeded
 * and seeds nothing twice.
 */
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { setWait } from '../../../packages/server/src/services/waits.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import { demoProject, exec, HOUR, MINUTE, MODEL, runScenario, seedEpic, timedLog } from '../_fixtures/drive-seed.ts'

interface Waiting {
  title: string
  asks: string
  /** The human has had its chat open since the wait began. */
  seen?: true
}

/** A started feature, its lead's chat ending on `asks` and waiting on the human for it. */
async function waitingFeature(ctx: AppCtx, project: Project, epicId: string | null, seed: Waiting, now: number): Promise<void> {
  const feature = await createFeature(ctx, { projectId: project.id, title: seed.title, oneLiner: 'Seeded by the Dots once seen scenario.' })
  exec(ctx, 'UPDATE features SET chat_id = ?, created_at = ? WHERE id = ?', epicId, now - 2 * HOUR, feature.id)
  const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, feature), model: MODEL })
  markSessionEnded(ctx, lead.id)
  seedThreadLog(
    lead.id,
    timedLog(now - 30 * MINUTE, [
      [0, { type: 'prompt', id: 'p_1', text: `Plan ${seed.title}.`, source: 'human' }],
      [1, { type: 'turn_started' }],
      [40, { type: 'agent_text', messageId: 'm_1', text: `Planned. One question first: ${seed.asks}` }],
      [41, { type: 'turn_ended', reason: 'end_turn' }],
    ]),
  )
  setWait(ctx, lead.id, seed.asks)
  if (seed.seen) exec(ctx, 'UPDATE sessions SET seen_at = ? WHERE id = ?', Date.now() + 1, lead.id)
}

await runScenario('dots-once-seen', async (ctx, dataDir) => {
  const demo = await demoProject(ctx, dataDir, 'dots-demo')
  const other = await demoProject(ctx, dataDir, 'dots-other')
  if (projectSessions(ctx, demo.id, 'project').length === 0) {
    const now = Date.now()
    const payments = seedEpic(
      ctx,
      demo.id,
      demo.repoPath,
      {
        name: 'Payments',
        color: 'teal',
        icon: 'database',
        startedAgo: 3 * HOUR,
        said: 'Let people pay for notes.',
        answered: 'Cut into coupon codes and receipt emails. One thing before more: card or bank first?',
      },
      now,
    )
    setWait(ctx, payments, 'Card or bank first?')
    await waitingFeature(ctx, demo, payments, { title: 'Coupon codes', asks: 'Which codes stack?' }, now)
    await waitingFeature(ctx, demo, payments, { title: 'Receipt emails', asks: 'Plain text or HTML?', seen: true }, now)
    await waitingFeature(ctx, demo, null, { title: 'Dark toggle', asks: 'Where does the toggle go?' }, now)
    await waitingFeature(ctx, other, null, { title: 'Export CSV', asks: 'Comma or semicolon?' }, now)
  }
  return `/p/${encodeURIComponent(demo.id)}`
})
