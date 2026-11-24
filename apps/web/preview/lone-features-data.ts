import type { FeatureListItem } from '../src/lib/api'
import type { Epic } from '../src/lib/feature-ui/epics'
import { epicsFrom } from '../src/lib/feature-ui/epics'
import { listItem } from '../test/fixtures'
import { now, project, type Project } from './epics-hold-work-data'

/**
 * Sample data for the new-work-finds-its-own-home sidebar design: the
 * epics-hold-their-own-work project at the human's real size, plus lone
 * features — small work the New screen made into a feature with no epic. Each
 * is its own row among the epics (decision 2), in every state a row can be in.
 */

const MIN = 60_000
const HOUR = 60 * MIN

type Lone = 'needs' | 'working' | 'idle' | 'upNext'

export function lone(id: string, title: string, state: Lone, createdAgo: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  const over: Partial<FeatureListItem> =
    state === 'needs'
      ? { need: { why: 'Ready to test', since: now - 8 * MIN, threadId: 'lead', by: 'agent' } }
      : state === 'working'
        ? { liveSession: { status: 'live', awaitingInput: false }, working: true }
        : state === 'upNext'
          ? { status: 'draft', upNext: true }
          : {}
  return {
    ...listItem({ id, slug, lastActivityAt: now - createdAgo / 2, ...over }),
    title,
    branch: `feature/${slug}`,
    chatId: null,
    createdAt: now - createdAgo,
  } as FeatureListItem
}

/** The lone features each state shows. */
export const LONE = {
  search: lone('lone_search', 'Sidebar search ignores case', 'working', 3 * HOUR),
  timeout: lone('lone_timeout', 'Drive start timeout is too short', 'needs', 7 * HOUR),
  copy: lone('lone_copy', 'Copy link on feature rows', 'idle', 30 * HOUR),
  typo: lone('lone_typo', 'Fix the settings page typos', 'upNext', 50 * MIN),
}

export type Mix = 'mixed' | 'one' | 'many' | 'none'

/** The project with the lone features a state asks for. */
export function withLone(mix: Mix): Project {
  const p = project()
  const add =
    mix === 'mixed'
      ? [LONE.search, LONE.timeout, LONE.copy]
      : mix === 'one'
        ? [LONE.search]
        : mix === 'many'
          ? [
              ...Object.values(LONE),
              lone('lone_5', 'Rename “parked” to “later”', 'idle', 40 * HOUR),
              lone('lone_6', 'Bigger hit area on the rail', 'working', 2 * HOUR),
            ]
          : []
  return { chats: p.chats, features: [...add, ...p.features] }
}

/** The sidebar's epics and lone features, as the real sidebar derives them: the listed chats are the first seven. */
export function sidebarGroups(p: Project): { epics: Epic[]; lone: FeatureListItem[] } {
  const listed = new Set(p.chats.slice(0, 7).map((t) => t.id))
  const { epics, other } = epicsFrom(p.chats, p.features, (t) => listed.has(t.id))
  return { epics, lone: other }
}

