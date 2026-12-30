import { BranchMenu, Button, IconButton, Sheet, SheetRow, cx } from '../ui'
import { DropdownMenuItem } from '../ui/dropdown-menu'
import { SplitButton } from '../ui/split-button'
import { Tooltip } from '../ui/tooltip'
import { UNKNOWN_BASE, baseStarts } from '../lib/base-branch'
import { IconAlert, IconBranch, IconCheck, IconExternalLink, IconGitMerge, IconPullRequest, IconRefresh, IconX } from '../icons'

/**
 * Why the last Merge to main was refused (an-epic-has-its-own-branch): main
 * moved under the epic and the two conflict, or the human's checkout holds
 * uncommitted files the merge would overwrite. `message` is the server's own
 * sentence, which the card says when it has one.
 */
export type EpicMergeRefusal =
  { kind: 'conflict'; files?: readonly string[]; message?: string } | { kind: 'dirty'; files: readonly string[]; message?: string }

/** A refusal in the human's words: what stopped it, then what to do. */
export function refusalWords(r: EpicMergeRefusal, base = UNKNOWN_BASE): string {
  if (r.message) return r.message
  if (r.kind === 'conflict') return `${baseStarts(base)} has moved and conflicts with this epic. Ask the epic to bring ${base} in.`
  const n = r.files.length
  return `${n} uncommitted ${n === 1 ? 'file' : 'files'} the merge would touch: ${r.files.join(', ')}. Commit or discard them first.`
}

/** Whether the epic's branch holds anything its target lacks: its features, or only its own notes. */
export function offMain(features: number, notes: boolean): boolean {
  return features > 0 || notes
}

/** The epic's place against its target, as glyph and words: what the status slot and its menu show. */
function StatusWords({ target, features, notes, gone }: { target: string; features: number; notes: boolean; gone?: boolean }) {
  if (gone) {
    return (
      <>
        <IconAlert size={14} className="shrink-0 text-warning" />
        <span className="min-w-0 truncate">{target} is gone</span>
      </>
    )
  }
  const waiting = offMain(features, notes)
  return (
    <>
      {waiting ? <IconBranch size={14} className="shrink-0 text-warning" /> : <IconCheck size={14} className="shrink-0 text-success" />}
      {/* Below 560px of bar the count and its words step out; the branch stays, since it is what the menu changes. */}
      <span className="min-w-0 truncate">
        {features > 0 ? (
          <>
            <span className="@max-[560px]/topbar:sr-only">{features} not on </span>
            {target}
          </>
        ) : notes ? (
          <>
            <span className="@max-[560px]/topbar:sr-only">Notes not on </span>
            {target}
          </>
        ) : (
          <>
            <span className="@max-[560px]/topbar:sr-only">On </span>
            {target}
          </>
        )}
      </span>
    </>
  )
}

/** The hover tip on the epic's status: its branch, and what of it its target lacks. */
export function offMainTip(branch: string, features: number, notes: boolean, base = UNKNOWN_BASE): string {
  if (features > 0) {
    const what = `${features} ${features === 1 ? 'feature' : 'features'} merged into ${branch}`
    return `${what}${notes ? ', and the epic’s notes,' : ''} not on ${base} yet`
  }
  if (notes) return `The epic’s notes on ${branch} are not on ${base} yet`
  return `Everything on ${branch} is on ${base}`
}

/**
 * A pull request open for the epic's branch
 * (open-a-pull-request-instead-of-merging decision 1): while it is open it is
 * the one way that work reaches the base, so the bar shows it in place of the
 * merge.
 */
export interface EpicPullRequest {
  number: number
  /** Its page on GitHub. */
  url: string
  /** Commits on the epic's branch the request does not hold yet: pushed only on a click. */
  unpushed: number
  /** Opened from Complete: the epic closes when it merges. */
  completes?: boolean
}

/** The hover tip on an open request's status. */
export function pullRequestTip(pr: EpicPullRequest, branch: string, base: string): string {
  const ends = pr.completes ? ` The epic completes when it merges.` : ''
  if (pr.unpushed > 0) {
    return `Pull request #${pr.number} asks to merge ${branch} into ${base}. ${pr.unpushed} newer ${pr.unpushed === 1 ? 'commit is' : 'commits are'} not in it yet.${ends}`
  }
  return `Pull request #${pr.number} asks to merge ${branch} into ${base}. Runcastle finishes here when it merges on GitHub.${ends}`
}

/**
 * The epic's place against its target, in its bar's status slot
 * (an-epic-has-its-own-branch decisions 4, 13; an-epic-names-its-real-target
 * decision 2), the way a feature's bar shows "Ready to test": a glyph and two
 * or three words, the branch and the rest in its tip. "3 not on dev", "Notes
 * not on dev", or a quiet "On dev". Read only: {@link EpicTargetMenu} is the
 * same words as a menu.
 */
export function EpicMainStatus({
  branch,
  base = UNKNOWN_BASE,
  features,
  notes,
  pullRequest = null,
}: {
  branch: string
  /** The branch the epic merges into: its own target, whatever it is called. */
  base?: string
  features: number
  notes: boolean
  /** A request open for the epic's branch: the status is the request. */
  pullRequest?: EpicPullRequest | null
}) {
  if (pullRequest) {
    return (
      <p className="m-0 flex min-w-0 items-center text-sm text-text-secondary" role="status">
        <Tooltip label={pullRequestTip(pullRequest, branch, base)} side="bottom" align="start">
          <span tabIndex={0} className="flex min-w-0 items-center gap-1.5 outline-none">
            <IconPullRequest size={14} className={cx('shrink-0', pullRequest.unpushed > 0 ? 'text-warning' : 'text-accent')} />
            <span className="min-w-0 truncate @max-[440px]/topbar:sr-only">
              <span className="@max-[560px]/topbar:sr-only">Pull request </span>#{pullRequest.number}
              <span className="@max-[560px]/topbar:sr-only">{pullRequest.unpushed > 0 ? ` · ${pullRequest.unpushed} not pushed` : ' open'}</span>
            </span>
          </span>
        </Tooltip>
      </p>
    )
  }
  return (
    <p className="m-0 flex min-w-0 items-center text-sm text-text-secondary" role="status">
      <Tooltip label={offMainTip(branch, features, notes, base)} side="bottom" align="start">
        <span tabIndex={0} className="flex min-w-0 items-center gap-1.5 outline-none">
          <StatusWords target={base} features={features} notes={notes} />
        </span>
      </Tooltip>
    </p>
  )
}

/** The branches the target menu offers, as `BranchMenu` takes them. */
export interface TargetBranches {
  /** Every local branch, or undefined while the list is in flight. */
  branches: string[] | undefined
  /** The repo's main line. */
  detected?: string
  /** The branch the human's checkout is on. */
  checkout?: string
}

/**
 * Changing an epic's target, asked once (an-epic-names-its-real-target
 * decision 4): where it merges from now on, and how many commits the old target
 * has that the new one lacks, which come along. `carried` undefined while
 * counted; 0 leaves the line out. Placed by its caller, as the refusal card is.
 */
export function EpicTargetConfirm({
  from,
  to,
  carried,
  busy = false,
  className,
  onConfirm,
  onCancel,
}: {
  from: string
  to: string
  carried: number | undefined
  busy?: boolean
  className?: string
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div
      role="dialog"
      aria-label={`Merge into ${to} from now on?`}
      className={cx('flex animate-pop-in flex-col gap-2.5 rounded-lg bg-surface-raised p-3 shadow-popover', className)}
    >
      <div className="flex flex-col gap-1">
        <p className="m-0 text-sm font-medium text-pretty text-text">Merge into {to} from now on?</p>
        {carried === undefined ? (
          <p className="m-0 text-sm text-text-tertiary">Counting what comes along…</p>
        ) : carried > 0 ? (
          <p className="m-0 text-sm text-pretty text-text-secondary">
            {carried} {carried === 1 ? 'commit' : 'commits'} from {from} that {to} lacks come along.
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        <Button size="sm" variant="primary" loading={busy} disabled={carried === undefined} onClick={onConfirm}>
          Change to {to}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/**
 * The epic's status as the menu that changes its target
 * (an-epic-names-its-real-target decisions 3, 8, 10): "3 not on dev ▾" opens
 * the shared branch list; a pick asks once in {@link EpicTargetConfirm}, hung
 * under it. A target this repo no longer has reads "dev is gone" in the warning
 * colour. Off while a merge runs.
 */
export function EpicTargetMenu({
  branch,
  target,
  features,
  notes,
  gone = false,
  list,
  disabled = false,
  pending = null,
  carried,
  changing = false,
  onPick,
  onConfirm,
  onCancel,
}: {
  /** The epic's own branch, for the tip. */
  branch: string
  /** The branch the epic merges into. */
  target: string
  features: number
  notes: boolean
  /** The target branch no longer exists. */
  gone?: boolean
  list: TargetBranches
  disabled?: boolean
  /** A picked branch waiting on the confirm. */
  pending?: string | null
  /** Commits the current target has that `pending` lacks; undefined while counted. */
  carried?: number | undefined
  changing?: boolean
  onPick: (branch: string) => void
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="relative flex min-w-0 items-center" role="status">
      <span className="flex min-w-0" title={gone ? `${target} no longer exists. Pick the branch this epic merges into` : offMainTip(branch, features, notes, target)}>
        <BranchMenu
          prefix="to"
          align="start"
          value={target}
          label={
            <span className="flex min-w-0 items-center gap-1.5">
              <StatusWords target={target} features={features} notes={notes} gone={gone} />
            </span>
          }
          branches={list.branches}
          {...(list.detected ? { detected: list.detected } : {})}
          {...(list.checkout ? { checkout: list.checkout } : {})}
          missing={gone}
          disabled={disabled || changing}
          className="-ml-2"
          onPick={(b) => {
            if (b !== target || gone) onPick(b)
          }}
        />
      </span>
      {pending && (
        <EpicTargetConfirm
          from={target}
          to={pending}
          carried={carried}
          busy={changing}
          // Where the branch list opened (the trigger's -ml-2 edge, 4px under it), so the pick's question replaces it in place.
          className="absolute top-full -left-2 z-20 mt-1 w-[300px]"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      )}
    </div>
  )
}

/**
 * Merge to main, quiet on the epic's bar as Merge is on a feature's
 * (a-simpler-feature-top-bar decision 5): it sends the epic's branch to main
 * and keeps the epic open. Nothing to send, no button. Below 520px of bar it
 * keeps only its glyph, the words in its tip. A refused merge says why in a
 * card right under it, until dismissed or tried again, so the reason is not
 * only a passing toast.
 */
export function EpicMergeButton({
  base = UNKNOWN_BASE,
  features,
  notes,
  merging = false,
  refusal = null,
  onMerge,
  onOpenPullRequest,
  onDismissRefusal,
  onAskEpic,
}: {
  /** The branch the epic's work goes to, whatever it is called. */
  base?: string
  /** The epic's features merged into its branch and not yet into main. */
  features: number
  /** The epic's own notes (its docs commits) are on its branch and not on main. */
  notes: boolean
  merging?: boolean
  /** Why the last merge was refused; null while nothing stands in the way. */
  refusal?: EpicMergeRefusal | null
  onMerge: () => void
  /**
   * The second way to the base, behind the caret: push the epic's branch and
   * open a pull request. Given only where the repo is on GitHub and `gh` is
   * signed in; without it the button is the plain merge.
   */
  onOpenPullRequest?: () => void
  onDismissRefusal?: () => void
  /** On a conflict: ask the epic's agent to bring its target into its branch. */
  onAskEpic?: () => void
}) {
  if (!offMain(features, notes)) return null
  return (
    <span className="relative flex">
      {onOpenPullRequest ? (
        <SplitButton
          size="sm"
          variant="secondary"
          icon={<IconGitMerge />}
          loading={merging}
          title={`Merge to ${base}: the epic stays open`}
          onClick={onMerge}
          menuLabel={`Other ways to ${base}`}
          menu={
            <DropdownMenuItem icon={<IconPullRequest />} onSelect={onOpenPullRequest}>
              Open pull request into {base}…
            </DropdownMenuItem>
          }
        >
          <span className="@max-[520px]/topbar:sr-only">{merging ? 'Merging…' : `Merge to ${base}`}</span>
        </SplitButton>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          icon={<IconGitMerge />}
          loading={merging}
          title={`Merge to ${base}: the epic stays open`}
          onClick={onMerge}
        >
          <span className="@max-[520px]/topbar:sr-only">{merging ? 'Merging…' : `Merge to ${base}`}</span>
        </Button>
      )}
      {refusal && !merging && (
        <EpicRefusalCard
          refusal={refusal}
          base={base}
          className="absolute top-full right-0 z-20 mt-2 w-[340px]"
          {...(onDismissRefusal ? { onDismiss: onDismissRefusal } : {})}
          {...(onAskEpic ? { onAskEpic } : {})}
        />
      )}
    </span>
  )
}

/**
 * Why Merge to main was refused, with "Ask the epic" on a conflict. Placed by
 * its caller: hung under the desktop's button, or under the phone's bar
 * (merge-from-the-phone decision 2).
 */
export function EpicRefusalCard({
  refusal,
  base = UNKNOWN_BASE,
  className,
  onDismiss,
  onAskEpic,
}: {
  refusal: EpicMergeRefusal
  base?: string
  className?: string
  onDismiss?: () => void
  onAskEpic?: () => void
}) {
  return (
    <div
      role="alert"
      // Not a portalled layer: it sits in the header's own stacking, over the chat under it.
      className={cx('flex animate-pop-in items-start gap-2.5 rounded-lg bg-surface-raised p-3 pr-1.5 shadow-popover', className)}
    >
      <IconAlert size={14} className="mt-0.5 shrink-0 text-warning" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="m-0 text-sm text-pretty text-text">{refusalWords(refusal, base)}</p>
        {refusal.kind === 'conflict' && onAskEpic && (
          <div>
            <Button size="sm" variant="ghost" onClick={onAskEpic}>
              Ask the epic
            </Button>
          </div>
        )}
      </div>
      {onDismiss && <IconButton size="sm" label="Dismiss" icon={<IconX />} onClick={onDismiss} />}
    </div>
  )
}

/** The phone's list of branches to pick from: the main line and your checkout first, then the rest. */
export function BranchSheet({
  open,
  title,
  value,
  list,
  onPick,
  onClose,
}: {
  open: boolean
  title: string
  /** The branch picked now; null while a pick is owed. */
  value: string | null
  list: TargetBranches
  onPick: (branch: string) => void
  onClose: () => void
}) {
  const offered = (list.branches ?? []).filter((b) => !/^(?:runcastle\/|worktree-|afk\/)/.test(b))
  const top = [list.detected, list.checkout].filter((b, i, all): b is string => !!b && offered.includes(b) && all.indexOf(b) === i)
  const rest = offered.filter((b) => !top.includes(b))
  const what = (b: string) => (b === list.detected ? 'main line' : b === list.checkout ? 'your checkout' : undefined)
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {[...top, ...rest].map((b) => (
        <SheetRow
          key={b}
          icon={b === value ? <IconCheck className="text-accent" /> : <IconBranch />}
          label={<span className="font-mono text-sm">{b}</span>}
          {...(what(b) ? { hint: what(b) } : {})}
          current={b === value}
          onClick={() => onPick(b)}
        />
      ))}
    </Sheet>
  )
}

/**
 * The phone's way to change an epic's target (an-epic-names-its-real-target
 * decision 5): from the "…" sheet's "Merges into dev" row, a sheet of branches
 * (the main line and the checkout on top, each with its word), then the same
 * question as {@link EpicTargetConfirm}, as a sheet. `step` is which is open.
 */
export function EpicTargetSheets({
  step,
  target,
  list,
  pending,
  carried,
  changing = false,
  onPick,
  onConfirm,
  onClose,
}: {
  step: 'branches' | 'confirm' | null
  target: string
  list: TargetBranches
  pending: string | null
  carried: number | undefined
  changing?: boolean
  onPick: (branch: string) => void
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <>
      <BranchSheet
        open={step === 'branches'}
        title="Merges into"
        value={target}
        list={list}
        onPick={(b) => (b !== target ? onPick(b) : onClose())}
        onClose={onClose}
      />
      <Sheet open={step === 'confirm'} onClose={onClose} label={pending ? `Merge into ${pending} from now on?` : 'Change the target'}>
        {pending && (
          <div className="flex flex-col gap-4 px-4 pt-2 pb-5">
            <div className="flex flex-col gap-1">
              <p className="m-0 text-base font-medium text-text">Merge into {pending} from now on?</p>
              {carried === undefined ? (
                <p className="m-0 text-sm text-text-tertiary">Counting what comes along…</p>
              ) : carried > 0 ? (
                <p className="m-0 text-sm text-pretty text-text-secondary">
                  {carried} {carried === 1 ? 'commit' : 'commits'} from {target} that {pending} lacks come along.
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <Button variant="primary" loading={changing} disabled={carried === undefined} onClick={onConfirm}>
                Change to {pending}
              </Button>
              <Button variant="ghost" disabled={changing} onClick={onClose}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </>
  )
}

/**
 * What the bar offers while a pull request is open
 * (open-a-pull-request-instead-of-merging decisions 1, 7), in the merge
 * button's place. Nothing newer to send: "View pull request" opens it on
 * GitHub. Newer commits on the epic's branch: "Update pull request" pushes
 * them, since nothing is pushed without a click. The caret holds the other
 * one and "Check now", which asks GitHub whether it merged or closed.
 */
export function EpicPullRequestButton({
  pullRequest,
  busy = null,
  onView,
  onUpdate,
  onCheck,
}: {
  pullRequest: EpicPullRequest
  /** What is running: a push of the newer commits, or a check with GitHub. */
  busy?: 'updating' | 'checking' | null
  onView: () => void
  onUpdate: () => void
  onCheck: () => void
}) {
  const behind = pullRequest.unpushed > 0
  const n = pullRequest.unpushed
  return (
    <SplitButton
      size="sm"
      variant="secondary"
      icon={behind ? <IconPullRequest /> : <IconExternalLink />}
      loading={busy !== null}
      title={
        behind
          ? `Push ${n} newer ${n === 1 ? 'commit' : 'commits'} to pull request #${pullRequest.number}`
          : `Open pull request #${pullRequest.number} on GitHub`
      }
      onClick={behind ? onUpdate : onView}
      menuLabel="Pull request actions"
      menu={
        <>
          {behind && (
            <DropdownMenuItem icon={<IconExternalLink />} onSelect={onView}>
              View on GitHub
            </DropdownMenuItem>
          )}
          <DropdownMenuItem icon={<IconRefresh />} onSelect={onCheck}>
            Check now
          </DropdownMenuItem>
        </>
      }
    >
      <span className="@max-[520px]/topbar:sr-only">
        {busy === 'updating' ? 'Pushing…' : busy === 'checking' ? 'Checking…' : behind ? 'Update pull request' : 'View pull request'}
      </span>
    </SplitButton>
  )
}
