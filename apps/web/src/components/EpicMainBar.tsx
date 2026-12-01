import { Button, IconButton, cx } from '../ui'
import { Tooltip } from '../ui/tooltip'
import { IconAlert, IconBranch, IconCheck, IconGitMerge, IconX } from '../icons'

/**
 * Why the last Merge to main was refused (an-epic-has-its-own-branch): main
 * moved under the epic and the two conflict, or the human's checkout holds
 * uncommitted files the merge would overwrite. `message` is the server's own
 * sentence, which the card says when it has one.
 */
export type EpicMergeRefusal =
  | { kind: 'conflict'; files?: readonly string[]; message?: string }
  | { kind: 'dirty'; files: readonly string[]; message?: string }

/** A refusal in the human's words: what stopped it, then what to do. */
export function refusalWords(r: EpicMergeRefusal): string {
  if (r.message) return r.message
  if (r.kind === 'conflict') return 'Main has moved and conflicts with this epic. Ask the epic to bring main in.'
  const n = r.files.length
  return `${n} uncommitted ${n === 1 ? 'file' : 'files'} the merge would touch: ${r.files.join(', ')}. Commit or discard them first.`
}

/** Whether the epic's branch holds anything main lacks: its features, or only its own notes. */
export function offMain(features: number, notes: boolean): boolean {
  return features > 0 || notes
}

/** The hover tip on the epic's main status: its branch, and what of it main lacks. */
export function offMainTip(branch: string, features: number, notes: boolean): string {
  if (features > 0) {
    const what = `${features} ${features === 1 ? 'feature' : 'features'} merged into ${branch}`
    return `${what}${notes ? ', and the epic’s notes,' : ''} not on main yet`
  }
  if (notes) return `The epic’s notes on ${branch} are not on main yet`
  return `Everything on ${branch} is on main`
}

/**
 * The epic's place against main, in its bar's status slot
 * (an-epic-has-its-own-branch decisions 4, 13), the way a feature's bar shows
 * "Ready to test": a glyph and two or three words, the branch and the rest in
 * its tip. "3 not on main", "Notes not on main", or a quiet "On main".
 *
 * On a narrow bar (`PageTopbar` with `actionsGiveWay`) it steps down with the
 * feature's status: below 560px "3 not on main" keeps its count, below 440px
 * only its glyph.
 */
export function EpicMainStatus({ branch, features, notes }: { branch: string; features: number; notes: boolean }) {
  const waiting = offMain(features, notes)
  return (
    <p className="m-0 flex min-w-0 items-center text-sm text-text-secondary" role="status">
      <Tooltip label={offMainTip(branch, features, notes)} side="bottom" align="start">
        <span tabIndex={0} className="flex min-w-0 items-center gap-1.5 outline-none">
          {waiting ? (
            <IconBranch size={14} className="shrink-0 text-warning" />
          ) : (
            <IconCheck size={14} className="shrink-0 text-success" />
          )}
          <span className="min-w-0 truncate @max-[440px]/topbar:sr-only">
            {features > 0 ? (
              <>
                {features}
                <span className="@max-[560px]/topbar:sr-only"> not on main</span>
              </>
            ) : notes ? (
              'Notes not on main'
            ) : (
              'On main'
            )}
          </span>
        </span>
      </Tooltip>
    </p>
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
  features,
  notes,
  merging = false,
  refusal = null,
  onMerge,
  onDismissRefusal,
  onAskEpic,
}: {
  /** The epic's features merged into its branch and not yet into main. */
  features: number
  /** The epic's own notes (its docs commits) are on its branch and not on main. */
  notes: boolean
  merging?: boolean
  /** Why the last merge was refused; null while nothing stands in the way. */
  refusal?: EpicMergeRefusal | null
  onMerge: () => void
  onDismissRefusal?: () => void
  /** On a conflict: ask the epic's agent to bring main into its branch. */
  onAskEpic?: () => void
}) {
  if (!offMain(features, notes)) return null
  return (
    <span className="relative flex">
      <Button size="sm" variant="secondary" icon={<IconGitMerge />} loading={merging} title="Merge to main: the epic stays open" onClick={onMerge}>
        <span className="@max-[520px]/topbar:sr-only">{merging ? 'Merging…' : 'Merge to main'}</span>
      </Button>
      {refusal && !merging && (
        <EpicRefusalCard
          refusal={refusal}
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
  className,
  onDismiss,
  onAskEpic,
}: {
  refusal: EpicMergeRefusal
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
        <p className="m-0 text-sm text-pretty text-text">{refusalWords(refusal)}</p>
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
