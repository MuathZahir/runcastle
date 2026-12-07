import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { WaitingQuestion } from '../src/components/QuestionQueue'
import { listItem } from '../test/fixtures'
import { PROJECT_ID } from '../../../.runcastle/preview/shell-fakes'

/**
 * A busy project for the one queue's design page
 * (one-queue-for-every-waiting-question): two epics, four features working in
 * parallel, six questions waiting across three feature leads and one epic.
 */

const now = Date.now()
const MIN = 60_000

export const EPICS: ThreadEntry[] = [
  { id: 'epic_launch', title: 'Launch features', role: 'project', state: 'idle', createdAt: now - 3 * 86_400_000, updatedAt: now - 6 * MIN, runtime: 'claude-code', color: 'blue', icon: 'rocket', need: { why: '1 question', since: now - 6 * MIN, threadId: 'epic_launch', by: 'agent' } },
  { id: 'epic_billing', title: 'Billing that explains itself', role: 'project', state: 'working', createdAt: now - 5 * 86_400_000, updatedAt: now - 2 * MIN, runtime: 'claude-code', color: 'green', icon: 'credit-card', need: null },
]

let n = 0
function feature(title: string, chatId: string, over: Partial<FeatureListItem> = {}): FeatureListItem {
  n += 1
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return {
    ...listItem({ id: `feat_q${n}`, slug, lastActivityAt: now - n * 7 * MIN, ...over }),
    branch: `feature/${slug}`,
    title,
    chatId,
    ...over,
  } as FeatureListItem
}

const asks = (why: string, ago: number) => ({ need: { why, since: now - ago * MIN, threadId: 'lead', by: 'agent' as const, quiet: true } })

export const FEATURES: FeatureListItem[] = [
  feature('Export notes as PDF', 'epic_launch', { working: true, ...asks('2 questions', 14) }),
  feature('Sign in with a magic link', 'epic_launch', asks('1 question', 9)),
  feature('Invoices list', 'epic_billing', { working: true, ...asks('2 questions', 4) }),
  feature('Usage meter in the header', 'epic_billing', { working: true }),
]

const feat = (i: number, epic: ThreadEntry) => {
  const f = FEATURES[i]!
  return { kind: 'feature' as const, featureId: f.id, slug: f.slug, title: f.title, epic: { threadId: epic.id, name: epic.title, ...(epic.color ? { color: epic.color } : {}), ...(epic.icon ? { icon: epic.icon } : {}) } }
}
const LAUNCH = EPICS[0]!
const BILLING = EPICS[1]!

const base = (threadId: string, at: number) => ({ threadId, projectId: PROJECT_ID, projectName: 'notes-app', at: now - at * MIN })

export const WAITING: WaitingQuestion[] = [
  {
    ...base('lead_pdf', 14),
    home: feat(0, LAUNCH),
    id: 'q1',
    title: 'Very long notes',
    question: 'What should happen when a note is too long for a sensible PDF, say over 200 pages?',
    context:
      'Rendering holds the whole document in memory: a **500-page** note takes about 40 s and 300 MB, and the request times out at **30 s** today.\n\nStreaming the pages out as they render fixes the timeout and keeps memory flat. I’d stream it: long notes are rare, and refusing one would feel broken.',
    pick: { answer: 'Export it anyway, streamed so it never times out' },
  },
  {
    ...base('lead_pdf', 13),
    home: feat(0, LAUNCH),
    id: 'q2',
    title: 'Page size',
    question: 'Which page size should the PDF use?',
    context: 'Most of your users are in Europe, a fifth in the US. Following the browser locale means nobody has to choose.',
    pick: { answer: 'Follow the browser locale' },
    options: [
      { label: 'A4', description: 'Almost everywhere outside North America' },
      { label: 'Letter', description: 'US and Canada' },
      { label: 'Follow the browser locale', description: 'A4 or Letter, from where the person is' },
    ],
  },
  {
    ...base('lead_magic', 9),
    home: feat(1, LAUNCH),
    id: 'q3',
    title: 'Link lifetime',
    question: 'How long should a sign-in link stay valid?',
    context: 'Shorter is safer if an inbox is shared; longer forgives a slow mail server. Most apps pick 15 minutes, and a used link always dies at once.',
    pick: { answer: '15 minutes, one use' },
  },
  {
    ...base('epic_launch', 6),
    home: { kind: 'epic', threadId: 'epic_launch', name: 'Launch features', color: 'blue', icon: 'rocket' },
    id: 'q4',
    title: 'Split the onboarding work',
    question: 'Should the first-run tour be its own feature, apart from the sample project?',
    context: 'They touch different screens and could ship in either order. Together they are one long review; apart, each lands as it is ready.',
    pick: { answer: 'Two features' },
  },
  {
    ...base('lead_invoices', 4),
    home: feat(2, BILLING),
    id: 'q5',
    title: 'Unpaid invoices',
    question: 'Should unpaid invoices sit at the top of the list, or in date order with the rest?',
    context: 'People open this page mostly to pay something. On top, they never scroll for it; in date order, the list reads like a statement.',
    pick: { answer: 'On top, then the rest by date' },
  },
  {
    ...base('lead_invoices', 3),
    home: feat(2, BILLING),
    id: 'q6',
    title: 'Download format',
    question: 'Which format does “Download” give?',
    pick: { answer: 'PDF' },
    options: [
      { label: 'PDF', description: 'What accountants ask for' },
      { label: 'CSV', description: 'For a spreadsheet' },
      { label: 'Both', description: 'A menu with the two' },
    ],
  },
]

/** Pushed by the invoices lead while the queue is open. */
export const ARRIVING: WaitingQuestion = {
  ...base('lead_invoices', 0),
  home: feat(2, BILLING),
  id: 'q7',
  title: 'Refunds in the list',
  question: 'Do refunds show as their own rows in the invoices list?',
  context: 'A refund today only changes its invoice’s total. As a row, it is easy to find; inside the invoice, the list stays short.',
  pick: { answer: 'Inside their invoice' },
}

/** Another project's questions, for the queue opened from the project list. */
export const ELSEWHERE: WaitingQuestion[] = [
  {
    ...base('lead_site', 22),
    projectId: 'proj_site',
    projectName: 'marketing-site',
    home: { kind: 'feature', featureId: 'feat_site', slug: 'pricing-page', title: 'Pricing page', epic: null },
    id: 'qs1',
    title: 'Yearly price',
    question: 'Should the pricing page show the yearly price first?',
    context: 'Most sign-ups pick monthly, but yearly is where the revenue is. Showing it first with the monthly beside it is the common pattern.',
    pick: { answer: 'Yearly first, monthly beside it' },
  },
]

/** The other project's one feature, waiting on the human, for the project list. */
export const SITE_FEATURE: FeatureListItem = {
  ...listItem({ id: 'feat_site', slug: 'pricing-page', projectId: 'proj_site', lastActivityAt: now - 22 * MIN }),
  branch: 'feature/pricing-page',
  title: 'Pricing page',
  need: { why: '1 question', since: now - 22 * MIN, threadId: 'lead_site', by: 'agent', quiet: true },
} as FeatureListItem

/**
 * The epic's second question, for the chat states: a long one, the kind whose
 * background ran to most of the chat's height in the questions box.
 */
export const EPIC_LONG: WaitingQuestion = {
  ...base('epic_launch', 5),
  home: { kind: 'epic', threadId: 'epic_launch', name: 'Launch features', color: 'blue', icon: 'rocket' },
  id: 'q8',
  title: 'Tools a review video needs',
  question: 'Should the first-run check also look for the two tools review videos need, as a warning that does not block?',
  context:
    'A review that drives the app and records a video needs two tools on the machine: `ffmpeg`, and `agent-browser` (the browser tool the review agent drives; it is not bundled). Neither is checked at first run or by `runcastle doctor`. They are only checked when a review is about to drive. If one is missing, the review skips the drive and says to install it and restart.\n\nThe sample project ships with its screenshots and video already recorded, so the sample itself needs neither tool. They only matter once someone runs a real review.\n\nMy pick: add both to the first-run check and to `runcastle doctor` as a warning with the install command, never a block. Someone without them still gets in. The cost of leaving it out is a first real review with no video, and a message most people will not expect.',
  pick: { answer: 'Warn, do not block' },
  options: [
    { label: 'Warn, do not block', description: 'Shown at first run and in doctor, with how to install' },
    { label: 'Block until installed', description: 'No sample and no project until both are present' },
    { label: 'Leave it as it is', description: 'Checked only when a review is about to drive' },
  ],
}

/** The epic's chat, as its log holds it: a word from the agent, then its two questions. */
export function epicLog(questions: WaitingQuestion[]): unknown[] {
  const said = [
    { i: 0, at: now - 9 * MIN, type: 'prompt', id: 'p1', text: 'Plan the onboarding and the review checks for launch.', source: 'human' },
    { i: 1, at: now - 9 * MIN, type: 'turn_started' },
    {
      i: 2,
      at: now - 6 * MIN,
      type: 'agent_text',
      messageId: 'm1',
      text: 'Two things to settle before I cut the onboarding features. I pushed both as questions; I keep reading the setup code meanwhile.',
    },
  ]
  const asked = questions.map((q, k) => ({
    i: 3 + k,
    at: q.at,
    type: 'question_pushed',
    id: q.id,
    title: q.title,
    question: q.question,
    ...(q.context ? { context: q.context } : {}),
    pick: q.pick,
    ...(q.options ? { options: q.options } : {}),
  }))
  return [...said, ...asked]
}
