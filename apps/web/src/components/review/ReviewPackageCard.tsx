import type { PackageGroup, ReviewPackage } from '@runcastle/core'
import { IconAlert, IconChevronRight, IconEye, IconPlay } from '../../icons'
import { Button, Tooltip, cx } from '../../ui'
import { WELL } from '../chat/thread/surfaces'
import { findingsWords, packageScenarios, packageShots, packageStale } from '../../lib/feature-ui/review-package'
import { useIsPhone } from '../../lib/use-phone'

/** A picture filling its tile; every thumbnail in a package is this. */
export function PackageFrame({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return <img src={src} alt={alt} className={cx('block aspect-[16/10] w-full bg-fill object-cover object-top', className)} />
}

/** The walkthrough's tile: the pass's first picture when it has one, with the play mark. */
export function PackageVideoFrame({ poster, className }: { poster?: string; className?: string }) {
  return (
    <span className={cx('relative block', className)}>
      {poster ? <PackageFrame src={poster} alt="" /> : <span className="block aspect-[16/10] w-full bg-fill" />}
      <span className="absolute inset-0 grid place-items-center bg-[color-mix(in_oklab,black_35%,transparent)]">
        <IconPlay size={18} className="text-white" />
      </span>
    </span>
  )
}

/** How many tiles the card's one row of pictures holds; the last one counts what did not fit. */
const STRIP_TILES = 4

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
      {group.check && <span className={cx('min-w-0 text-text-tertiary', size === 'md' ? 'text-sm' : 'text-xs')}>{group.check}</span>}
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
      variant="ghost"
      className={phone ? undefined : '-my-0.5'}
      icon={<IconPlay />}
      aria-label={name ? `Drive ${name}` : 'Drive this'}
      onClick={onDrive}
    >
      Drive
    </Button>
  )
}

/** The review's findings in a few words, a defect in the warning's colour: the one fact the strip leads with. */
export function FindingsMark({ pack }: { pack: ReviewPackage }) {
  const defects = pack.findings.some((f) => f.kind === 'defect')
  if (!pack.findings.length) return <span className="text-text-tertiary">No findings</span>
  return <span className={defects ? 'text-warning-text' : 'text-text-secondary'}>{findingsWords(pack.findings)}</span>
}

/**
 * A review package's strip: one line with what it found and the way in, one
 * row of pictures, and the scenarios to drive as small buttons, each with the
 * lead's line on what to check as its tooltip. The pictures and "Open" open
 * the package's page, where the rest is.
 */
export function ReviewStrip({
  pack,
  onOpen,
  onDrive,
  verdict = false,
}: {
  pack: ReviewPackage
  onOpen: () => void
  onDrive?: (file: string) => void
  /** Show the review's verdict under its line: for a package on its own, with no summary above to say what was built. */
  verdict?: boolean
}) {
  const phone = useIsPhone()
  const shots = packageShots(pack)
  const pictures = shots.length > 0 || pack.hasWalkthrough
  const room = pack.hasWalkthrough ? STRIP_TILES - 1 : STRIP_TILES
  const hidden = Math.max(0, shots.length - room)
  const stale = packageStale(pack)
  const scenarios = packageScenarios(pack)
  return (
    <div className="flex min-w-0 flex-col gap-2.5 p-3.5">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <IconEye size={14} className="shrink-0 text-icon" />
        <span className="shrink-0 text-text-secondary">{pack.passKind === 'verification' ? 'Verification' : 'Review'}</span>
        <span aria-hidden className="text-text-tertiary">·</span>
        <span className="min-w-0 flex-1 truncate">
          <FindingsMark pack={pack} />
        </span>
        <Button size={phone ? 'touch' : 'sm'} variant="ghost" className={phone ? undefined : '-my-1 -mr-1.5'} aria-label="Open the review package" onClick={onOpen}>
          Open
          <IconChevronRight size={12} className="-mr-0.5 shrink-0" />
        </Button>
      </div>
      {verdict && <p className="m-0 text-sm text-text">{pack.verdict}</p>}
      {stale && pictures && <StaleLine text={stale} />}
      {pictures && (
        <button
          type="button"
          aria-label="Open the pictures"
          onClick={onOpen}
          className="grid min-w-0 cursor-pointer grid-cols-4 gap-1 overflow-hidden rounded-md transition-opacity duration-(--dur-1) hover:opacity-85"
        >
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
        </button>
      )}
      {pack.empty && <span className="text-xs text-text-tertiary">{pack.empty}</span>}
      {scenarios.length > 0 && (
        <ul aria-label="Scenarios to drive" className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
          {scenarios.map((group) => (
            <li key={group.id} className="min-w-0">
              <Tooltip label={group.failure ? `Could not set this up: ${group.failure}` : (group.check ?? group.name)}>
                <Button size={phone ? 'touch' : 'sm'} variant="secondary" icon={<IconPlay />} aria-label={`Drive ${group.name}`} onClick={() => onDrive?.(group.file)}>
                  {group.name}
                </Button>
              </Tooltip>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * What a review left, as one attachment in a chat, when no summary closes it
 * (a review mid-feature): the strip, with the verdict under its line. A
 * finished feature's package is the lower half of its summary card instead.
 */
export function ReviewPackageCard({ pack, onOpen, onDrive }: { pack: ReviewPackage; onOpen: () => void; onDrive?: (file: string) => void }) {
  return (
    <div className={cx(WELL, 'flex w-full max-w-[520px] min-w-0 flex-col overflow-hidden')}>
      <ReviewStrip pack={pack} onOpen={onOpen} onDrive={onDrive} verdict />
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
        'flex h-(--control-h) w-full max-w-[520px] min-w-0 cursor-pointer items-center gap-2 px-3 text-left transition-colors duration-(--dur-1) hover:bg-fill',
      )}
    >
      <IconEye size={14} className="shrink-0 text-icon" />
      <span className="shrink-0 text-sm text-text-secondary">Review package</span>
      <span className="min-w-0 truncate text-sm text-text-tertiary">· shown again below</span>
    </button>
  )
}
