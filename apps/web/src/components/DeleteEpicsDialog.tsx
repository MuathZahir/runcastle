import type { ReactNode } from 'react'
import { Button, Dialog, DialogBody, DialogFooter, IconButton, cx } from '../ui'
import { IconGitMerge, IconMessage, IconTrash, IconX, PhaseIcon } from '../icons'

/** One line of the totals: a mark, the count with weight, what happens to them. */
function Total({ mark, count, what, fate, danger = false }: { mark: ReactNode; count: number; what: string; fate: string; danger?: boolean }) {
  return (
    <li className="flex min-h-10 min-w-0 items-center gap-3 px-3.5 py-2">
      <span className="inline-flex size-4 shrink-0 items-center justify-center">{mark}</span>
      <span className="min-w-0 flex-1 truncate text-md text-text">
        <span className="font-semibold tabular-nums">{count}</span> {what}
      </span>
      <span className={cx('shrink-0 text-sm', danger ? 'font-medium text-danger-text' : 'text-text-tertiary')}>{fate}</span>
    </li>
  )
}

/**
 * The one question before epics go (close-and-delete-epics decisions 2, 9): how
 * many, that their chats are gone for good, how many parked drafts go with
 * them, and that what they shipped stays in the project's history. One epic or
 * a selection of 90 asks the same way, once, with no typing: the totals are
 * the friction.
 */
export function DeleteEpicsDialog({
  titles,
  drafts,
  shipped,
  busy = false,
  onConfirm,
  onCancel,
}: {
  /** The epics' names, in the order they list. */
  titles: readonly string[]
  /** Their parked drafts, which are deleted with them. */
  drafts: number
  /** Their shipped features, which stay with no epic. */
  shipped: number
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const one = titles.length === 1
  const what = one ? `“${titles[0]}”` : `${titles.length} epics`
  const shown = titles.slice(0, 4)
  const more = titles.length - shown.length
  return (
    <Dialog open onClose={onCancel} labelledBy="delete-epics-title" size="sm">
      <div className={cx('flex gap-3.5 px-6 pt-6 pb-4', one ? 'items-center' : 'items-start')}>
        <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-danger-subtle text-danger ring-1 ring-[color-mix(in_oklab,var(--color-danger)_30%,transparent)] ring-inset">
          <IconTrash size={18} />
        </span>
        <div className={cx('flex min-w-0 flex-1 flex-col gap-1', !one && 'pt-0.5')}>
          <h2 id="delete-epics-title" className="m-0 text-lg font-semibold break-words text-text">
            Delete {what}?
          </h2>
          {!one && (
            <p className="m-0 line-clamp-2 text-sm text-text-tertiary">
              {shown.join(', ')}
              {more > 0 && ` and ${more} more`}
            </p>
          )}
        </div>
        <IconButton label="Close" size="sm" icon={<IconX />} onClick={onCancel} className={cx('-mr-2 self-start', one ? 'mt-0' : '-mt-1')} />
      </div>
      <DialogBody>
        <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle rounded-lg bg-fill-card p-0 ring-1 ring-border-subtle ring-inset">
          <Total
            mark={<IconMessage size={14} className="text-danger" />}
            count={titles.length}
            what={one ? 'chat' : 'chats'}
            fate="Gone for good"
            danger
          />
          {drafts > 0 && (
            <Total
              mark={<PhaseIcon phase="draft" size={14} label="" />}
              count={drafts}
              what={drafts === 1 ? 'parked draft' : 'parked drafts'}
              fate={`Go${drafts === 1 ? 'es' : ''} with ${one ? 'it' : 'them'}`}
            />
          )}
          {shipped > 0 && (
            <Total
              mark={<IconGitMerge size={14} className="text-success" />}
              count={shipped}
              what={shipped === 1 ? 'shipped feature' : 'shipped features'}
              fate={`Stay${shipped === 1 ? 's' : ''} in the history`}
            />
          )}
        </ul>
      </DialogBody>
      <DialogFooter start={<span>This can’t be undone.</span>}>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="danger" icon={<IconTrash />} loading={busy} onClick={onConfirm}>
          {one ? 'Delete epic' : `Delete ${titles.length} epics`}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
