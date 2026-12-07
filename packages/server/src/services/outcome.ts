import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isOldShapeFeature, type Feature, type Project, type ReviewFinding, type TestNote, type Ticket, type WorkerRow } from '@runcastle/core'
import { featureDocsRel } from '@runcastle/core/paths'
import type { AppCtx } from '../db/types'
import { emit } from './events'
import * as git from './git'
import { leadReported, listByFeature as listFindings } from './review-findings'
import { listByFeature as listNotes } from './test-notes'
import { listByFeature as listTickets } from './tickets'
import { keepFeatureConversations, listWorkers } from '../workers/service'

export interface OutcomeArtifact {
  ticketId: string
  seq: number
  passKind: 'review' | 'verification'
  reviewedCommit: string | null
  completedAt: number | null
  landedSince: number
}

export interface OutcomeInput {
  feature: Feature
  tickets: Ticket[]
  /** The feature's workers, each with the tokens read from its kept conversation. */
  workers?: WorkerRow[]
  findings: ReviewFinding[]
  notes: TestNote[]
  artifacts: OutcomeArtifact[]
  shippedAt: number
  delta: { commits: number; files: number }
}

const EMPTY_VALUE = /^(?:[-*]\s*)?(?:none|nothing|n\/?a)[.!]?$/i

export function digestHasSubstance(text: string): boolean {
  return text.split('\n').some((line) => {
    const trimmed = line.trim()
    return /^[-*]\s+/.test(trimmed) && !EMPTY_VALUE.test(trimmed)
  })
}

function findingResolution(finding: ReviewFinding): string {
  return finding.status === 'fixed' ? 'fixed' : finding.status === 'dismissed' ? 'dismissed' : 'open'
}

function noteResolution(note: TestNote): string {
  return note.sentAt === undefined ? 'not sent' : 'sent to the agent'
}

/** One finding as the record keeps it: what it was, where it ended, and why when the lead said. */
function findingRecordLine(finding: ReviewFinding, resolution: string = findingResolution(finding)): string {
  const why = finding.resolutionNote?.trim()
  return `- **${finding.title}** (${finding.kind}, ${finding.severity}) — ${resolution}${why ? `: ${why}` : ''}`
}

/**
 * The review summary's line for a finding: a dismissed one reads "accepted, not
 * fixed" (the lead judged it not worth fixing), and a fixed one carries the
 * lead's note, which `resolve_finding` asks to name the fix commit.
 */
function summaryFindingLine(finding: ReviewFinding): string {
  return findingRecordLine(finding, finding.status === 'dismissed' ? 'accepted, not fixed' : findingResolution(finding))
}

/** A Review worker's part of the review record: its mode, what it verified, and its findings. */
function reviewWorkerRecord(
  review: WorkerRow, findings: ReviewFinding[], line: (finding: ReviewFinding) => string = findingRecordLine,
): string[] {
  const mode = `${review.reviewMode ?? 'unknown'} review${review.reviewVerify ? ', verify' : ''}`
  const facts = [`- Outcome: ${review.outcome ?? review.status}`]
  if (review.reviewVerify?.commits.length) facts.push(`- Verified fix commits: ${review.reviewVerify.commits.join(', ')}`)
  const own = findings.filter((finding) => finding.reviewWorkerId === review.id)
  return [
    `### ${review.label} · ${mode}\n\n${facts.join('\n')}`,
    own.length ? own.map((finding) => line(finding)).join('\n') : '- No findings',
  ]
}

/**
 * The findings the lead recorded from its own review (`autopilot-retires`
 * decision 11), under their own heading; none when it recorded none.
 */
function leadReviewRecord(findings: ReviewFinding[], line: (finding: ReviewFinding) => string = findingRecordLine): string[] {
  const own = findings.filter(leadReported)
  return own.length ? ["### The lead's own review", own.map((finding) => line(finding)).join('\n')] : []
}

/** Pure synthesis of the permanent shipped record. */
export function composeOutcomeDoc(input: OutcomeInput): string {
  const { feature, tickets, workers = [], findings, notes, artifacts, shippedAt, delta } = input
  const blocks = [
    `# Outcome — ${feature.title}`,
    feature.oneLiner,
    `- Shipped: ${new Date(shippedAt).toISOString().slice(0, 10)}`,
    `## What shipped\n\n${delta.commits} commits · ${delta.files} files`,
  ]
  const implementation = tickets.filter((ticket) => ticket.kind === 'implementation')
  const line = (status: Ticket['status'], label: string): string => {
    const matches = implementation.filter((ticket) => ticket.status === status)
    return `- ${matches.length} ${label}${matches.length ? `: ${matches.map((t) => `#${t.seq} ${t.title}`).join('; ')}` : ''}`
  }
  // A feature built by workers has no tickets: its Workers section below is the record.
  if (implementation.length) {
    blocks.push(`${line('done', 'tickets landed')}\n${line('cancelled', 'waived')}\n${line('failed', 'failed')}`)
  }

  blocks.push('## Review record')
  const completed = artifacts.filter((artifact) => artifact.completedAt !== null)
  const latest = [...completed].sort((a, b) => a.completedAt! - b.completedAt!).at(-1)
  for (const artifact of completed) {
    const ticket = tickets.find((candidate) => candidate.id === artifact.ticketId)
    blocks.push(`### Ticket ${artifact.seq} · ${artifact.passKind}\n\n- Reviewed commit: ${artifact.reviewedCommit ?? 'unknown'}\n- Landed since: ${artifact.landedSince}\n- Outcome: ${ticket?.status ?? 'unknown'}`)
    if (artifact.ticketId === latest?.ticketId) {
      const passFindings = findings.filter((finding) => finding.reviewTicketId === artifact.ticketId)
      blocks.push(passFindings.length
        ? passFindings.map((finding) => `- **${finding.title}** — ${findingResolution(finding)}`).join('\n')
        : '- No findings')
    }
  }
  // A feature reviewed since reviews became workers (burns-become-workers decision 4):
  // each Review worker with every finding it reported, keyed to it.
  const reviews = workers.filter((w) => w.kind === 'review')
  for (const review of reviews) blocks.push(...reviewWorkerRecord(review, findings))
  const leadRecord = leadReviewRecord(findings)
  blocks.push(...leadRecord)
  if (!completed.length && !reviews.length && !leadRecord.length) blocks.push('- No completed review pass')

  blocks.push('## Notes record', notes.length
    ? notes.map((note) => `- ${note.text} — ${noteResolution(note)}`).join('\n')
    : '- No human notes')

  if (workers.length) {
    blocks.push(
      '## Workers',
      workers
        .map((w) => `- ${w.label} (${w.kind}) — ${w.outcome ?? w.status} · ${w.tokens === null ? 'tokens not counted' : `${w.tokens} tokens`}`)
        .join('\n'),
    )
  }

  const substantive = tickets.filter((ticket) => ticket.digest && digestHasSubstance(ticket.digest))
  if (substantive.length) {
    blocks.push(
      '## Per-ticket digests',
      ...substantive.map((ticket) => `### ${ticket.seq}. ${ticket.title}\n\n${ticket.digest!.trim()}`),
    )
  }
  return `${blocks.join('\n\n')}\n`
}

/** What the short form needs: the shipped scale and the review workers with their findings. */
export type ReviewSummaryInput = Pick<OutcomeInput, 'workers' | 'findings' | 'shippedAt' | 'delta'>

/**
 * The short form of the shipped record, stamped at the end of a one-file
 * feature's `brief.md` at merge (one-file-per-feature decision 7): the ship
 * date, the scale, and each review with its findings and what became of them.
 * The worker list with token counts and the ticket digests stay out; the work
 * record (runcastle's database) still has them.
 */
export function composeReviewSummary(input: ReviewSummaryInput): string {
  const { workers = [], findings, shippedAt, delta } = input
  const blocks = [
    '## Review summary',
    `- Shipped: ${new Date(shippedAt).toISOString().slice(0, 10)}\n- ${delta.commits} commits · ${delta.files} files`,
  ]
  const reviews = workers.filter((w) => w.kind === 'review')
  for (const review of reviews) blocks.push(...reviewWorkerRecord(review, findings, summaryFindingLine))
  const leadRecord = leadReviewRecord(findings, summaryFindingLine)
  blocks.push(...leadRecord)
  if (!reviews.length && !leadRecord.length) blocks.push('- No review ran')
  return `${blocks.join('\n\n')}\n`
}

/** `text` with `section` added at its end, one blank line between them. */
export function appendSection(text: string, section: string): string {
  const body = text.trimEnd()
  return body ? `${body}\n\n${section}` : section
}

/** `brief` ending in `summary`, replacing any `## Review summary` it already ends in (a second merge). */
export function withReviewSummary(brief: string, summary: string): string {
  const at = brief.search(/^## Review summary[ \t]*$/m)
  return appendSection(at >= 0 ? brief.slice(0, at) : brief, summary)
}

/** What the merge's record left: the doc's path in the repo, and the review summary text. */
export interface PromotedOutcome {
  /** The doc's path in the repo; null when it could not be written. */
  rel: string | null
  /**
   * The `## Review summary` text: what a one-file feature's brief.md ends in,
   * and what the feature's epic hears of the merge (`autopilot-retires`
   * decision 2). Composed for an old-shape feature too; null only when the
   * record could not be read at all.
   */
  summary: string | null
}

/**
 * Write and commit the record in the main checkout after the merge commit.
 * An old-shape feature (it has `decisions.md` or `spec.md`) gets `outcome.md`;
 * a one-file feature gets the short `## Review summary` appended to its
 * `brief.md` (one-file-per-feature decisions 7, 8). Answers the doc's path in
 * the repo (null when it could not be written) and the summary text.
 */
export async function promoteOutcomeDoc(
  ctx: AppCtx, project: Project, feature: Feature, target: string,
  delta: { commits?: number; files?: number },
  /** `commit: false` composes the summary and writes nothing: the feature's pull request merged on GitHub, and the record travelled inside it. */
  /** `ifChanged` skips the commit when the doc already reads as it would be written. */
  opts: { commit?: boolean; ifChanged?: boolean } = {},
): Promise<PromotedOutcome> {
  let summary: string | null = null
  try {
    const tickets = listTickets(ctx, feature.id)
    const artifacts: OutcomeArtifact[] = tickets.filter((ticket) => ticket.kind === 'review').map((ticket) => ({
      ticketId: ticket.id, seq: ticket.seq, passKind: ticket.passKind,
      reviewedCommit: ticket.reviewedCommit, completedAt: ticket.completedAt,
      landedSince: ticket.completedAt === null ? 0 : tickets.filter((candidate) =>
        candidate.kind === 'implementation' && candidate.status === 'done' &&
        candidate.completedAt !== null && candidate.completedAt > ticket.completedAt!,
      ).length,
    }))
    await keepFeatureConversations(ctx, feature.id)
    const outcomeInput: OutcomeInput = {
      feature, tickets, workers: listWorkers(ctx, feature.id), findings: listFindings(ctx, feature.id), notes: listNotes(ctx, feature.id), artifacts,
      shippedAt: Date.now(), delta: { commits: delta.commits ?? 0, files: delta.files ?? 0 },
    }
    const composed = composeReviewSummary(outcomeInput)
    summary = composed
    if (opts.commit === false) return { rel: null, summary }
    // An epic's feature records its outcome in the epic's folder, which holds the epic's branch.
    const rel = await git.inCheckoutOf(project.repoPath, target, async (root) => {
      const docsRel = featureDocsRel(feature.slug)
      const docsDir = join(root, ...docsRel.split('/'))
      mkdirSync(docsDir, { recursive: true })
      const oldShape = isOldShapeFeature(readdirSync(docsDir))
      const name = oldShape ? 'outcome.md' : 'brief.md'
      const file = join(docsDir, name)
      let keepUncommitted: string | null = null
      if (oldShape) {
        const doc = composeOutcomeDoc(outcomeInput)
        if (opts.ifChanged && (await git.readCommitted(root, `${docsRel}/${name}`)) === doc) return `${docsRel}/${name}`
        writeFileSync(file, doc, 'utf8')
      } else {
        // The commit holds the brief as committed plus the summary, never the
        // human's uncommitted edits to it; those stay uncommitted, on top of
        // the summary, once the commit is made.
        const committed = (await git.readCommitted(root, `${docsRel}/${name}`)) ?? ''
        if (opts.ifChanged && withReviewSummary(committed, composed) === committed) return `${docsRel}/${name}`
        const working = existsSync(file) ? readFileSync(file, 'utf8') : null
        writeFileSync(file, withReviewSummary(committed, composed), 'utf8')
        if (working !== null && working !== committed) keepUncommitted = withReviewSummary(working, composed)
      }
      // Only the outcome itself: a merge goes ahead past the human's unrelated
      // uncommitted files (docs included), and they must stay uncommitted.
      await git.commitDocs(
        root,
        git.docsCommitMessage(`outcome for ${feature.slug}`, project.docsCommitPrefix),
        `${docsRel}/${name}`,
      )
      if (keepUncommitted !== null) writeFileSync(file, keepUncommitted, 'utf8')
      return `${docsRel}/${name}`
    })
    return { rel, summary }
  } catch (error) {
    emit(ctx, feature.id, {
      type: 'docs.outcome_failed',
      message: `outcome not promoted on ${target}: ${error instanceof Error ? error.message : String(error)}`,
    })
    return { rel: null, summary }
  }
}
