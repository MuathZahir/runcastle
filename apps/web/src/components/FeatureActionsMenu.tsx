import { useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { IconArchive, IconBranch, IconCopy, IconMore, IconPencil, IconTrash } from '../icons'
import { IconButton } from '../ui'
import type { ButtonSize } from '../ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

/**
 * One item of a {@link FeatureActionsMenu}. Presentation only — the mutation
 * lives with the caller.
 */
export interface FeatureAction {
  key: string
  label: string
  /** Destructive (Delete, Remove): rendered in `danger`, and sorted last behind a rule. */
  danger?: boolean
  /** Leading 16px icon. Omitted, the well-known keys get theirs (see `KEY_ICON`). */
  icon?: ReactNode
  /** Trailing shortcut hint. */
  kbd?: string
  /** Why it cannot fire right now: shown disabled, the reason as its title. */
  disabled?: string
  /** A title for an enabled item. */
  hint?: string
  /** A rule under this item: the end of a group at the top of the menu. */
  ruleAfter?: boolean
  /**
   * A second list beside the row ("Move to an epic"): the row opens it, and
   * `onSelect` is unused. A disabled row opens nothing.
   */
  submenu?: FeatureActionChoice[]
  onSelect: (triggerRef: RefObject<HTMLButtonElement | null>) => void
}

/** One row of a {@link FeatureAction}'s second list. */
export interface FeatureActionChoice {
  key: string
  label: string
  icon?: ReactNode
  onSelect: () => void
}

/**
 * The icons the callers' existing keys mean, so a caller written before items
 * carried icons still gets one on every row (DESIGN.md principle 7).
 */
const KEY_ICON: Record<string, ReactNode> = {
  'copy-link': <IconCopy />,
  'copy-branch': <IconBranch />,
  archive: <IconArchive />,
  unarchive: <IconArchive />,
  rename: <IconPencil />,
  delete: <IconTrash />,
  remove: <IconTrash />,
}

/**
 * A per-object actions menu — the "…" on a sidebar row, on a project card, in
 * the feature page's topbar. A thin, data-driven shell: it renders whatever
 * {@link FeatureAction}s the caller passes, with destructive items last behind
 * a separator. The trigger is an `IconButton` (tooltip = `label`); the
 * open/close, the outside click and the portal are the `DropdownMenu`
 * primitive's.
 */
export function FeatureActionsMenu({
  actions,
  label = 'Feature actions',
  size = 'sm',
  align = 'end',
  choices,
}: {
  /**
   * Choices above the actions, behind a rule: a feature row's owner choices
   * (`OwnerChoices`, every-feature-has-one-owner decision 11). Absent for a
   * feature with no chat (decision 21).
   */
  choices?: ReactNode
  actions: FeatureAction[]
  /** The trigger's accessible name and tooltip — the rows it serves are not all features. */
  label?: string
  /** The trigger's size: `sm` 24 in rows (default), `md` 28 in a topbar. */
  size?: ButtonSize
  align?: 'start' | 'end'
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)

  if (actions.length === 0 && !choices) return null
  const safe = actions.filter((a) => !a.danger)
  const destructive = actions.filter((a) => a.danger)

  const item = (a: FeatureAction) => [
    a.submenu && !a.disabled ? (
      <DropdownMenuSub key={a.key}>
        <DropdownMenuSubTrigger className="text-sm" icon={a.icon ?? KEY_ICON[a.key]} title={a.hint}>
          {a.label}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="font-sans">
          {a.submenu.map((c) => (
            <DropdownMenuItem key={c.key} className="text-sm" icon={c.icon} onSelect={c.onSelect}>
              {c.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ) : (
    <DropdownMenuItem
      key={a.key}
      className="text-sm"
      tone={a.danger ? 'danger' : 'default'}
      icon={a.icon ?? KEY_ICON[a.key]}
      kbd={a.kbd}
      disabled={!!a.disabled}
      title={a.disabled ?? a.hint}
      onSelect={() => {
        // The menu item disappears as this selection opens a dialog.
        // Put focus on the surviving trigger first so Dialog records a
        // connected opener and can restore keyboard position on close.
        triggerRef.current?.focus()
        a.onSelect(triggerRef)
      }}
    >
      {a.label}
    </DropdownMenuItem>
    ),
    a.ruleAfter ? <DropdownMenuSeparator key={`${a.key}-rule`} /> : null,
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          ref={triggerRef}
          label={label}
          size={size}
          icon={<IconMore />}
          className="shrink-0"
          // The row underneath is itself clickable: opening the menu must not
          // also select the feature. Radix opens on the pointer-down, so that
          // is the event the row must not see either.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        // The owner choices spell each one out over two lines: the owner control's own width.
        className={choices ? 'w-80 font-sans' : 'font-sans'}
        onCloseAutoFocus={(event) => {
          // An action can hand the focus straight on — Delete opens a dialog
          // that focuses its confirm input. Radix would pull it back to the
          // trigger a tick after that, so when anything else already holds
          // the focus, leave it where it is. Escape and an outside click land
          // on <body> and still get the trigger back.
          const focused = document.activeElement
          if (focused && focused !== document.body && focused !== triggerRef.current) {
            event.preventDefault()
          }
        }}
      >
        {choices}
        {choices && actions.length > 0 && <DropdownMenuSeparator />}
        {safe.map(item)}
        {safe.length > 0 && destructive.length > 0 && <DropdownMenuSeparator />}
        {destructive.map(item)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
