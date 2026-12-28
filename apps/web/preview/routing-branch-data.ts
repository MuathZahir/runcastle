import type { RoutePiece } from '@runcastle/core'
import type { RouteBranch, RouteEpic } from '../src/components/chat/thread/RoutingCard'

/**
 * Sample data for /preview/routing-branch.html
 * (you-choose-the-branch-when-work-starts decisions 1-3, 5-9): routing cards in
 * a project whose human works on `dev`. Every name is made up.
 */

export const EPICS: RouteEpic[] = [
  { id: 'c_billing', title: 'Billing Export', color: 'amber', line: '2 features in motion' },
  { id: 'c_sidebar', title: 'Sidebar Cut', color: 'violet', icon: 'layout', line: 'Last active 1d ago' },
]

const piece = (id: string, title: string, why: string, words: string, home: RoutePiece['home'], epicName = title): RoutePiece => ({
  id,
  title,
  why,
  words,
  brief: `## Purpose\n\n${words}`,
  oneLiner: title,
  epicName,
  home,
})

const SHARED = piece(
  'shared',
  'Share a project with a teammate',
  'Big enough to be cut into features of its own',
  'I want to invite a teammate to a project by email, and they should see its epics and chats but not my settings.',
  { kind: 'new' },
  'Shared Projects',
)
const TYPOS = piece(
  'typos',
  'Fix the typos on the settings page',
  'One small change, no epic needed',
  'There are two typos on the settings page, "recieve" and "seperate".',
  { kind: 'quick' },
)
const CSV = piece(
  'csv',
  'Export invoices as CSV too',
  'Billing Export is already building the PDF export',
  'The invoice export should also offer CSV.',
  { kind: 'epic', chatId: 'c_billing' },
)

const BRANCHES = ['main', 'dev', 'release/2.4', 'staging', 'hotfix/login-loop', 'feature/old-experiment', 'runcastle/tmp']

export const PROMPT: Record<'one' | 'several' | 'epic', string> = {
  one: SHARED.words,
  several: `${SHARED.words}\n\nAlso: ${TYPOS.words} And ${CSV.words.toLowerCase()}`,
  epic: CSV.words,
}

export interface State {
  key: 'remembered' | 'must-pick' | 'one-candidate' | 'changed' | 'several' | 'gone' | 'remote' | 'open-epic'
  label: string
  hint: string
  pieces: RoutePiece[]
  branch: RouteBranch
  prompt: keyof typeof PROMPT
  /** A branch picked from the menu once the card is up. */
  pick?: string
}

export const STATES: State[] = [
  {
    key: 'remembered',
    label: 'Remembered',
    hint: 'The project remembers dev: “from dev” beside the button is the menu',
    pieces: [SHARED],
    branch: { value: 'dev', branches: BRANCHES, detected: 'main', checkout: 'dev' },
    prompt: 'one',
  },
  {
    key: 'must-pick',
    label: 'Must pick',
    hint: 'First card in a project whose checkout is on dev and whose main line is main: no accept until you pick',
    pieces: [SHARED],
    branch: { value: null, branches: BRANCHES, detected: 'main', checkout: 'dev' },
    prompt: 'one',
  },
  {
    key: 'one-candidate',
    label: 'One candidate',
    hint: 'First card, checkout on the main line: nothing to ask, the branch is shown',
    pieces: [SHARED],
    branch: { value: 'main', branches: ['main', 'feature/old-experiment'], detected: 'main', checkout: 'main' },
    prompt: 'one',
  },
  {
    key: 'changed',
    label: 'Changed',
    hint: 'You picked another branch: it becomes the project’s branch when you accept',
    pieces: [SHARED],
    branch: { value: 'dev', branches: BRANCHES, detected: 'main', checkout: 'dev' },
    prompt: 'one',
    pick: 'release/2.4',
  },
  {
    key: 'several',
    label: 'Several rows',
    hint: 'A new epic, a quick feature and a piece for an open epic: one “from” covers the new work',
    pieces: [SHARED, TYPOS, CSV],
    branch: { value: 'dev', branches: BRANCHES, detected: 'main', checkout: 'dev' },
    prompt: 'several',
  },
  {
    key: 'gone',
    label: 'Branch gone',
    hint: 'The remembered branch was deleted: the card says so and waits for a pick',
    pieces: [SHARED, TYPOS],
    branch: { value: null, gone: 'dev', branches: BRANCHES.filter((b) => b !== 'dev'), detected: 'main', checkout: 'main' },
    prompt: 'several',
  },
  {
    key: 'remote',
    label: 'Only on the remote',
    hint: 'Open the menu: origin/dev is under its own heading, and picking it creates a local dev',
    pieces: [SHARED],
    branch: { value: 'aws_prod', branches: ['aws_prod'], remoteBranches: ['origin/dev', 'origin/staging'], detected: 'aws_prod', checkout: 'aws_prod' },
    prompt: 'one',
  },
  {
    key: 'open-epic',
    label: 'To an open epic',
    hint: 'Nothing new starts, so there is no branch',
    pieces: [CSV],
    branch: { value: 'dev', branches: BRANCHES, detected: 'main', checkout: 'dev' },
    prompt: 'epic',
  },
]
