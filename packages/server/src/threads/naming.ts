import { DEFAULT_RUNTIME, isQuestionAnswerPrompt, liveEvents, type SessionRow, type ThreadEvent } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { deriveTitle } from '../services/conversations'
import { tryGetFeature } from '../services/repo'

/**
 * What a thread is called (chat-as-web-components decision 14): by what it is
 * about, never by its kind, and never by runcastle's own words.
 *
 * A title the runtime generates summarises the conversation's start, and once
 * runcastle's opening or a kickoff reached the conversation — sent alone, held
 * for the human's first message (decision 12), riding a resumed chat's prompt,
 * or begun in a terminal before the log — that start is runcastle's words. A
 * feature's thread then keeps the human's first message. An Orchestrator chat
 * takes the title anyway, for it is mostly about its subject, unless the title
 * only names the session (the-sidebar-shows-only-active-threads decisions 5, 6).
 */

/** What the project's one lasting orchestrator chat is called, always (one-lasting-orchestrator-chat). */
export const ORCHESTRATOR_NAME = 'Orchestrator'

/** What a thread with nothing said in it yet is called. */
export const NEW_CHAT_NAME = 'New chat'

/**
 * Whether the runtime's generated title may name the thread. Always on an
 * Orchestrator chat. Otherwise only when the human's own words are all runcastle
 * ever said to that conversation — no prompt of runcastle's, and nothing it
 * `briefed` the agent with besides. A command (Compact now) is no prompt of
 * anyone's.
 */
export function runtimeMayName(row: Pick<SessionRow, 'kind'>, events: readonly ThreadEvent[]): boolean {
  if (row.kind === 'project') return true
  if (events.some((e) => e.type === 'briefed')) return false
  const said = events.filter((e) => e.type === 'prompt' && !e.hidden)
  return said.length > 0 && said.every((e) => e.type === 'prompt' && e.source === 'human')
}

/** What a generated title says when it names an Orchestrator chat's session, not its subject. */
const NAMES_THE_SESSION = /project session|orchestrator session|project skill|resume conversation/i

/** Whether a generated title says what the thread is about; this runs on Orchestrator chats only. */
export function namesItsSubject(row: Pick<SessionRow, 'kind'>, title: string): boolean {
  return row.kind !== 'project' || !NAMES_THE_SESSION.test(title)
}

/** What the thread's feature is called, for a main chat nobody has written in. */
export interface ThreadAbout {
  featureTitle?: string
}

/** The {@link ThreadAbout} of a row's feature; nothing for a project's thread. */
export function threadAbout(ctx: AppCtx, featureId: string | null | undefined): ThreadAbout {
  const feature = featureId ? tryGetFeature(ctx, featureId) : null
  return feature ? { featureTitle: feature.title } : {}
}

/**
 * A thread nobody has said anything in, named for what it is doing: planning
 * while a self-planning run is on, else a feature's main chat is named after
 * its feature, and an errand thread after its errand.
 */
function errandName(row: SessionRow, events: readonly ThreadEvent[], about: ThreadAbout): string | null {
  // The run clears the purpose as it ends (`lifecycle.ts`), finished or stopped.
  if (row.purpose === 'self-plan') return 'Planning automatically'
  if (row.kind === 'chat' && about.featureTitle) return about.featureTitle
  if (row.kind === 'scenario') return row.purpose === 'scenario-setup' ? 'Scenario: setting scenarios up' : 'Scenario: writing scenarios'
  if (row.kind === 'drive-fix') return 'Fix: the test drive'
  if (events.some((e) => e.type === 'prompt' && e.source === 'runcastle' && !e.hidden)) return 'Working by itself'
  return null
}

/** The human's first message, cleaned and shortened; null before they wrote. */
function firstMessage(row: SessionRow, events: readonly ThreadEvent[]): string | null {
  // A message a rewind cut away no longer names the thread.
  // An answer to a pushed question is runcastle's wording of it: never the thread's name.
  const said = liveEvents(events).flatMap((e) =>
    e.type === 'prompt' && e.source === 'human' && !isQuestionAnswerPrompt(e) ? [{ role: 'user' as const, text: e.text }] : [],
  )
  return deriveTitle(said, row.runtime ?? DEFAULT_RUNTIME, row.kind)
}

/** The names someone gave a thread on purpose: the human's rename, and the Orchestrator's own (its epic's name). */
export interface GivenNames {
  renamed?: string
  epicName?: string
}

/**
 * The latest rename the human gave, and the latest name the Orchestrator gave
 * its own chat (`name_epic`, the one-off naming pass). A branch's log begins
 * with its parent's, whose names are the parent's.
 */
export function givenNames(events: readonly ThreadEvent[]): GivenNames {
  let renamed: string | undefined
  let epicName: string | undefined
  // From the end, copying nothing: a list asks this of every chat, and a long log holds a hundred thousand events.
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!
    if (e.type === 'branched') break
    if (e.type !== 'title') continue
    if (e.renamed) renamed ??= e.title
    if (e.by === 'orchestrator') epicName ??= e.title
  }
  return { ...(renamed ? { renamed } : {}), ...(epicName ? { epicName } : {}) }
}

/**
 * A logged thread's name. The project's orchestrator is always {@link ORCHESTRATOR_NAME}.
 * Any other: the human's rename, which wins over everything; then
 * the name the Orchestrator gave its own chat (no generated title outranks it); a
 * branch's "Branch of <parent>" until the human writes in it, then its own
 * first message; else the runtime's generated title when {@link runtimeMayName},
 * else the human's first message, else what it is doing, else {@link NEW_CHAT_NAME}.
 *
 * A row's title is a rename made before renames were marked, or a generated
 * title the host stored — except one that repeats a generated title the runtime
 * may not give, which an earlier host stored on the row.
 */
export function threadName(row: SessionRow, events: readonly ThreadEvent[], about: ThreadAbout = {}): string {
  if (row.orchestrator) return ORCHESTRATOR_NAME
  const { renamed, epicName } = givenNames(events)
  if (renamed) return renamed
  if (epicName) return epicName
  const branchAt = events.findLastIndex((e) => e.type === 'branched')
  const branched = events[branchAt]
  if (branched?.type === 'branched') return firstMessage(row, events.slice(branchAt + 1)) ?? `Branch of ${branched.from}`
  const mayName = runtimeMayName(row, events)
  const generated = events.flatMap((e) => (e.type === 'title' ? [e.title] : []))
  if (row.title && (!generated.includes(row.title) || (mayName && namesItsSubject(row, row.title)))) return row.title
  const title = generated.findLast((t) => namesItsSubject(row, t))
  if (mayName && title) return title
  return firstMessage(row, events) ?? errandName(row, events, about) ?? NEW_CHAT_NAME
}
