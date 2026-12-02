import { useEffect, useState, type ReactNode } from 'react'
import { DimLine, LINK, Spinner } from '../../ui'
import type { FrameWait } from '../../lib/use-frame-wait'

/** How long the Design tab waits before it says a slow first open is normal and offers a new tab. */
export const DESIGN_SLOW_MS = 8000

/** Seconds since `since`, ticking once a second; null without a start. */
function useSecondsSince(since: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!since) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : null
}

/**
 * The Design tab's one waiting look (the-design-tab-shows-it-is-loading
 * decision 1): a spinner and what it is waiting for, a quieter line on how far
 * it has got, the seconds counted once there are a few, and after
 * {@link DESIGN_SLOW_MS} the `slow` words, so a wait is never a blank tab.
 */
export function DesignWaiting({
  title,
  detail,
  since,
  slow,
}: {
  title: string
  detail?: ReactNode
  /** When the wait began; counts the seconds and brings in `slow`. */
  since?: number
  /** Said once the wait has lasted {@link DESIGN_SLOW_MS}. */
  slow?: ReactNode
}) {
  const seconds = useSecondsSince(since)
  const shownSeconds = seconds !== null && seconds >= 3 ? seconds : null
  const isSlow = seconds !== null && seconds * 1000 >= DESIGN_SLOW_MS
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-1 px-6 py-12 text-center">
      <div className="flex items-center gap-2 text-sm text-text-secondary">
        <Spinner size="sm" />
        <span>{title}</span>
        {shownSeconds !== null && <span className="text-text-tertiary tabular-nums">{shownSeconds} s</span>}
      </div>
      {detail && <DimLine>{detail}</DimLine>}
      {isSlow && slow && <div className="mt-2 max-w-96 text-xs text-text-tertiary animate-fade-in">{slow}</div>}
    </div>
  )
}

/** "84 files so far", or what the tab waits on before the page has said anything. */
function framePhase(files: number | null): string {
  if (files === null || files === 0) return 'Waiting for the design server to send the page'
  return `${files} ${files === 1 ? 'file' : 'files'} so far`
}

/**
 * Over the Design tab's frame until its page has loaded: loading, or loading
 * again after the page reloaded itself, how many of its files have arrived,
 * and when it is slow, why, with the way to open it in a new tab.
 */
export function DesignFrameLoading({ wait, url }: { wait: FrameWait; url: string }) {
  return (
    <DesignWaiting
      title={wait.reloading ? 'Reloading the design…' : 'Loading the design…'}
      detail={framePhase(wait.files)}
      since={wait.since}
      slow={
        <>
          A design server that has just started builds the page the first time it opens, which can take a minute.{' '}
          <a className={LINK} href={url} target="_blank" rel="noreferrer">
            Open it in a new tab
          </a>
        </>
      }
    />
  )
}
