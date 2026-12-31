/**
 * Scenario: work that comes up inside an epic and belongs elsewhere, or later
 * (new-work-finds-its-own-home), in one project, new-work-demo, with two
 * epics, Notes Sync and Search.
 *
 * - **The epic agent's `new:` link.** Notes Sync's agent was asked for tags,
 *   which are not sync work, and answered with a "Start it on its own" link.
 *   Clicking it opens the orchestrator's chat with the human's words in the
 *   message box; nothing is sent. This is the entry.
 * - **A lead's parked draft joins its epic.** The lead of Conflict handling (a
 *   feature of Notes Sync) parked "Show both copies side by side" through
 *   `create_feature` with `draft: true`, the real tool. The lead's chat shows
 *   the "Parked in the backlog" card, and the draft sits in Notes Sync's
 *   parked drawer in the sidebar, not loose in the backlog.
 *
 * Nothing runs (a scenario starts no agent). Run by the project's
 * scenario runner (`bun {file}`) inside a test drive of runcastle (see
 * feature-with-workers.ts for the drive and its env); it prints Notes Sync's
 * chat as `ENTRY_URL=…`. The project is a copy of the tiny-notes fixture under
 * `new-work-demo/` in the drive's data dir. A second run
 * seeds nothing twice.
 */
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions } from '../../../packages/server/src/launcher/sessions.ts'
import { toolCreateFeature } from '../../../packages/server/src/mcp/server.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { appendThreadEvent } from '../../../packages/server/src/threads/log.ts'
import { demoProject, HOUR, MODEL, runScenario, seedEpic } from '../_fixtures/drive-seed.ts'

const TAGS = 'Notes could have tags, and the list could filter by them.'

/** The lead of a Notes Sync feature, which parked a draft of its own through the real tool. */
async function leadParksADraft(ctx: AppCtx, project: Project, epicId: string): Promise<void> {
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title: 'Conflict handling',
    oneLiner: 'When two devices edit one note, keep both edits.',
    epicId,
  })
  const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: featureWorktreeDir(project.id, feature), model: MODEL })
  markSessionEnded(ctx, lead.id)
  appendThreadEvent(lead.id, { type: 'prompt', id: 'p_1', text: 'The plan looks right. Go.', source: 'human' })
  appendThreadEvent(lead.id, { type: 'turn_started' })
  appendThreadEvent(lead.id, {
    type: 'agent_text',
    messageId: 'm_1',
    text: 'Building the merge now. Showing both copies side by side is a screen of its own, so I am parking it rather than growing this feature.',
  })
  await toolCreateFeature(ctx, lead, {
    title: 'Show both copies side by side',
    oneLiner: 'A conflict opens both versions next to each other to pick from.',
    brief: 'Parked by Conflict handling: a side-by-side view of a conflict, which that feature must not swallow.',
    draft: true,
  })
  appendThreadEvent(lead.id, { type: 'agent_text', messageId: 'm_2', text: 'Parked it; it waits in Notes Sync with the epic’s other drafts.' })
  appendThreadEvent(lead.id, { type: 'turn_ended', reason: 'end_turn' })
}

/** The two epics, Notes Sync's tags answer and the parked draft: seeded once per drive. Returns Notes Sync's id. */
async function seedEpics(ctx: AppCtx, project: Project, now: number): Promise<string> {
  const known = projectSessions(ctx, project.id, 'project')
  const sync0 = known.find((r) => r.epicColor === 'teal')
  if (sync0) return sync0.id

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
  const link = `[Start it on its own](new:${encodeURIComponent(TAGS)})`
  const sync = seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: 'Notes Sync',
      color: 'teal',
      icon: 'database',
      startedAgo: 3 * HOUR,
      said: 'Notes should sync between my laptop and my phone.',
      answered: 'Cut into three: the sync engine, conflict handling and offline edits. Conflict handling is being built.',
      after: [
        [600, { type: 'prompt', id: 'p_2', text: TAGS, source: 'human' }],
        [601, { type: 'turn_started' }],
        [620, { type: 'agent_text', messageId: 'm_2', text: `Tags are not sync work, so they do not belong in this epic. ${link} and the orchestrator finds it a home.` }],
        [621, { type: 'turn_ended', reason: 'end_turn' }],
      ],
    },
    now,
  )
  await leadParksADraft(ctx, project, sync)
  return sync
}

async function seed(ctx: AppCtx, dataDir: string): Promise<string> {
  const project = await demoProject(ctx, dataDir, 'new-work-demo')
  const now = Date.now()
  const sync = await seedEpics(ctx, project, now)
  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(sync)}`
}

await runScenario('new-work-finds-its-own-home', seed)
