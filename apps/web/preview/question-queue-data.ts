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
  { id: 'epic_launch', title: 'Launch features', role: 'project', state: 'idle', createdAt: now - 3 * 86_400_000, updatedAt: now - 6 * MIN, runtime: 'claude-code', need: { why: '1 question', since: now - 6 * MIN, threadId: 'epic_launch', by: 'agent' } },
  { id: 'epic_billing', title: 'Billing that explains itself', role: 'project', state: 'working', createdAt: now - 5 * 86_400_000, updatedAt: now - 2 * MIN, runtime: 'claude-code', need: null },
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
  return { kind: 'feature' as const, featureId: f.id, slug: f.slug, title: f.title, epic: { threadId: epic.id, name: epic.title } }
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
    home: { kind: 'epic', threadId: 'epic_launch', name: 'Launch features' },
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
