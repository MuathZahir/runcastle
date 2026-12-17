/**
 * A pull request opened in place of a local merge
 * (docs/features/open-a-pull-request-instead-of-merging): the shapes the web
 * and the server share, and the description's text, built here from plain
 * values so it is the same text wherever it is made.
 */

/** The branch on the human's remote that holds only pictures and videos (decision 5). Never merged, never pruned. */
export const MEDIA_BRANCH = 'runcastle-media'
/** The walkthrough's name in a request's folder on the media branch. */
export const MEDIA_VIDEO = 'walkthrough.webm'

export type PullRequestKind = 'feature' | 'epic'
export type PullRequestState = 'open' | 'merged' | 'closed'

/** What a request is opened for: a feature with no epic, or an epic ("Merge to …" or, with `completes`, Complete). */
export type PullRequestTarget = { kind: 'feature'; featureId: string } | { kind: 'epic'; threadId: string; completes: boolean }

/** A request as a page reads it beside the work it carries. */
export interface PullRequestView {
  id: string
  number: number
  url: string
  state: PullRequestState
  /** The branch it goes into. */
  base: string
  /** Commits on the local branch the request does not have yet ("Update pull request"). */
  unpushed: number
  /** Opened from an epic's Complete. */
  completes: boolean
  /** The address of its folder on the media branch, when pictures were pushed. */
  mediaUrl: string | null
}

/** What the Open pull request dialog shows before anything is pushed (decision 3). */
export interface PullRequestProposal {
  branch: string
  base: string
  /** `owner/name` on GitHub. */
  repo: string
  title: string
  /** The description, without the credit line. */
  body: string
  shots: number
  video: boolean
  /** The remote has no media branch yet: pushing pictures adds one. */
  firstMedia: boolean
  /** Each picture's address on GitHub, to where the app loads it from now. */
  pictures: Record<string, string>
  /** The request's folder on the media branch; `open` takes it back. */
  mediaFolder: string
  /** The two checkboxes as the project last left them. */
  mediaDefault: boolean
  creditDefault: boolean
  /** The features the request covers. */
  featureIds: string[]
}

/** The line a description ends in when the credit checkbox is on (decision 2). */
export const CREDIT_LINE = 'Built & verified with [runcastle](https://runcastle.dev)'

/** A picture's address in a description: GitHub serves the file itself at `?raw=true`, private repos included for whoever may read them. */
export function mediaPictureUrl(repo: string, folder: string, file: string): string {
  return `https://github.com/${repo}/blob/${MEDIA_BRANCH}/${folder}/${file}?raw=true`
}

/** A video's address: its page on GitHub, which plays it. */
export function mediaVideoUrl(repo: string, folder: string): string {
  return `https://github.com/${repo}/blob/${MEDIA_BRANCH}/${folder}/${MEDIA_VIDEO}`
}

/** A request's folder on GitHub. */
export function mediaFolderUrl(repo: string, folder: string): string {
  return `https://github.com/${repo}/tree/${MEDIA_BRANCH}/${folder}`
}

// --- the description (decisions 2 and 4) -------------------------------------

export interface DescribedShot {
  /** The picture's file name in the review's folder, kept on the media branch. */
  file: string
  caption: string
}

export interface DescribedScenario {
  /** Null for pictures that belong to no scenario. */
  name: string | null
  shots: DescribedShot[]
}

export interface DescribedFix {
  title: string
  /** What was wrong. */
  detail: string
  /** What fixed it, in the lead's words; null when it left none. */
  fix: string | null
}

export interface DescribedReview {
  /** Driving the app, or reading the diff; null when unknown. */
  mode: 'drive' | 'gates' | null
  /** The review could not finish. */
  failed: boolean
  /** Defects still open. */
  openDefects: number
  scenarios: DescribedScenario[]
  video: boolean
  fixes: DescribedFix[]
}

export interface DescribedFeature {
  title: string
  oneLiner: string
  /** Why it was built, from its brief; null when the brief says none. */
  purpose: string | null
  /** The checks that ran, as one sentence ("Typecheck and 412 tests pass."); null when not recorded. */
  checks: string | null
  /** The feature's newest review; null when it had none. */
  review: DescribedReview | null
  /** Its folder on the media branch. */
  folder: string
}

export interface Description {
  title: string
  body: string
  shots: number
  video: boolean
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const inWords = (n: number): string => NUMBERS[n] ?? String(n)
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** One line of text: whitespace runs folded, so a note with line breaks cannot break a list item. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** `text` ending as a sentence. */
function sentence(text: string): string {
  const t = oneLine(text)
  return t === '' || /[.!?…:]$/.test(t) ? t : `${t}.`
}

/** A caption safe inside `![…]`. */
function alt(caption: string): string {
  return oneLine(caption).replace(/[[\]]/g, '')
}

/** The review's verdict in one line: "Reviewed by driving the app: **passed**, after one fix." */
export function verdictLine(review: DescribedReview): string {
  const how = review.mode === 'drive' ? 'Reviewed by driving the app' : review.mode === 'gates' ? 'Reviewed by reading the diff' : 'Reviewed'
  if (review.failed) return `${how}: the review **could not finish**.`
  if (review.openDefects > 0) return `${how}: **${plural(review.openDefects, 'finding')} still open**.`
  const fixes = review.fixes.length
  return `${how}: **passed**${fixes > 0 ? `, after ${inWords(fixes)} ${fixes === 1 ? 'fix' : 'fixes'}` : ''}.`
}

const pictureLine = (repo: string, folder: string, shot: DescribedShot): string =>
  `![${alt(shot.caption)}](${mediaPictureUrl(repo, folder, shot.file)})`

const videoLine = (repo: string, folder: string): string => `[Watch the walkthrough](${mediaVideoUrl(repo, folder)})`

const fixLine = (fix: DescribedFix): string =>
  `- **${sentence(fix.title)}** ${[sentence(fix.detail), fix.fix ? sentence(fix.fix) : ''].filter(Boolean).join(' ')}`.trimEnd()

const shotCount = (review: DescribedReview | null): number => review?.scenarios.reduce((n, s) => n + s.shots.length, 0) ?? 0

/** Blocks joined by one blank line, ending in a newline. */
const joined = (blocks: string[]): string => `${blocks.filter((b) => b !== '').join('\n\n')}\n`

/**
 * A feature's description (decision 2), top to bottom: what it does and why;
 * how it was checked (the verdict, the checks, each scenario with its
 * pictures); the walkthrough's link; found and fixed, left out when nothing
 * was. No credit line: the dialog adds it.
 */
export function describeFeature(repo: string, feature: DescribedFeature): Description {
  const review = feature.review
  const blocks = ['## What it does', [sentence(feature.oneLiner), feature.purpose ? feature.purpose.trim() : ''].filter(Boolean).join(' ')]
  if (review || feature.checks) {
    blocks.push('## How it was checked', [review ? verdictLine(review) : '', feature.checks ?? ''].filter(Boolean).join(' '))
  }
  for (const scenario of review?.scenarios ?? []) {
    if (scenario.name) blocks.push(`**${oneLine(scenario.name)}**`)
    if (scenario.shots.length > 0) blocks.push(scenario.shots.map((shot) => pictureLine(repo, feature.folder, shot)).join('\n'))
  }
  if (review?.video) blocks.push(videoLine(repo, feature.folder))
  if (review && review.fixes.length > 0) blocks.push('## Found and fixed', review.fixes.map(fixLine).join('\n'))
  return { title: feature.title, body: joined(blocks), shots: shotCount(review), video: review?.video ?? false }
}

/** How many of a feature's pictures an epic's request shows before the fold (decision 4). */
export const EPIC_TOP_SHOTS = 2

/** The longest title an epic's request lists its features in. */
const EPIC_TITLE_MAX = 72

/**
 * An epic's description (decision 4): its name and the list of features, then
 * a section per feature with its one-liner, the review's verdict and its first
 * pictures; the rest of the pictures, the walkthrough and the fixes sit in a
 * closed fold-out under the section.
 */
export function describeEpic(repo: string, epic: { name: string; checks: string | null }, features: readonly DescribedFeature[]): Description {
  const blocks = [`## ${oneLine(epic.name)}`]
  blocks.push(features.length === 1 ? 'One feature.' : `${inWords(features.length).replace(/^./, (c) => c.toUpperCase())} features.`)
  blocks.push(features.map((f) => `- **${oneLine(f.title)}**: ${oneLine(f.oneLiner)}`).join('\n'))
  if (epic.checks) blocks.push(epic.checks)
  for (const feature of features) {
    const review = feature.review
    blocks.push(`### ${oneLine(feature.title)}`, [sentence(feature.oneLiner), review ? verdictLine(review) : ''].filter(Boolean).join(' '))
    if (!review) continue
    const shots = review.scenarios.flatMap((s) => s.shots)
    const top = shots.slice(0, EPIC_TOP_SHOTS)
    const rest = shots.slice(EPIC_TOP_SHOTS)
    if (top.length > 0) blocks.push(top.map((shot) => pictureLine(repo, feature.folder, shot)).join('\n'))
    const more = [
      rest.length > 0 ? plural(rest.length, 'screenshot') : '',
      review.video ? 'the walkthrough' : '',
      review.fixes.length > 0 ? plural(review.fixes.length, 'fix', 'fixes') : '',
    ].filter(Boolean)
    if (more.length === 0) continue
    blocks.push(
      [
        `<details>\n<summary>More from this review: ${more.join(', ')}</summary>`,
        rest.map((shot) => pictureLine(repo, feature.folder, shot)).join('\n'),
        review.video ? videoLine(repo, feature.folder) : '',
        review.fixes.map(fixLine).join('\n'),
        '</details>',
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
  }
  const listed = `${oneLine(epic.name)}: ${features.map((f) => oneLine(f.title)).join(', ')}`
  return {
    title: features.length > 0 && listed.length <= EPIC_TITLE_MAX ? listed : oneLine(epic.name),
    body: joined(blocks),
    shots: features.reduce((n, f) => n + shotCount(f.review), 0),
    video: features.some((f) => f.review?.video),
  }
}

/** The first paragraph under `## Purpose` in a brief; null when it has none. */
export function briefPurpose(brief: string): string | null {
  const at = brief.search(/^## Purpose[ \t]*$/m)
  if (at < 0) return null
  const rest = brief.slice(at).split('\n').slice(1).join('\n')
  const end = rest.search(/^## /m)
  const first = (end < 0 ? rest : rest.slice(0, end)).trim().split(/\n\s*\n/)[0]
  const text = first ? oneLine(first) : ''
  return text === '' ? null : text
}

/**
 * `owner/name` when `url` is a GitHub remote (https, ssh or `git@`), else
 * null. github.com only: another host, GitHub Enterprise included, is not
 * offered the option.
 */
export function githubRepoOf(url: string): string | null {
  const m = url.trim().match(/^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com(?::\d+)?\/|git@github\.com:)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i)
  return m ? `${m[1]}/${m[2]}` : null
}
