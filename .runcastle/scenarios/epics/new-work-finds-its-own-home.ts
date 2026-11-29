/**
 * Scenario: the places new work finds its home (new-work-finds-its-own-home),
 * all in one project, new-work-demo, with two epics, Notes Sync and Search.
 *
 * - **The epic agent's `new:` link.** Notes Sync's agent was asked for tags,
 *   which are not sync work, and answered with a "Start it on its own" link.
 *   Clicking it opens the New screen with the human's words in the message
 *   box; nothing is sent. This is the entry.
 * - **A lead's parked draft joins its epic.** The lead of Conflict handling (a
 *   feature of Notes Sync) parked "Show both copies side by side" through
 *   `create_feature` with `draft: true`, the real tool. The lead's chat shows
 *   the "Parked in the backlog" card, and the draft sits in Notes Sync's
 *   parked drawer in the sidebar, not loose in the backlog.
 * - **"+1 more".** Two New chats wait on routing cards, so the Ask box on the
 *   sidebar's top reads "Waiting for you · where it goes · +1 more" anywhere
 *   but the New screen.
 * - **The pop-up and the sidebar glow.** The newer New chat's card routes two
 *   notes, both set aside: Accept lands on a fresh New screen with "2 notes
 *   routed" and starts nothing. The older one's card sends one piece to each
 *   epic: Accept lands on the New screen with "2 pieces routed" while both
 *   epics' cards glow twice. That Accept is a real routing: it sends each
 *   epic the human's words as a message, so each epic's agent runs one turn.
 *
 * Nothing else runs (a scenario starts no agent). Run by the project's
 * scenario runner (`bun {file}`) inside a test drive of runcastle (see
 * feature-with-workers.ts for the drive and its env); it prints Notes Sync's
 * chat as `ENTRY_URL=…`. The project is a copy of the tiny-notes fixture under
 * `new-work-demo/` in the drive's data dir. A second run reuses the epics and
 * the draft, and seeds the two New chats again once neither is left open (both
 * accepted), so the cards can be tried again on the same drive.
 */
import { worktreeDir } from '../../../packages/core/src/paths.ts'
import type { Project } from '../../../packages/core/src/schemas.ts'
import type { RoutePiece, ThreadEventBody } from '../../../packages/core/src/thread.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createSessionRow, markSessionEnded, projectSessions, setSessionTitle } from '../../../packages/server/src/launcher/sessions.ts'
import { toolCreateFeature } from '../../../packages/server/src/mcp/server.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { addNote } from '../../../packages/server/src/services/project-notes.ts'
import { appendThreadEvent, seedThreadLog } from '../../../packages/server/src/threads/log.ts'
import { demoProject, exec, HOUR, MINUTE, MODEL, runScenario, seedEpic, timedLog } from '../_fixtures/drive-seed.ts'

const TAGS = 'Notes could have tags, and the list could filter by them.'

/** The lead of a Notes Sync feature, which parked a draft of its own through the real tool. */
async function leadParksADraft(ctx: AppCtx, project: Project, epicId: string): Promise<void> {
  const feature = await createFeature(ctx, { projectId: project.id, title: 'Conflict handling', oneLiner: 'When two devices edit one note, keep both edits.' })
  exec(ctx, 'UPDATE features SET chat_id = ? WHERE id = ?', epicId, feature.id)
  const lead = createSessionRow(ctx, { featureId: feature.id, kind: 'chat', worktreePath: worktreeDir(project.id, feature.slug), model: MODEL })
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

/**
 * A New chat (an unnamed project chat) whose one turn ended on a routing card.
 * A notes card's chat is shaped as the Notes card's Triage door opens one
 * (`launchProjectSession`, purpose `triage`): titled by its note count, opened
 * by runcastle's kickoff, which the human reads as "Routing N open notes".
 */
function newChatWithCard(
  ctx: AppCtx,
  project: Project,
  at: number,
  asked: string,
  answered: string,
  card: { notes: boolean; pieces: RoutePiece[] },
): void {
  const row = createSessionRow(ctx, { projectId: project.id, kind: 'project', worktreePath: project.repoPath, model: MODEL })
  exec(ctx, 'UPDATE sessions SET created_at = ? WHERE id = ?', at, row.id)
  markSessionEnded(ctx, row.id)
  const counted = `${card.pieces.length} open notes`
  if (card.notes) setSessionTitle(ctx, row.id, counted)
  const prompt: ThreadEventBody = card.notes
    ? { type: 'prompt', id: 'p_1', text: asked, source: 'runcastle', display: { summary: `Routing ${counted}` } }
    : { type: 'prompt', id: 'p_1', text: asked, source: 'human' }
  const bodies: [number, ThreadEventBody][] = [
    [0, prompt],
    [1, { type: 'turn_started' }],
    [20, { type: 'agent_text', messageId: 'm_1', text: answered }],
    [21, { type: 'routing_proposed', routingId: `route_${row.id}`, ...card }],
    [22, { type: 'turn_ended', reason: 'end_turn' }],
  ]
  seedThreadLog(row.id, timedLog(at, bodies))
}

function piece(id: string, title: string, words: string, home: RoutePiece['home'], why: string, noteIds?: string[]): RoutePiece {
  return { id, title, why, words, brief: words, oneLiner: title, epicName: title, home, ...(noteIds ? { noteIds } : {}) }
}

/** The two epics, Notes Sync's tags answer and the parked draft: seeded once per drive. Returns the epics' ids. */
async function seedEpics(ctx: AppCtx, project: Project, now: number): Promise<{ search: string; sync: string }> {
  const known = projectSessions(ctx, project.id, 'project')
  const search0 = known.find((r) => r.epicColor === 'green')
  const sync0 = known.find((r) => r.epicColor === 'teal')
  if (search0 && sync0) return { search: search0.id, sync: sync0.id }

  const search = seedEpic(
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
        [620, { type: 'agent_text', messageId: 'm_2', text: `Tags are not sync work, so they do not belong in this epic. ${link} and runcastle finds it a home.` }],
        [621, { type: 'turn_ended', reason: 'end_turn' }],
      ],
    },
    now,
  )
  await leadParksADraft(ctx, project, sync)
  return { search, sync }
}

/** The two New chats waiting on routing cards: seeded again on a later run once neither is left open. */
function seedCards(ctx: AppCtx, project: Project, { search, sync }: { search: string; sync: string }, now: number): void {
  const open = projectSessions(ctx, project.id, 'project').filter((r) => !r.epicColor && !r.hidden)
  if (open.length > 0) return
  newChatWithCard(
    ctx,
    project,
    now - 30 * MINUTE,
    'Search should highlight what matched, and sync should show when it last ran.',
    'Two pieces, each with an epic already: the highlighting goes to Search, the last-synced line to Notes Sync.',
    {
      notes: false,
      pieces: [
        piece('p1', 'Highlight matches', 'Search should highlight what matched.', { kind: 'epic', chatId: search }, 'Search owns how results read.'),
        piece('p2', 'Last synced line', 'Sync should show when it last ran.', { kind: 'epic', chatId: sync }, 'Notes Sync owns what sync shows.'),
      ],
    },
  )
  const stale = [addNote(ctx, project.id, 'The old export menu has a typo.'), addNote(ctx, project.id, 'Remember to try the beta on a tablet.')]
  newChatWithCard(
    ctx,
    project,
    now - 10 * MINUTE,
    'Route these open notes, one routing card row per note.',
    'Both notes are already handled or not work: the typo went with the old menu, and the tablet is a reminder. I would set both aside.',
    {
      notes: true,
      pieces: stale.map((note, k) =>
        piece(`n${k + 1}`, note.text, note.text, { kind: 'dismiss' }, k === 0 ? 'The old menu is gone.' : 'A reminder, not work.', [note.id]),
      ),
    },
  )
}

async function seed(ctx: AppCtx, dataDir: string): Promise<string> {
  const project = await demoProject(ctx, dataDir, 'new-work-demo')
  const now = Date.now()
  const epics = await seedEpics(ctx, project, now)
  seedCards(ctx, project, epics, now)
  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(epics.sync)}`
}

await runScenario('new-work-finds-its-own-home', seed)
