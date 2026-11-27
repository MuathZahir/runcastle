import {
  INVOLVEMENT_HINT,
  INVOLVEMENT_LABEL,
  INVOLVEMENT_LEVELS,
  INVOLVEMENT_NAME,
  type Involvement,
} from '@runcastle/core'
import { IconBolt, IconChevronDown } from '../../icons'
import { cx } from '../../ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu'
import {
  SELECT_MARKED,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from '../../ui/select'

/**
 * "Involve me in" (docs/features/how-involved-am-i): how involved the human is
 * in a feature, picked from four nested levels. Two controls share one look:
 * {@link InvolvementSelect} for one feature (a feature card's row, the
 * feature's header) and {@link SetAllInvolvement} for every feature of an epic.
 *
 * Closed, each reads "Involve me in: <level>", the setting named with its
 * value, so it never needs a legend. Open, every level carries one line of what
 * it means, so the four read as the nesting they are.
 */

/** How many of the three bars a level lights: how much the agent carries alone. */
const BARS: Record<Exclude<Involvement, 'nothing'>, 1 | 2 | 3> = { everything: 1, designsAndResult: 2, resultOnly: 3 }

/** Three bars climbing, `lit` of them in the accent: the levels rising toward "Nothing"'s bolt. */
function ChargeBars({ lit, size }: { lit: 1 | 2 | 3; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className="text-accent">
      {[5, 8.5, 12].map((h, i) => (
        <rect
          key={h}
          x={1.75 + i * 4.5}
          y={14 - h}
          width={3.5}
          height={h}
          rx={1}
          fill="currentColor"
          opacity={i < lit ? 1 : 0.3}
        />
      ))}
    </svg>
  )
}

/**
 * Each level's mark, bare on the row with no tile (the design "Involve me in,
 * level marks"): three bars that fill as the human steps back, and for
 * "Nothing" a glowing lightning bolt: the agent carries the feature to the
 * merge by itself.
 */
export function LevelMark({ level, size = 'sm' }: { level: Involvement; size?: 'sm' | 'lg' }) {
  const px = size === 'sm' ? 16 : 20
  const glyph =
    level === 'nothing' ? (
      <IconBolt size={px} className="text-involve-bolt drop-shadow-[0_0_5px_var(--color-involve-bolt-glow)]" />
    ) : (
      <ChargeBars lit={BARS[level]} size={px} />
    )
  // `lg` keeps the old tile's 28px column but only the label's 20px line of height, so the bare mark centres on the label, not below it.
  return <span className={cx('grid shrink-0 place-items-center', size === 'sm' ? 'size-[18px]' : 'h-5 w-7')}>{glyph}</span>
}

/** A level's name; "Nothing" is gold, the bolt's own colour. */
export function LevelName({ level }: { level: Involvement }) {
  return level === 'nothing' ? (
    <span className="font-medium text-involve-bolt-text">{INVOLVEMENT_LABEL[level]}</span>
  ) : (
    <>{INVOLVEMENT_LABEL[level]}</>
  )
}

/**
 * "Mixed": one small dot per level the features hold, in the order of the
 * levels, bare like the marks. The accent strengthens as the bars do, toward
 * the bolt's gold.
 */
function MixedMark({ levels }: { levels: readonly Involvement[] }) {
  const held = INVOLVEMENT_LEVELS.filter((l) => levels.includes(l))
  const dot: Record<Involvement, string> = {
    everything: 'bg-accent opacity-40',
    designsAndResult: 'bg-accent opacity-70',
    resultOnly: 'bg-accent',
    nothing: 'bg-involve-bolt',
  }
  return (
    <span className="flex size-[18px] shrink-0 items-center justify-center gap-px">
      {held.map((l) => (
        <span key={l} className={cx('size-1 shrink-0 rounded-full', dot[l])} />
      ))}
    </span>
  )
}

/** "Involve me in: <level>", the level in the stronger grey. */
function TriggerWords({ level }: { level: Involvement | null }) {
  return (
    <span className="min-w-0 truncate">
      {INVOLVEMENT_NAME}: <span className="font-medium text-text">{level ? <LevelName level={level} /> : 'Mixed'}</span>
    </span>
  )
}

const LIST_W = 'w-80'

/**
 * One feature's level. `onChange` fires with the new level; the caller saves
 * it. `disabled` while a save is in flight or the feature is shipped.
 */
export function InvolvementSelect({
  value,
  onChange,
  size = 'sm',
  disabled = false,
  align = 'end',
}: {
  value: Involvement
  onChange: (level: Involvement) => void
  /** `sm` in a card's row (24px), `md` in a page header (32px). */
  size?: keyof typeof SELECT_MARKED
  disabled?: boolean
  align?: 'start' | 'end'
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Involvement)} disabled={disabled}>
      <SelectTrigger marked={size} aria-label={`${INVOLVEMENT_NAME}: ${INVOLVEMENT_LABEL[value]}`}>
        <LevelMark level={value} />
        <TriggerWords level={value} />
      </SelectTrigger>
      <SelectContent align={align} className={LIST_W}>
        <SelectGroup>
          <SelectLabel>{INVOLVEMENT_NAME}</SelectLabel>
          {INVOLVEMENT_LEVELS.map((level) => (
            <SelectItem
              key={level}
              value={level}
              mark={<LevelMark level={level} size="lg" />}
              description={INVOLVEMENT_HINT[level]}
            >
              <LevelName level={level} />
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** The one level every feature shares, or null when they differ (or there are none). */
export function sharedLevel(levels: readonly Involvement[]): Involvement | null {
  const first = levels[0]
  return first && levels.every((l) => l === first) ? first : null
}

/**
 * "Set all to…" on an epic: the epic's features' level, and one pick that sets
 * every one of them (decision 4). Closed, it says the level they share, or
 * "Mixed"; there is no undo (decision 7), so the menu says how many features a
 * pick changes.
 */
export function SetAllInvolvement({
  levels,
  onSetAll,
  disabled = false,
}: {
  /** The level of each of the epic's features that a pick would change. */
  levels: readonly Involvement[]
  onSetAll: (level: Involvement) => void
  disabled?: boolean
}) {
  const shared = sharedLevel(levels)
  const n = levels.length
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled || n === 0}
        aria-label={`${INVOLVEMENT_NAME} for all features: ${shared ? INVOLVEMENT_LABEL[shared] : 'Mixed'}`}
        className={SELECT_MARKED.md}
      >
        {shared ? <LevelMark level={shared} /> : <MixedMark levels={levels} />}
        <TriggerWords level={shared} />
        <IconChevronDown size={14} className="shrink-0 text-icon" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={LIST_W}>
        <DropdownMenuLabel>
          Set all {n} {n === 1 ? 'feature' : 'features'} to…
        </DropdownMenuLabel>
        {INVOLVEMENT_LEVELS.map((level) => (
          <DropdownMenuItem
            key={level}
            mark={<LevelMark level={level} size="lg" />}
            description={INVOLVEMENT_HINT[level]}
            current={shared === level}
            onSelect={() => onSetAll(level)}
          >
            <LevelName level={level} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The four levels as a menu's side list: each with its one line of what it
 * means, the one held now ticked. `held` is null when the features differ.
 */
function LevelList({ held, onPick }: { held: Involvement | null; onPick: (level: Involvement) => void }) {
  return (
    <>
      {INVOLVEMENT_LEVELS.map((level) => (
        <DropdownMenuItem
          key={level}
          mark={<LevelMark level={level} size="lg" />}
          description={INVOLVEMENT_HINT[level]}
          current={held === level}
          onSelect={() => onPick(level)}
        >
          <LevelName level={level} />
        </DropdownMenuItem>
      ))}
    </>
  )
}

/**
 * A feature's "Involve me in" as the first line of its "⋯" menu
 * (a-simpler-feature-top-bar decisions 3, 8): the setting's name, its level
 * quiet on the right, and the four levels beside the menu. Greyed out, with
 * its level still said, once the feature has shipped or been archived.
 */
export function InvolvementMenuLine({
  value,
  onChange,
  disabled = false,
}: {
  value: Involvement
  onChange: (level: Involvement) => void
  disabled?: boolean
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled} mark={<LevelMark level={value} />} value={<LevelName level={value} />}>
        {INVOLVEMENT_NAME}
      </DropdownMenuSubTrigger>
      {/* No heading: the row it opens from already says "Involve me in". */}
      <DropdownMenuSubContent className={LIST_W}>
        <LevelList held={value} onPick={onChange} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/**
 * An epic's "Set all 4 features to…" as a line of its "⋯" menu (decisions 4,
 * 9): named for what it does, the level the features share (or "Mixed") quiet
 * on the right, and the four levels beside the menu. There is no undo
 * (how-involved-am-i decision 7), so the line counts the features a pick changes.
 */
export function SetAllMenuLine({
  levels,
  onSetAll,
  disabled = false,
}: {
  /** The level of each of the epic's features that a pick would change. */
  levels: readonly Involvement[]
  onSetAll: (level: Involvement) => void
  disabled?: boolean
}) {
  const shared = sharedLevel(levels)
  const n = levels.length
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger
        disabled={disabled || n === 0}
        mark={shared ? <LevelMark level={shared} /> : <MixedMark levels={levels} />}
        value={shared ? <LevelName level={shared} /> : 'Mixed'}
      >
        Set all {n} {n === 1 ? 'feature' : 'features'} to…
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={LIST_W}>
        <DropdownMenuLabel>{INVOLVEMENT_NAME}</DropdownMenuLabel>
        <LevelList held={shared} onPick={onSetAll} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
