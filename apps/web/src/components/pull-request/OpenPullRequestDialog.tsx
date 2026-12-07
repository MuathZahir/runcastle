import { useState, type ReactNode } from 'react'
import { Button, Dialog, DialogBody, DialogFooter, DialogHeader, FailureNote, cx } from '../../ui'
import { Checkbox } from '../../ui/choice'
import { Field, TextArea, TextField } from '../../ui/field'
import { Tabs } from '../../ui/tabs'
import { IconPullRequest } from '../../icons'
import { Markdown } from '../Markdown'

/** The credit line a description ends with while its checkbox is on. */
export const CREDIT_LINE = 'Built & verified with [runcastle](https://runcastle.dev)'

/** What the human sends: the text as they left it, and the two choices. */
export interface PullRequestDraft {
  title: string
  body: string
  /** Push the review's pictures and video to the media branch, and show them. */
  media: boolean
  /** End the description with the credit line. */
  credit: boolean
}

/** What a pull request would carry, as the server wrote it. */
export interface PullRequestProposal {
  /** The branch that gets pushed. */
  branch: string
  /** The branch the request asks to merge into, whatever it is called. */
  base: string
  /** The GitHub repo, "owner/name". */
  repo: string
  title: string
  /** The description in GitHub's Markdown, without the credit line. Pictures are `![caption](address)` on lines of their own. */
  body: string
  /** How many screenshots the reviews hold. */
  shots: number
  /** Whether a walkthrough video goes with them. */
  video: boolean
  /** The remote has no media branch yet: this request would add it. */
  firstMedia: boolean
  /** Each picture's address in the description, to where this app can show it now. */
  pictures?: Readonly<Record<string, string>>
}

type View = 'preview' | 'edit'

/**
 * "Open pull request" (open-a-pull-request-instead-of-merging decisions 2, 3,
 * 5): what would be sent, readable and editable, before anything is pushed.
 * The title, the description as GitHub will show it (Preview) or as text
 * (Edit), then the two choices: the review's pictures, which go to a media
 * branch on the remote, and the credit line. The footer says what the button
 * does: push the branch, open the request.
 */
export function OpenPullRequestDialog({
  proposal,
  mediaDefault = true,
  creditDefault = true,
  busy = false,
  step,
  error,
  onOpen,
  onCancel,
}: {
  proposal: PullRequestProposal
  /** The remembered answer to the pictures; off the first time, until the human says yes to the branch. */
  mediaDefault?: boolean
  /** The remembered answer to the credit line. */
  creditDefault?: boolean
  busy?: boolean
  /** The step while busy, as the server names it ("Pushing…"). */
  step?: string
  /** Why the last try failed, in the server's words. */
  error?: string
  onOpen: (draft: PullRequestDraft) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(proposal.title)
  const [body, setBody] = useState(proposal.body)
  const [media, setMedia] = useState(mediaDefault)
  const [credit, setCredit] = useState(creditDefault)
  const [view, setView] = useState<View>('preview')
  const dirty = title !== proposal.title || body !== proposal.body
  const hasMedia = proposal.shots > 0 || proposal.video
  const shown = describe(body, media && hasMedia, credit)
  return (
    <Dialog open onClose={onCancel} labelledBy="open-pr-title" size="lg" dirty={dirty} className="flex max-h-[88vh] flex-col overflow-hidden">
      <DialogHeader
        id="open-pr-title"
        title="Open pull request"
        onClose={onCancel}
        description={
          <>
            <code className="font-mono text-xs text-text">{proposal.branch}</code> into{' '}
            <code className="font-mono text-xs text-text">{proposal.base}</code> on {proposal.repo}
          </>
        }
      />
      <DialogBody className="flex min-h-0 flex-col gap-4 overflow-y-auto">
        <Field label="Title">
          <TextField value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
        </Field>

        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-text-secondary">Description</span>
            <Tabs
              size="sm"
              label="Description"
              className="ml-auto"
              value={view}
              onChange={setView}
              items={[
                { id: 'preview', label: 'Preview' },
                { id: 'edit', label: 'Edit' },
              ]}
            />
          </div>
          {view === 'edit' ? (
            <TextArea mono rows={16} value={body} onChange={(e) => setBody(e.target.value)} disabled={busy} aria-label="Description" />
          ) : (
            <div className="max-h-[46vh] min-h-40 overflow-y-auto rounded-md border border-border px-4 py-3">
              <DescriptionPreview source={shown} pictures={proposal.pictures ?? {}} />
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          {hasMedia && (
            <Choice
              checked={media}
              onChange={setMedia}
              disabled={busy}
              label={`Include ${mediaWords(proposal.shots, proposal.video)}`}
              note={
                proposal.firstMedia ? (
                  <>
                    GitHub has no way to attach pictures, so this adds a branch named <code className="font-mono text-xs">runcastle-media</code> to{' '}
                    {proposal.repo}. It holds only pictures and is never merged.
                  </>
                ) : (
                  <>
                    Pushed to the <code className="font-mono text-xs">runcastle-media</code> branch on {proposal.repo}.
                  </>
                )
              }
            />
          )}
          <Choice checked={credit} onChange={setCredit} disabled={busy} label="End with “Built & verified with runcastle”" />
        </div>

        {error && <FailureNote message={error} />}
      </DialogBody>
      <DialogFooter className="border-t border-border pt-4" start={<span>Nothing is pushed until you open it.</span>}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="primary"
          icon={<IconPullRequest />}
          loading={busy}
          disabled={busy || title.trim() === ''}
          onClick={() =>
            onOpen({
              title: title.trim(),
              body: describe(body, media && hasMedia, credit),
              media: media && hasMedia,
              credit,
            })
          }
        >
          {busy ? (step ?? 'Opening…') : 'Push and open'}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** "6 screenshots and the walkthrough video", "1 screenshot", "the walkthrough video". */
export function mediaWords(shots: number, video: boolean): string {
  const s = shots > 0 ? `${shots} ${shots === 1 ? 'screenshot' : 'screenshots'}` : ''
  if (s && video) return `${s} and the walkthrough video`
  return s || 'the walkthrough video'
}

const PICTURE = /^\s*!\[[^\]]*\]\([^)]*\)\s*$/
const VIDEO = /^\s*\[[^\]]*\]\([^)]*walkthrough[^)]*\)\s*$/i

/**
 * The description as it will be sent: the text as written, without its
 * pictures and video link when the human left them out, with the credit line
 * last when they kept it. A fold-out left empty by that goes too.
 */
export function describe(body: string, media: boolean, credit: boolean): string {
  let text = body
  if (!media) {
    text = text
      .split('\n')
      .filter((line) => !PICTURE.test(line) && !VIDEO.test(line))
      .join('\n')
      .replace(/<details>\s*<summary>[^<]*<\/summary>\s*<\/details>\n?/g, '')
      .replace(/\n{3,}/g, '\n\n')
  }
  text = text.trimEnd()
  return credit ? `${text}\n\n---\n${CREDIT_LINE}\n` : `${text}\n`
}

/** A checkbox with its words, and a quiet line under them saying what it costs. */
function Choice({
  checked,
  onChange,
  disabled,
  label,
  note,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label: string
  note?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <Checkbox size="md" checked={checked} onChange={onChange} disabled={disabled ?? false} label={label} />
      {note && <p className="m-0 pl-6 text-xs text-pretty text-text-tertiary">{note}</p>}
    </div>
  )
}

type Block = { kind: 'text'; source: string } | { kind: 'picture'; alt: string; url: string } | { kind: 'fold'; summary: string; blocks: Block[] }

/** The description cut into what the preview draws: prose, pictures on their own lines, fold-outs. */
export function descriptionBlocks(source: string): Block[] {
  const out: Block[] = []
  const fold = /<details>\s*<summary>([^<]*)<\/summary>([\s\S]*?)<\/details>/g
  let at = 0
  for (let m = fold.exec(source); m; m = fold.exec(source)) {
    out.push(...flat(source.slice(at, m.index)))
    out.push({
      kind: 'fold',
      summary: (m[1] ?? '').trim(),
      blocks: flat(m[2] ?? ''),
    })
    at = m.index + m[0].length
  }
  out.push(...flat(source.slice(at)))
  return out
}

function flat(source: string): Block[] {
  const out: Block[] = []
  let text: string[] = []
  const flush = () => {
    if (text.join('').trim()) out.push({ kind: 'text', source: text.join('\n') })
    text = []
  }
  for (const line of source.split('\n')) {
    const m = /^\s*!\[([^\]]*)\]\(([^)]*)\)\s*$/.exec(line)
    if (!m) {
      text.push(line)
      continue
    }
    flush()
    out.push({ kind: 'picture', alt: m[1] ?? '', url: m[2] ?? '' })
  }
  flush()
  return out
}

/**
 * The description roughly as GitHub draws it: prose, pictures at the column's
 * width, fold-outs closed. A picture not pushed yet is shown from where this
 * app holds it.
 */
export function DescriptionPreview({
  source,
  pictures,
  className,
}: {
  source: string
  pictures: Readonly<Record<string, string>>
  className?: string
}) {
  return <div className={cx('flex min-w-0 flex-col gap-3', className)}>{descriptionBlocks(source).map((b, i) => draw(b, i, pictures))}</div>
}

function draw(b: Block, key: number, pictures: Readonly<Record<string, string>>): ReactNode {
  if (b.kind === 'text') return <Markdown key={key} source={b.source} size="base" tone="primary" />
  if (b.kind === 'picture') {
    return (
      <img
        key={key}
        src={pictures[b.url] ?? b.url}
        alt={b.alt}
        title={b.alt}
        className="block h-auto max-w-full rounded-md ring-1 ring-border ring-inset"
      />
    )
  }
  return (
    <details key={key} data-disclosure className="min-w-0 rounded-md border border-border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-text-secondary select-none">{b.summary}</summary>
      <div className="flex min-w-0 flex-col gap-3 pt-3">{b.blocks.map((x, i) => draw(x, i, pictures))}</div>
    </details>
  )
}
