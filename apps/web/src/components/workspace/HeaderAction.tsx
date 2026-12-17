import type { ReactNode } from 'react'
import type { ActionKind, NextAction } from '../../lib/feature-ui'
import { Button, ShrinkingLabel, SplitButton, type ButtonVariant } from '../../ui'
import { ACTION_ICON } from './NextStepBar'

/**
 * One of the feature header's buttons (you-always-know-what-s-waiting decision
 * 6) — the status's primary, or the quiet Merge beside it (see
 * `headerActions`). Small, to sit in the 44px row; a disabled one says why in
 * its title, since the row has no room for a caption. A danger action (Stop)
 * stays danger; `quiet` is the secondary look Merge wears beside the primary.
 */
export function HeaderAction({
  action,
  busy,
  onAction,
  split,
  menu,
  quiet = false,
  loading = false,
}: {
  action: NextAction
  busy: boolean
  onAction: (kind: ActionKind) => void
  /**
   * Test drive's scenarios, behind a caret when this is Test drive. `tail` is
   * the end of `label` that truncates first in a crowded row (the scenario's
   * name); the rest of the label stays whole. Give way in the bar with
   * `PageTopbar`'s `actionsGiveWay`.
   */
  split?: { kind: ActionKind; label: string; picker: ReactNode; menuLabel: string; tail?: string | null }
  /**
   * Other ways to do this action, behind a caret when this is that action:
   * Merge's "Open pull request into main…" (open-a-pull-request-instead-of-merging).
   */
  menu?: { kind: ActionKind; items: ReactNode; menuLabel: string }
  /** The second button of the row: Merge beside the need's own. */
  quiet?: boolean
  /** A spinner in place of its icon: the merge it started is still running (merge-answers-right-away decision 2). */
  loading?: boolean
}) {
  const variant: ButtonVariant = action.danger ? 'danger' : quiet ? 'secondary' : 'primary'
  const props = {
    size: 'sm' as const,
    variant,
    icon: ACTION_ICON[action.kind],
    disabled: busy || !!action.disabled,
    loading,
    title: action.disabled ?? action.hint,
    onClick: () => onAction(action.kind),
  }
  if (split?.kind === action.kind) {
    const tail = split.tail && split.label.endsWith(split.tail) ? split.tail : null
    return (
      <SplitButton {...props} picker={split.picker} menuLabel={split.menuLabel} shrinks={!!tail}>
        {tail ? <ShrinkingLabel lead={split.label.slice(0, -tail.length)} tail={tail} /> : split.label}
      </SplitButton>
    )
  }
  if (menu?.kind === action.kind) {
    return (
      <SplitButton {...props} menu={menu.items} menuLabel={menu.menuLabel}>
        {quiet ? <span className="@max-[480px]/topbar:sr-only">{action.label}</span> : action.label}
      </SplitButton>
    )
  }
  // On a narrow bar (`actionsGiveWay` below 480px) the quiet one keeps only its glyph, so the title keeps its words.
  return <Button {...props}>{quiet ? <span className="@max-[480px]/topbar:sr-only">{action.label}</span> : action.label}</Button>
}
