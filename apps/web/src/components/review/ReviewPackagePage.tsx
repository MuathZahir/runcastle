import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PackageFinding, ReviewPackage } from '@runcastle/core'
import { IconAlert, IconChevronRight, IconEye, IconX } from '../../icons'
import { Dialog, Disclosure, IconButton, cx } from '../../ui'
import { firstStop, packageShots, packageStale, packageStops, type PackageStop } from '../../lib/feature-ui/review-package'
import { useIsPhone } from '../../lib/use-phone'
import { Markdown } from '../Markdown'
import { Term } from '../Term'
import { DriveThis, FindingsMark, PackageFrame, PackageVideoFrame, ScenarioWords, StaleLine } from './ReviewPackageCard'
import { ReviewCallRow } from './ReviewCallRow'
import { FeatureSummaryBody, SummaryEyebrow } from '../summary/FeatureSummary'

/** One finding, whole: what happened, where, and how to see it again. */
function FindingBlock({ finding }: { finding: PackageFinding }) {
  const defect = finding.kind === 'defect'
  return (
    <article className="flex min-w-0 flex-col gap-2">
      <h4 className={cx('m-0 flex items-start gap-2 text-base font-medium', defect ? 'text-text' : 'text-text-secondary')}>
        <IconAlert size={16} className={cx('mt-0.5 shrink-0', defect ? 'text-warning' : 'text-icon')} />
        <span className="min-w-0">{finding.title}</span>
      </h4>
      <div className="flex min-w-0 flex-col gap-2 pl-6">
        <p className="m-0 text-sm whitespace-pre-wrap text-text-secondary">{finding.detail}</p>
        <dl className="m-0 grid min-w-0 grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-text-tertiary">Where</dt>
          <dd className="m-0 min-w-0 break-words text-text-secondary">{finding.location}</dd>
          {finding.reproStep && (
            <>
              <dt className="text-text-tertiary">To see it</dt>
              <dd className="m-0 min-w-0 break-words whitespace-pre-wrap text-text-secondary">{finding.reproStep}</dd>
            </>
          )}
          <dt className="text-text-tertiary">Cites</dt>
          <dd className="m-0 min-w-0 break-words text-text-tertiary">{finding.citation}</dd>
        </dl>
      </div>
    </article>
  )
}

/** Every finding of the pass on one page, defects first. */
function FindingsBody({ findings }: { findings: readonly PackageFinding[] }) {
  const defects = findings.filter((f) => f.kind === 'defect')
  const observations = findings.filter((f) => f.kind === 'observation')
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex w-full max-w-[680px] min-w-0 flex-col gap-8 px-5 py-6">
        {[
          { title: 'Defects', list: defects },
          { title: 'Observations', list: observations },
        ].map(
          ({ title, list }) =>
            list.length > 0 && (
              <section key={title} className="flex min-w-0 flex-col gap-5">
                <h3 className="m-0 text-lg font-semibold text-text">{title}</h3>
                {list.map((finding) => (
                  <FindingBlock key={finding.id} finding={finding} />
                ))}
              </section>
            ),
        )}
      </div>
    </div>
  )
}

/** What the stage shows for the stop in front. */
function StageBody({ stop, walkthrough }: { stop: PackageStop; walkthrough: ReactNode }) {
  switch (stop.kind) {
    case 'video':
      return <div className="flex min-h-0 flex-1 flex-col bg-fill p-3">{walkthrough}</div>
    case 'findings':
      return <FindingsBody findings={stop.findings} />
    case 'shot':
      return (
        <div className="min-h-0 flex-1 bg-fill p-3">
          <img src={stop.shot.src} alt={stop.shot.caption} className="block h-full w-full object-contain" />
        </div>
      )
    case 'call':
      return (
        <div className="min-h-0 flex-1 overflow-auto p-5">
          <ReviewCallRow call={stop.call} defaultOpen />
        </div>
      )
  }
}

/** A stop's mark in the list: its thumbnail, or what stands in for one. */
function RowMark({ stop, poster }: { stop: PackageStop; poster?: string }) {
  if (stop.kind === 'shot') return <PackageFrame src={stop.shot.src} alt="" />
  if (stop.kind === 'video') return <PackageVideoFrame poster={poster} />
  const tile = 'grid aspect-[16/10] w-full place-items-center bg-fill'
  if (stop.kind === 'findings') {
    const defect = stop.findings.some((f) => f.kind === 'defect')
    return (
      <span className={tile}>
        <IconAlert size={14} className={defect ? 'text-warning' : 'text-icon'} />
      </span>
    )
  }
  return <span className={cx(tile, 'font-mono text-xs text-text-secondary')}>{stop.call.result.ok ? stop.call.result.status : '—'}</span>
}

/** One row of the package's list. */
function StopRow({ stop, poster, active, onPick }: { stop: PackageStop; poster?: string; active: boolean; onPick: () => void }) {
  const row = useRef<HTMLButtonElement>(null)
  const was = useRef(active)
  // The list follows the arrows, where it scrolls by itself. On a phone it sits
  // under the stage in one scroll, and moving that would hide what just changed.
  // Not on opening: the page then starts at its top, where the summary is.
  useEffect(() => {
    const changed = was.current !== active
    was.current = active
    const list = row.current?.closest('aside')
    if (!changed || !active || !list || getComputedStyle(list).overflowY === 'visible') return
    row.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active])
  return (
    <button
      ref={row}
      type="button"
      aria-current={active}
      onClick={onPick}
      className={cx(
        'flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md p-1.5 text-left transition-colors duration-(--dur-1)',
        active ? 'card' : 'hover:bg-fill',
      )}
    >
      <span className="w-14 shrink-0 overflow-hidden rounded-sm">
        <RowMark stop={stop} poster={poster} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cx('line-clamp-2 min-w-0 text-xs', active ? 'text-text' : 'text-text-secondary', stop.kind === 'call' && 'font-mono')}>
          {stop.title}
        </span>
      </span>
    </button>
  )
}

/**
 * The review's own line: what it found, then its verdict. Under a summary the
 * verdict stays out, since the summary already says what was built; the full
 * account below still has it.
 */
function Words({ pack }: { pack: ReviewPackage }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-1.5">
      <p className="m-0 flex min-w-0 items-center gap-2 text-sm">
        <span className="shrink-0 text-text-secondary">{pack.passKind === 'verification' ? 'Verification' : 'Review'}</span>
        <span aria-hidden className="text-text-tertiary">·</span>
        <FindingsMark pack={pack} />
      </p>
      {!pack.summary && <p className="m-0 text-sm text-text">{pack.verdict}</p>}
      {pack.empty && <p className="m-0 text-sm text-text-tertiary">{pack.empty}</p>}
    </div>
  )
}

/**
 * What the lead decided without the human (docs/features/how-involved-am-i
 * decisions 2, 6), so they see it before they merge. Each is a decision in
 * the feature's decisions.md; telling the lead overturns one.
 */
function DecidedWithoutYou({ pack }: { pack: ReviewPackage }) {
  const list = pack.decidedWithoutYou ?? []
  // A package with a summary lists its decisions there.
  if (!list.length || pack.summary) return null
  return (
    <section aria-labelledby="decided-without-you" className="flex min-w-0 flex-col gap-1.5 px-1.5">
      <h3 id="decided-without-you" className="m-0 flex items-baseline gap-1.5 text-xs font-medium text-text-tertiary">
        Decided without you
        <span className="font-normal tabular-nums">{list.length}</span>
      </h3>
      <ol className="m-0 flex min-w-0 list-none flex-col gap-1 p-0">
        {list.map((d) => (
          <li key={d.n} className="flex min-w-0 items-baseline gap-2 text-sm text-text-secondary">
            <span className="w-4 shrink-0 text-right text-xs text-text-tertiary tabular-nums">{d.n}</span>
            <span className="min-w-0 break-words">{d.title}</span>
          </li>
        ))}
      </ol>
      <p className="m-0 pl-6 text-xs text-text-tertiary">To change one, tell the feature’s lead.</p>
    </section>
  )
}

/**
 * The feature's one summary, first on the page (a-finished-feature-tells-you-what-matters-in-one-summary
 * decision 9), ruled off from the review below it.
 */
function Summary({ pack }: { pack: ReviewPackage }) {
  if (!pack.summary) return null
  return (
    <section aria-label="What you got" className="flex min-w-0 flex-col gap-2 border-b border-border px-1.5 pb-4">
      <SummaryEyebrow />
      <FeatureSummaryBody summary={pack.summary} />
    </section>
  )
}

function Account({ pack }: { pack: ReviewPackage }) {
  if (!pack.account) return null
  return (
    <Disclosure size="sm" title="Full account" className="px-1.5">
      <Markdown source={pack.account} />
    </Disclosure>
  )
}

/** The page's body: one thing large on the stage, and everything else listed beside it. */
function PackageBody({ pack, walkthrough, onDrive }: { pack: ReviewPackage; walkthrough: ReactNode; onDrive?: (file: string) => void }) {
  const stops = packageStops(pack)
  const [id, setId] = useState(firstStop(stops)?.id)
  const at = Math.max(0, stops.findIndex((stop) => stop.id === id))
  const stop = stops[at]
  const step = (by: number) => {
    const target = stops[at + by]
    if (target) setId(target.id)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // A focused video keeps its arrows for seeking.
      if (e.target instanceof HTMLMediaElement) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step(1)
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step(-1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const control = useIsPhone() ? 'touch' : 'sm'

  if (!stop) {
    return (
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex w-full max-w-[680px] min-w-0 flex-col gap-4 px-3.5 py-6">
          <Summary pack={pack} />
          <Words pack={pack} />
          <DecidedWithoutYou pack={pack} />
          {pack.groups
            .filter((group) => group.file)
            .map((group) => (
              <div key={group.id} className="flex min-w-0 items-start gap-2 px-1.5">
                <ScenarioWords group={group} size="sm" />
                <DriveThis name={group.name} onDrive={() => onDrive?.(group.file!)} />
              </div>
            ))}
          <Account pack={pack} />
        </div>
      </div>
    )
  }

  const poster = packageShots(pack)[0]?.src
  const stale = packageStale(pack)
  const loose = stops.filter((s) => s.group === null)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto md:flex-row md:overflow-hidden">
      <section aria-label="In front" className={cx(stop.kind === 'shot' || stop.kind === 'video' ? 'h-[58dvh]' : '', 'flex shrink-0 flex-col border-b border-border md:h-auto md:min-w-0 md:flex-1 md:shrink md:border-r md:border-b-0')}>
        {stale && (stop.kind === 'shot' || stop.kind === 'video') && <StaleLine text={stale} className="shrink-0 border-b border-border px-5 py-2" />}
        <StageBody key={stop.id} stop={stop} walkthrough={walkthrough} />
        <div className="flex min-h-11 shrink-0 items-center gap-2 border-t border-border py-1 pr-2 pl-5">
          <p className="m-0 min-w-0 flex-1 text-sm text-text-secondary">{stop.title}</p>
          <span className="shrink-0 text-xs text-text-tertiary tabular-nums">
            {at + 1} of {stops.length}
          </span>
          <IconButton label="Previous" size={control} disabled={at === 0} icon={<IconChevronRight className="rotate-180" />} onClick={() => step(-1)} />
          <IconButton label="Next" size={control} disabled={at === stops.length - 1} icon={<IconChevronRight />} onClick={() => step(1)} />
        </div>
      </section>
      <aside aria-label="In this package" className="flex min-w-0 shrink-0 flex-col gap-4 p-3 md:w-[340px] md:overflow-auto">
        <Summary pack={pack} />
        <Words pack={pack} />
        <DecidedWithoutYou pack={pack} />
        {loose.length > 0 && (
          <div className="flex min-w-0 flex-col gap-0.5">
            {loose.map((s) => (
              <StopRow key={s.id} stop={s} poster={poster} active={s.id === stop.id} onPick={() => setId(s.id)} />
            ))}
          </div>
        )}
        {pack.groups.map((group) => (
          <div key={group.id} className="flex min-w-0 flex-col gap-0.5">
            {group.file ? (
              <div className="flex min-w-0 items-start gap-2 px-1.5 pb-1">
                <ScenarioWords group={group} size="sm" />
                <DriveThis name={group.name} onDrive={() => onDrive?.(group.file!)} />
              </div>
            ) : (
              group.name && <h3 className="m-0 px-1.5 pb-1 text-xs font-medium text-text-tertiary">{group.name}</h3>
            )}
            {stops
              .filter((s) => s.group === group.id)
              .map((s) => (
                <StopRow key={s.id} stop={s} poster={poster} active={s.id === stop.id} onPick={() => setId(s.id)} />
              ))}
          </div>
        ))}
        <Account pack={pack} />
      </aside>
    </div>
  )
}

/**
 * A review package opened: the full window, so it works from any chat and on a
 * phone. `walkthrough` is what plays when the walkthrough is in front.
 */
export function ReviewPackagePage({
  pack,
  walkthrough,
  onClose,
  onDrive,
}: {
  pack: ReviewPackage
  walkthrough?: ReactNode
  onClose: () => void
  onDrive?: (file: string) => void
}) {
  // On a phone the window is the whole screen (Dialog's `full`), and its buttons a thumb's size.
  const phone = useIsPhone()
  return (
    <Dialog open onClose={onClose} labelledBy="package-title" size="full" className="flex h-[88dvh] flex-col overflow-hidden">
      <div className="flex h-(--topbar-h) shrink-0 items-center gap-2 border-b border-border pr-2 pl-5">
        <IconEye size={16} className="shrink-0 text-accent" />
        <h2 id="package-title" className="m-0 min-w-0 flex-1 truncate text-sm font-medium text-text">
          {pack.passKind === 'verification' ? 'Verification package' : <Term id="review-package">Review package</Term>}
        </h2>
        <IconButton label="Close" size={phone ? 'touch' : 'sm'} icon={<IconX />} onClick={onClose} />
      </div>
      <PackageBody pack={pack} walkthrough={walkthrough} onDrive={onDrive} />
    </Dialog>
  )
}
