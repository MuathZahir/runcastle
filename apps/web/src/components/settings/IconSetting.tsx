import { initialsOf } from '../../lib/project-rail'
import { Button } from '../../ui'
import { ProjectIcon } from '../ProjectIcon'
import { SettingLine } from './SettingRow'

/**
 * This project's icon (projects-show-their-own-logo): what its tile shows now,
 * the letters instead, or an agent asked in a project chat to draw it again.
 */
export function IconSetting({
  name,
  icon,
  drawnFrom,
  letters,
  onLetters,
  onIcon,
  onDraw,
}: {
  name: string
  /** The icon an agent drew, if any. Kept while the letters show. */
  icon: string | null
  /** The repo file it was drawn from. */
  drawnFrom?: string | null
  /** The human chose the letters over the icon. */
  letters: boolean
  onLetters: () => void
  onIcon: () => void
  /** Opens a project chat with the request written, ready to send. */
  onDraw: () => void
}) {
  const shown = icon && !letters
  return (
    <SettingLine
      label="Icon"
      description="Shown on this project’s tile. An agent draws it once from the project’s logo. To change it, ask in a project chat."
      control={
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-fill text-md font-medium tracking-tight text-text-secondary shadow-[inset_0_0_0_1px_var(--color-border)] select-none">
            {shown ? <ProjectIcon src={icon} /> : initialsOf(name)}
          </span>
          <span className="min-w-0 flex-1 text-xs text-text-tertiary">
            {shown && drawnFrom && (
              <>
                Drawn from
                <span className="block truncate text-left font-mono" dir="rtl" title={drawnFrom}>
                  <bdi>{drawnFrom}</bdi>
                </span>
              </>
            )}
            {shown && !drawnFrom && 'Drawn by an agent'}
            {!shown && (icon ? 'Letters, as you chose' : 'Letters, no icon yet')}
          </span>
        </div>
      }
      below={
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {icon && letters ? (
            <Button size="sm" onClick={onIcon}>
              Use the icon
            </Button>
          ) : (
            <Button size="sm" onClick={onDraw}>
              {icon ? 'Redraw in a chat' : 'Draw one in a chat'}
            </Button>
          )}
          {shown && (
            <Button size="sm" variant="ghost" onClick={onLetters}>
              Use letters
            </Button>
          )}
        </div>
      }
    />
  )
}
