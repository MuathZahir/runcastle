import type { ProjectNote, ReviewPackage } from '@runcastle/core'
import type { FeatureListItem, RouterOutputs } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from '../test/fixtures'

/**
 * Sample data for the README's pictures (readme-shots.tsx): shiplog, a tiny
 * ship-journal app, in a project called runcastle-demo. Every feature, worker,
 * chat, note and picture here is made up.
 */

const now = Date.now()
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const PROJECT_NAME = 'runcastle-demo'
export const REPO_PATH = '/home/you/code/shiplog'

type Full = RouterOutputs['feature']['get']
type Need = NonNullable<FeatureListItem['need']>
export type ListedWorker = RouterOutputs['worker']['list'][number]

const need = (why: string, threadId: string, ago: number): Need => ({ why, since: now - ago, threadId, by: 'agent' })

/** The moment Entry tags is at: its design waits, the agent says what it builds, its workers build, the review is in. */
export type TagsStage = 'design' | 'plan' | 'workers' | 'review'

// ---------------------------------------------------------------------------
// Entry tags — the feature every feature shot opens.

export const TAGS = { id: 'feat_tags', slug: 'entry-tags', title: 'Entry tags' }
const TAGS_LEAD = 'tags_main'
const READY = need('Ready to test · Tag an entry and filter the feed by it', TAGS_LEAD, 8 * MIN)
const DESIGN_WAIT = need('Approve the tags design', TAGS_LEAD, 3 * MIN)

/** Entry tags' need at `stage`: its design waits, or its result does. */
const tagsNeed = (stage: TagsStage | null): Need | null => (stage === 'design' ? DESIGN_WAIT : stage === 'review' || stage === null ? READY : null)

export function tagsFull(stage: TagsStage): Full {
  return {
    feature: {
      ...listItem({ id: TAGS.id, slug: TAGS.slug, status: 'active', lastActivityAt: now - 2 * MIN, involvement: 'designsAndResult' }),
      title: TAGS.title,
      oneLiner: 'Tag an entry, and filter the feed by tag.',
      branch: `feature/${TAGS.slug}`,
      createdAt: now - 2 * HOUR,
    },
    tickets: [],
    sessions: [],
    runs: [],
    docs: [{ relPath: 'brief.md', title: 'Brief', updatedAt: now - 70 * MIN }],
    preview: null,
    dependsOn: [],
    blocks: [],
    upNextProblem: null,
    working: stage === 'plan' || stage === 'workers',
    need: tagsNeed(stage),
    limitUntil: null,
  } as unknown as Full
}

/** The agent's declare_ready, once the review is in: what puts Start test drive in the header. */
export const tagsDeclarations = (stage: TagsStage) =>
  stage === 'review' ? [{ id: 'rd1', featureId: TAGS.id, runId: null, scenario: 'Tag an entry and filter the feed by it', scenarios: null, createdAt: now - 8 * MIN }] : []

/** A made-up screenshot of shiplog, at a desktop's proportions. */
function picture(heading: string, rows: { mood: 'win' | 'grind' | 'block'; tags?: string[] }[], extra = ''): string {
  const moodFill = { win: ['#173a26', '#5fd08a'], grind: ['#3b3214', '#e6c35c'], block: ['#3d1c1f', '#f08a8f'] }
  const cards = rows
    .map((r, i) => {
      const y = 330 + i * 130
      const [bg, fg] = moodFill[r.mood]
      const chips = (r.tags ?? [])
        .map((t, j) => `<rect x="${640 + j * 130}" y="${y + 24}" width="118" height="30" rx="15" fill="#22324d"/><text x="${699 + j * 130}" y="${y + 45}" fill="#8db4ff" font-size="17" text-anchor="middle">#${t}</text>`)
        .join('')
      return `<rect x="380" y="${y}" width="680" height="112" rx="14" fill="#1c1f26" stroke="#2c3039"/><rect x="404" y="${y + 24}" width="70" height="26" rx="6" fill="${bg}"/><text x="439" y="${y + 43}" fill="${fg}" font-size="14" font-weight="700" text-anchor="middle">${r.mood.toUpperCase()}</text>${chips}<rect x="404" y="${y + 66}" width="${420 - i * 40}" height="14" rx="4" fill="#3a4150"/>`
    })
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 1440 900" font-family="system-ui, sans-serif">
<rect width="1440" height="900" fill="#15171c"/>
<text x="380" y="118" fill="#e8e9ec" font-size="48" font-weight="700">${heading}</text>
<rect x="380" y="150" width="680" height="76" rx="12" fill="#1c1f26" stroke="#2c3039"/>
<rect x="380" y="244" width="130" height="48" rx="10" fill="#1c1f26" stroke="#2c3039"/>
<rect x="522" y="244" width="96" height="48" rx="10" fill="#3b82f6"/>
${cards}${extra}
</svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

let shotN = 0
const shot = (caption: string, src: string) => ({ id: `shot_${++shotN}`, src, caption })

const TAGGED = [
  { mood: 'win' as const, tags: ['release', 'export'] },
  { mood: 'grind' as const, tags: ['bug'] },
  { mood: 'block' as const },
]
const SUGGEST =
  '<rect x="640" y="354" width="260" height="150" rx="10" fill="#232731" stroke="#363b47"/><text x="664" y="392" fill="#e8e9ec" font-size="18">#release</text><text x="664" y="432" fill="#9aa0ab" font-size="18">#refactor</text><text x="664" y="472" fill="#9aa0ab" font-size="18">#research</text>'

export const TAGS_PACKAGE: ReviewPackage = {
  ticketId: 'worker_review',
  featureId: TAGS.id,
  seq: null,
  round: null,
  passKind: 'review',
  verdict: 'Verified on a test drive: tags add, suggest and filter as the brief asks. Checks 2 of 2 passed. No defects found.',
  account:
    'Tagging an entry works from the entry itself, and typing a tag suggests the ones already in use. The feed filters by one tag or several, and the filter survives a reload. Both checks (unit tests, typecheck) passed on this build.',
  commitsSince: 0,
  hasWalkthrough: true,
  decidedWithoutYou: [
    { n: 3, title: 'Suggestions come from tags you already used' },
    { n: 4, title: 'A tag is one word, lower case' },
    { n: 5, title: 'Several tags narrow the feed (AND, not OR)' },
  ],
  groups: [
    {
      id: 'g1',
      name: 'Tagging an entry',
      file: '.runcastle/scenarios/tag-an-entry.ts',
      check: 'Type a few letters: the tags you already use come up first.',
      shots: [
        shot('Typing a tag suggests the ones already in use', picture('shiplog', [{ mood: 'win', tags: ['re'] }, { mood: 'grind' }, { mood: 'block' }], SUGGEST)),
        shot('The tag shows as a chip on the entry', picture('shiplog', TAGGED)),
      ],
      calls: [],
    },
    {
      id: 'g2',
      name: 'Filtering the feed',
      file: '.runcastle/scenarios/filter-by-tags.ts',
      check: 'Pick two tags, then reload: the feed stays narrowed.',
      shots: [
        shot('The feed filtered to #release', picture('#release', [{ mood: 'win', tags: ['release', 'export'] }, { mood: 'win', tags: ['release'] }])),
      ],
      calls: [],
    },
    {
      id: 'g3',
      name: 'A tag with spaces',
      file: '.runcastle/scenarios/tag-with-spaces.ts',
      check: 'Type two words as one tag: it is refused, with a line saying why.',
      shots: [shot('A tag with spaces is refused, with a line saying why', picture('shiplog', TAGGED))],
      calls: [],
    },
  ],
  findings: [],
  empty: null,
}

// ---------------------------------------------------------------------------
// The sidebar's features, and the workers nested under them.

export const RT = { id: 'feat_rt', slug: 'realtime-team-collaboration', title: 'Realtime team collaboration' }

function f(id: string, title: string, over: Partial<FeatureListItem>, ago: number): FeatureListItem {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return { ...listItem({ id, slug, lastActivityAt: now - ago, ...over }), title, branch: `feature/${slug}`, ...over } as FeatureListItem
}

/** Every feature of the project, with Entry tags at `stage` (none open: the orchestrator's shots). */
export function features(stage: TagsStage | null): FeatureListItem[] {
  const tags: Partial<FeatureListItem> = stage === 'plan' || stage === 'workers' ? { working: true } : { need: tagsNeed(stage) }
  return [
    f(RT.id, RT.title, { working: true, workerProgress: { counted: 5, landed: 2 } }, 3 * MIN),
    f('feat_empty', 'Clarify the empty entry error', { need: need('Block an empty entry, or warn?', 'empty_main', 12 * MIN) }, 12 * MIN),
    f(TAGS.id, TAGS.title, { ...tags, involvement: 'designsAndResult' }, 2 * MIN),
    f('feat_digest', 'Weekly digest email', { working: true }, 26 * MIN),
    f('feat_search', 'Search entries by text', { status: 'draft' }, 2 * DAY),
    f('feat_csv', 'Export entries as CSV', { status: 'draft' }, 3 * DAY),
    ...['Streak counter', 'Keyboard shortcuts', 'Markdown export', 'Entry feed', 'Mood filter'].map((t, i) =>
      f(`feat_s${i}`, t, { status: 'shipped' }, (5 + i * 3) * DAY),
    ),
  ]
}

function worker(featureId: string, id: string, label: string, purpose: string, status: string, model: string, born: number): ListedWorker {
  const slug = featureId === TAGS.id ? TAGS.slug : RT.slug
  return {
    id,
    featureId,
    projectId: 'proj_1',
    label,
    purpose,
    kind: 'on-its-own',
    goal: purpose,
    doneWhen: '',
    status,
    startedBy: 'lead',
    model,
    runtime: model.startsWith('gpt') ? 'codex' : 'claude-code',
    branch: `feature/${slug}--${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    featureBranch: `feature/${slug}`,
    failure: null,
    createdAt: now - born,
    updatedAt: now - 2 * MIN,
    need: null,
    turnRunning: status === 'working',
    heldBy: null,
    previewPath: null,
  } as unknown as ListedWorker
}

/** The two parts the plan hands to workers; the agent builds the tags table itself. */
const CHIPS = { id: 'worker_chips', label: 'Tag chips', purpose: 'Tag chips on an entry: add, suggest, remove (on 6 Sol)', model: 'gpt-6-sol' }
const FILTER = { id: 'worker_filter', label: 'Tag filter', purpose: 'Filter the feed by one or more tags (on Sonnet 5.5)', model: 'claude-sonnet-5-5' }

/** Every worker of the project, Entry tags' at `stage`. */
export function workers(stage: TagsStage | null): ListedWorker[] {
  const tags =
    stage === 'plan' || stage === 'design'
      ? []
      : [CHIPS, FILTER].map((w, i) => worker(TAGS.id, w.id, w.label, w.purpose, stage === 'workers' ? 'working' : 'landed', w.model, (16 - i) * MIN))
  return [
    ...tags,
    worker(RT.id, 'worker_presence', 'Presence', 'Heartbeat, idle and the avatar stack', 'working', 'claude-sonnet-5-5', 40 * MIN),
    worker(RT.id, 'worker_mentions', 'Mentions', 'Mention tokens and the composer typeahead', 'working', 'gpt-6-sol', 34 * MIN),
  ]
}

// ---------------------------------------------------------------------------
// Chats.

function chat(id: string, title: string, ago: number, state: ThreadEntry['state'] = 'idle', role: ThreadEntry['role'] = 'project', waits: Need | null = null): ThreadEntry {
  return { id, title, role, state, createdAt: now - ago - 20 * MIN, updatedAt: now - ago, runtime: 'claude-code', need: waits }
}

export const ORCH_CHATS: ThreadEntry[] = [
  chat('c1', 'Shared team feed with a Friday recap', 2 * MIN, 'idle', 'project', need('Is one install one team?', 'c1', 2 * MIN)),
  chat('c2', 'Triage the notes from Tuesday’s drive', 3 * HOUR),
  chat('c3', 'Why does the feed jump on reload?', 26 * HOUR),
  chat('c4', 'Plan the tags rollout', 2 * DAY),
  chat('c5', 'Cut the v1 launch list', 4 * DAY),
  chat('c6', 'Streak counter: what counts as a day?', 9 * DAY),
]

type Ev = Record<string, unknown>
let evI = 0
const ev = (at: number, body: Ev): Ev => ({ i: evI++, at, ...body })
const tool = (at: number, id: string, kind: string, title: string): Ev => ev(at, { type: 'tool', call: { id, kind, title, status: 'completed' } })

/** The orchestrator, given an idea for a shared team feed with a Friday recap. */
export const ORCH_LOG: Ev[] = [
  ev(now - 4 * MIN, {
    type: 'prompt',
    id: 'p1',
    source: 'human',
    text: 'I want shiplog to work for small teams: everyone posts to one shared feed, you can see who did what, and on Friday the whole team gets a recap email of what shipped.',
  }),
  ev(now - 4 * MIN, { type: 'turn_started' }),
  tool(now - 4 * MIN, 't1', 'other', 'list_features'),
  tool(now - 4 * MIN, 't2', 'other', 'get_feature_context realtime-team-collaboration'),
  tool(now - 4 * MIN, 't3', 'other', 'get_feature_context weekly-digest-email'),
  tool(now - 3 * MIN, 't4', 'read', 'docs/features/realtime-team-collaboration/brief.md'),
  tool(now - 3 * MIN, 't5', 'read', 'docs/features/weekly-digest-email/brief.md'),
  ev(now - 2 * MIN, {
    type: 'agent_text',
    messageId: 'm1',
    text: [
      'I checked what is built and in flight first: about two-thirds of this already exists.',
      '',
      '**What already covers it**',
      '',
      '- **The shared feed and "who did what"** is mostly *Realtime team collaboration*, which its workers are building now. It gives one workspace, a name and colour per person, and an Activity tab you can filter by person.',
      '- **The Friday email** sits next to *Weekly digest email*, which its agent is working on. That one is a personal digest: one recipient, Tuesday 9 AM. Several recipients and a real email provider are both out of its scope.',
      '',
      '**What neither covers**',
      '',
      '1. Entries have no author. The Activity tab will say "Sam created an entry", but the feed itself still won’t show who posted what.',
      '2. Nobody has an email address. Realtime’s identity is just a name and a colour, so a recap has nowhere to go.',
      '3. A team recap is a different email from the personal digest, but it can share the sending code.',
      '',
      'First question, since it decides whether there is a big foundation feature in this: **what does "team" mean here?**',
      '',
      '- **One install is one team** (my recommendation). No login; each person adds an email to the name they already have. This matches Realtime’s "one workspace" and keeps the gap to a thin feature.',
      '- **Real accounts.** Signup, login, maybe several teams per install. That is its own large feature everything else would wait on.',
      '',
      'Which is it?',
    ].join('\n'),
  }),
  ev(now - 2 * MIN, { type: 'turn_ended', reason: 'end_turn' }),
]

const PLAN_TEXT = [
  'Here is what I will build:',
  '',
  '1. **A tags table** and the entry-to-tag link, which I do myself',
  '2. **Tag chips** on an entry: add, suggest, remove, by a worker',
  '3. **Filter the feed** by one or more tags, by a second worker',
  '',
  'Decided without you: **suggestions come from tags you already used**, not from the entry’s text. Tell me if you want that changed.',
  '',
  'Starting now. A review test drives it before you try it.',
].join('\n')

/** Entry tags' lead chat, up to `stage`. */
export function tagsLog(stage: TagsStage): Ev[] {
  if (stage === 'design') return designLog()
  // At the plan moment the turn is a few minutes old, not half an hour.
  const now = stage === 'plan' ? Date.now() + 28 * MIN - 2 * MIN : Date.now()
  const plan: Ev[] = [
    ev(now - 34 * MIN, { type: 'prompt', id: 'tp1', source: 'human', text: 'Let me tag entries and filter the feed by one or more tags.' }),
    ev(now - 34 * MIN, { type: 'turn_started' }),
    tool(now - 33 * MIN, 'tt1', 'read', 'docs/features/entry-tags/brief.md'),
    tool(now - 33 * MIN, 'tt2', 'read', 'src/components/EntryCard.tsx'),
    tool(now - 32 * MIN, 'tt3', 'read', 'src/db/schema.ts'),
    tool(now - 31 * MIN, 'tt4', 'search', 'entries feed filter'),
    ev(now - 30 * MIN, { type: 'agent_text', messageId: 'tm1', text: PLAN_TEXT }),
    tool(now - 29 * MIN, 'tt5', 'edit', 'src/db/schema.ts'),
    tool(now - 28 * MIN, 'tt6', 'edit', 'src/db/tags.ts'),
  ]
  if (stage === 'plan') return plan
  const workersAt: Ev[] = [
    ...plan,
    tool(now - 22 * MIN, 'tt7', 'edit', 'src/db/tags.test.ts'),
    tool(now - 18 * MIN, 'tt8', 'execute', 'bun test src/db'),
    ev(now - 17 * MIN, { type: 'worker_started', workerId: CHIPS.id, label: CHIPS.label, purpose: CHIPS.purpose, kind: 'on-its-own' }),
    ev(now - 16 * MIN, { type: 'worker_started', workerId: FILTER.id, label: FILTER.label, purpose: FILTER.purpose, kind: 'on-its-own' }),
    ev(now - 16 * MIN, {
      type: 'agent_text',
      messageId: 'tm2',
      text: 'The tags table is in and its tests pass. Both workers are building on top of it; each lands its part on the feature’s branch when its tests pass.',
    }),
    ev(now - 16 * MIN, { type: 'turn_ended', reason: 'end_turn' }),
  ]
  if (stage === 'workers') return workersAt
  return [
    ...workersAt,
    ev(now - 9 * MIN, { type: 'prompt', id: 'tp2', source: 'runcastle', text: 'The review finished: verified on a test drive, no defects.' }),
    ev(now - 9 * MIN, { type: 'turn_started' }),
    tool(now - 9 * MIN, 'tt9', 'other', 'show_review_package'),
    ev(now - 8 * MIN, { type: 'review_package', ticketId: TAGS_PACKAGE.ticketId, featureId: TAGS.id }),
    ev(now - 8 * MIN, {
      type: 'agent_text',
      messageId: 'tm3',
      text: 'Both parts landed, and the review test drove the result: tagging, suggestions and the feed filter all work, and both checks passed. The walkthrough is in the package below.\n\nIt’s ready for you to try. Start the test drive, or merge it.',
    }),
    ev(now - 8 * MIN, { type: 'turn_ended', reason: 'end_turn' }),
  ]
}

/** The design the lead shows before it builds: shiplog's feed with tags, its states on a switcher inside the page. */
export const TAGS_DESIGN = { id: 'design_feed', title: 'Tags on the feed', path: '/preview/tags.html' }

export const tagsDesigns = (state: 'waiting' | 'approved' = 'waiting') => [
  {
    ...TAGS_DESIGN,
    state,
    ...(state === 'approved' ? { approvedBy: 'human' as const } : {}),
    isNew: false,
    shownAt: now - 3 * MIN,
    report: { state: 'feed', tweaks: {} },
  },
]

/** Entry tags' lead chat while its design waits: read, drew it, showed it. `ago` moves it all earlier. */
function designLog(ago = 0): Ev[] {
  const now = Date.now() - ago
  return [
    ev(now - 14 * MIN, { type: 'prompt', id: 'td1', source: 'human', text: 'Let me tag entries and filter the feed by one or more tags.' }),
    ev(now - 14 * MIN, { type: 'turn_started' }),
    tool(now - 13 * MIN, 'td2', 'read', 'docs/features/entry-tags/brief.md'),
    tool(now - 13 * MIN, 'td3', 'read', 'src/components/EntryCard.tsx'),
    tool(now - 12 * MIN, 'td4', 'read', 'src/components/Feed.tsx'),
    tool(now - 7 * MIN, 'td5', 'edit', 'preview/tags.html'),
    tool(now - 4 * MIN, 'td6', 'other', 'show_design Tags on the feed'),
    ev(now - 3 * MIN, { type: 'design_shown', designId: TAGS_DESIGN.id, featureId: TAGS.id }),
    ev(now - 3 * MIN, {
      type: 'agent_text',
      messageId: 'td7',
      text: [
        'Before I build, here is how tags look on the feed. The switcher in the corner walks its four states: the feed, adding a tag, a filtered feed, and a filter with no matches.',
        '',
        'Approve it and I start building, or tell me what to change.',
      ].join('\n'),
    }),
    ev(now - 3 * MIN, { type: 'turn_ended', reason: 'end_turn' }),
  ]
}

/**
 * The involve picture's chat: the design approved, then the plan, the turn
 * running. Long enough that the plan sits low in the chat, clear of the menu.
 */
export function involveLog(): Ev[] {
  const shown = designLog(10 * MIN)
  return [
    ...shown,
    ev(now - 6 * MIN, { type: 'prompt', id: 'ti1', source: 'human', text: 'Approved. Go ahead.' }),
    ev(now - 6 * MIN, { type: 'turn_started' }),
    tool(now - 6 * MIN, 'ti2', 'read', 'src/db/schema.ts'),
    tool(now - 5 * MIN, 'ti3', 'search', 'entries feed filter'),
    ev(now - 5 * MIN, { type: 'agent_text', messageId: 'ti4', text: PLAN_TEXT }),
    tool(now - 4 * MIN, 'ti5', 'edit', 'src/db/schema.ts'),
    tool(now - 3 * MIN, 'ti6', 'edit', 'src/db/tags.ts'),
  ]
}

export function featureChats(stage: TagsStage): Record<string, ThreadEntry[]> {
  return {
    [TAGS.id]: [
      chat(TAGS_LEAD, 'Tags on entries', stage === 'review' ? 8 * MIN : 2 * MIN, stage === 'plan' ? 'working' : 'idle', 'main', tagsNeed(stage)),
    ],
  }
}

// ---------------------------------------------------------------------------
// Notes.

const note = (id: string, text: string, ago: number, extra: Partial<ProjectNote> = {}): ProjectNote => ({
  id,
  projectId: 'proj_1',
  text,
  status: 'open',
  createdAt: now - ago,
  updatedAt: now - ago,
  ...extra,
})

/** Three open notes, from before today's drive. */
export const OPEN_NOTES: ProjectNote[] = [
  note('n1', 'The empty feed says "No entries" while it is still loading. Show a skeleton instead.', 33 * MIN, { driveBranch: 'main', driveCommit: '950d42c' }),
  note('n2', 'Mood chips wrap onto a second line at phone width.', 56 * MIN, { driveBranch: 'main', driveCommit: '950d42c' }),
  note('n3', 'Let me press N anywhere to start a new entry.', 3 * HOUR),
  note('n4', 'Streak counter resets at midnight UTC, not local midnight', 2 * DAY, { status: 'triaged', outcome: 'routed into' }),
]

/** The note just taken on this drive. */
export const DRIVE_NOTE: ProjectNote = note('n0', '"Log it" stays enabled with an empty box, and posting it adds a blank entry.', 1 * MIN, {
  driveBranch: 'main',
  driveCommit: '950d42c',
})

export const DRIVE_STARTED_AT = now - 9 * MIN

// ---------------------------------------------------------------------------
// Evening reminder — the questions picture: its lead works and asks as it goes.

export const REMIND = { id: 'feat_remind', slug: 'evening-reminder', title: 'Evening reminder' }
const REMIND_LEAD = 'remind_main'
/** Two of its three questions still open; quiet, as a pushed question's need is while the agent works. */
const QUESTIONS: Need = { why: '2 questions', since: now - 1 * MIN, threadId: REMIND_LEAD, by: 'agent', quiet: true }

export function remindFull(): Full {
  return {
    ...tagsFull('plan'),
    feature: {
      ...listItem({ id: REMIND.id, slug: REMIND.slug, status: 'active', lastActivityAt: now - 1 * MIN, involvement: 'everything' }),
      title: REMIND.title,
      oneLiner: 'Remind me in the evening when I have not logged anything that day.',
      branch: `feature/${REMIND.slug}`,
      createdAt: now - 40 * MIN,
    },
    working: true,
    need: QUESTIONS,
  } as unknown as Full
}

/** The project's features with Evening reminder first, waiting on two questions while it works. */
export function remindFeatures(): FeatureListItem[] {
  return [f(REMIND.id, REMIND.title, { working: true, need: QUESTIONS, involvement: 'everything' }, 1 * MIN), ...features('workers')]
}

export const remindChats = (): Record<string, ThreadEntry[]> => ({
  [REMIND.id]: [chat(REMIND_LEAD, 'Evening reminder', 1 * MIN, 'working', 'main', QUESTIONS)],
})

/** Its lead's chat: three questions pushed between its work, the first answered, a file being edited now. */
export function remindLog(): Ev[] {
  const t = now - 9 * MIN
  return [
    ev(t, { type: 'prompt', id: 'rp1', source: 'human', text: 'Remind me in the evening if I haven’t logged anything that day.' }),
    ev(t, { type: 'turn_started' }),
    ev(t + 0.2 * MIN, { type: 'agent_text', messageId: 'rm1', text: 'I’ll read how entries and settings work, and ask as questions come up.' }),
    tool(t + 0.5 * MIN, 'rt1', 'read', 'docs/features/evening-reminder/brief.md'),
    tool(t + 0.8 * MIN, 'rt2', 'read', 'src/settings/store.ts'),
    tool(t + 1 * MIN, 'rt3', 'read', 'src/db/schema.ts'),
    ev(t + 1.5 * MIN, {
      type: 'question_pushed',
      id: 'q_time',
      title: 'Reminder time',
      question: 'When should the reminder go out?',
      context: 'Most entries are logged between 5 and 7 PM, so a reminder before then would nag.',
      pick: { answer: '8 PM local time' },
      options: [{ label: '8 PM local time' }, { label: '9 PM local time' }, { label: 'A time I pick in settings' }],
    }),
    tool(t + 2 * MIN, 'rt4', 'search', 'notification permission'),
    ev(t + 2.5 * MIN, {
      type: 'question_pushed',
      id: 'q_channel',
      title: 'How it reaches you',
      question: 'How should the reminder reach you?',
      context:
        'shiplog has **no accounts and no email** today. A browser notification needs one permission prompt and nothing else.\n\nEmail needs an address field and a mail service, about a day more work.',
      pick: { answer: 'Browser notification' },
      options: [
        { label: 'Browser notification', description: 'One permission prompt, no setup' },
        { label: 'Email', description: 'Adds an address field and a mail service' },
        { label: 'Both', description: 'Notification first, email as a fallback' },
      ],
    }),
    ev(t + 3 * MIN, {
      type: 'question_pushed',
      id: 'q_weekend',
      title: 'Weekends',
      question: 'Should it remind you on weekends too?',
      context: 'A streak counts every day, weekends included.',
      pick: { answer: 'Yes, every day' },
      options: [{ label: 'Yes, every day' }, { label: 'Weekdays only' }],
    }),
    ev(t + 5 * MIN, { type: 'question_answered', id: 'q_time', answer: { kind: 'option', label: '8 PM local time' } }),
    ev(t + 5 * MIN, {
      type: 'prompt',
      id: 'rp2',
      source: 'human',
      text: 'Answer to your question q_time ("Reminder time"): 8 PM local time.',
      display: { question: { id: 'q_time' } },
    }),
    tool(t + 6 * MIN, 'rt5', 'edit', 'src/db/schema.ts'),
    tool(t + 7 * MIN, 'rt6', 'execute', 'bun test src/db'),
    ev(t + 7.5 * MIN, { type: 'agent_text', messageId: 'rm2', text: '8 PM it is. The schedule is in; now the check for "nothing logged today".' }),
    ev(t + 8 * MIN, { type: 'tool', call: { id: 'rt7', kind: 'edit', title: 'src/reminders/schedule.ts', status: 'in_progress' } }),
  ]
}
