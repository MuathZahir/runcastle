import type { PackageGroup, ReviewPackage } from '@runcastle/core'
import { IconAlert, IconEye, IconPlay } from '../../icons'
import { Button, cx } from '../../ui'
import { WELL } from '../chat/thread/surfaces'
import { packageScenarios, packageShots, packageStale } from '../../lib/feature-ui/review-package'
import { useIsPhone } from '../../lib/use-phone'

/** A picture filling its tile; every thumbnail in a package is this. */
export function PackageFrame({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return <img src={src} alt={alt} className={cx('block aspect-[16/10] w-full bg-surface-inset object-cover object-top', className)} />
}

/** The walkthrough's tile: the pass's first picture when it has one, with the play mark. */
export function PackageVideoFrame({ poster, className }: { poster?: string; className?: string }) {
  return (
    <span className={cx('relative block', className)}>
      {poster ? <PackageFrame src={poster} alt="" /> : <span className="block aspect-[16/10] w-full bg-surface-inset" />}
      <span className="absolute inset-0 grid place-items-center bg-[color-mix(in_oklab,black_35%,transparent)]">
        <IconPlay size={18} className="text-white" />
      </span>
    </span>
  )
}

/** How many tiles the card's sheet holds; the last one counts what did not fit. */
const SHEET_TILES = 6

/** The out-of-date sentence, in the warning's colour, set right above the pictures it is about. */
export function StaleLine({ text, className }: { text: string; className?: string }) {
  return (
    <span role="note" className={cx('flex items-start gap-1.5 text-xs text-warning-text', className)}>
      <IconAlert size={12} className="mt-0.5 shrink-0 text-warning" />
      <span className="min-w-0">{text}</span>
    </span>
  )
}

/** A scenario's name, the lead's line on what to check, and why it could not be set up when the review failed to. */
export function ScenarioWords({ group, size = 'md' }: { group: PackageGroup; size?: 'md' | 'sm' }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className={cx('min-w-0 font-medium text-text', size === 'md' ? 'text-md' : 'text-sm')}>{group.name}</span>
      {group.check && <span className={cx('min-w-0 text-text-secondary', size === 'md' ? 'text-sm' : 'text-xs')}>{group.check}</span>}
      {group.failure && <span className="min-w-0 text-xs text-danger-text">Could not set this up: {group.failure}</span>}
    </span>
  )
}

/**
 * The button that starts a test drive at a scenario, or switches a running one to it.
 * On a desk it is centred on the name's line; on a phone it is a thumb's size.
 */
export function DriveThis({ name, onDrive }: { name: string | null; onDrive: () => void }) {
  const phone = useIsPhone()
  return (
    <Button
      size={phone ? 'touch' : 'sm'}
      className={phone ? undefined : '-my-0.5'}
      icon={<IconPlay />}
      aria-label={name ? `Drive ${name}` : 'Drive this'}
      onClick={onDrive}
    >
      Drive this
    </Button>
  )
}

/**
 * What a review left, as one attachment in a chat: its verdict, a contact sheet
 * of what is inside, and the scenarios to drive. The verdict and the sheet open
 * the package's page; each scenario's "Drive this" starts a test drive there.
 */
export function ReviewPackageCard({ pack, onOpen, onDrive }: { pack: ReviewPackage; onOpen: () => void; onDrive?: (file: string) => void }) {
  const shots = packageShots(pack)
  const room = pack.hasWalkthrough ? SHEET_TILES - 1 : SHEET_TILES
  const hidden = Math.max(0, shots.length - room)
  const stale = packageStale(pack)
  const scenarios = packageScenarios(pack)
  return (
    <div className={cx(WELL, 'flex w-full max-w-[520px] min-w-0 flex-col overflow-hidden')}>
      <button
        type="button"
        aria-label="Open the review package"
        onClick={onOpen}
        className="flex w-full min-w-0 cursor-pointer flex-col gap-2.5 p-3 text-left transition-colors duration-(--dur-1) hover:bg-surface-hover"
      >
        <span className="flex min-w-0 items-center gap-2">
          <IconEye size={16} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate text-md font-medium text-text">Review package</span>
        </span>
        <span className="text-sm text-text-secondary">{pack.verdict}</span>
        {stale && (shots.length > 0 || pack.hasWalkthrough) && <StaleLine text={stale} />}
        {(shots.length > 0 || pack.hasWalkthrough) && (
          <span className="grid grid-cols-3 gap-1 overflow-hidden rounded-md">
            {pack.hasWalkthrough && <PackageVideoFrame poster={shots[0]?.src} />}
            {shots.slice(0, room).map((shot, i) => (
              <span key={shot.id} className="relative block">
                <PackageFrame src={shot.src} alt={shot.caption} />
                {hidden > 0 && i === room - 1 && (
                  <span className="absolute inset-0 grid place-items-center bg-[color-mix(in_oklab,black_55%,transparent)] text-sm font-medium text-white">
                    +{hidden}
                  </span>
                )}
              </span>
            ))}
          </span>
        )}
        {pack.empty && <span className="text-xs text-text-tertiary">{pack.empty}</span>}
      </button>
      {scenarios.length > 0 && (
        <ul aria-label="Scenarios to drive" className="m-0 flex list-none flex-col p-0">
          {scenarios.map((group) => (
            <li key={group.id} className="flex min-w-0 items-start gap-3 border-t border-border-subtle px-3 py-2.5">
              <ScenarioWords group={group} />
              <DriveThis name={group.name} onDrive={() => onDrive?.(group.file)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * An earlier copy of a package that was posted again further down: one line,
 * so a chat never holds two full ones. It still opens the package.
 */
export function ReviewPackageOlderLine({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-label="Open the review package"
      onClick={onOpen}
      className={cx(
        WELL,
        'flex h-(--control-h) w-full max-w-[520px] min-w-0 cursor-pointer items-center gap-2 px-3 text-left transition-colors duration-(--dur-1) hover:bg-surface-hover',
      )}
    >
      <IconEye size={14} className="shrink-0 text-icon" />
      <span className="shrink-0 text-sm text-text-secondary">Review package</span>
      <span className="min-w-0 truncate text-sm text-text-tertiary">· shown again below</span>
    </button>
  )
}
