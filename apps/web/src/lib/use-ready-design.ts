import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { trpc } from '../trpc'
import type { DesignEntry } from './feature-ui/designs'
import { applyLook, canMoveFrames, type FrameLook } from './kept-frame'
import { holdReadyDesign, readyDesign, readyDesignKey, releaseReadyDesign, type ReadyDesign } from './ready-designs'

/** A page loaded ahead that a design view may show, and how it asks whether the page is still the design. */
export interface ReadyOffer {
  page: ReadyDesign
  stillFresh: () => Promise<boolean>
}

/**
 * How long the view waits on the freshness answer before it says it is loading.
 * Most answers take well under 100 ms; a busy machine can need several times
 * that, and words that flash up and go read worse than a short blank.
 */
export const QUIET_CHECK_MS = 1000

/** The page loaded ahead for this design, as the view opens; none when there is none this browser can move. */
export function useReadyOffer(featureId: string, design: DesignEntry | undefined): ReadyOffer | undefined {
  const utils = trpc.useUtils()
  const page = design && canMoveFrames() ? readyDesign(readyDesignKey(featureId, design)) : undefined
  if (!page) return undefined
  return {
    page,
    stillFresh: () =>
      utils.design.stamp
        .fetch({ featureId }, { staleTime: 0 })
        .then(({ stamp }) => stamp === page.stamp)
        .catch(() => false),
  }
}

/**
 * Shows the page loaded ahead in a design view's slot, in place of the view's
 * own frame, once the server says nothing changed since it was loaded
 * (designs-open-ready decision 4); a page that may be old is given up through
 * `onStale`, and the view loads its own.
 *
 * Only for the view's first page: any reload, "back to the agent's page" or
 * move to another design (`resetKey` or `url` changing) is the view's own frame
 * again. `wait` is the view's `useFrameWait`, which is given this frame.
 */
export function useReadyDesign({
  offer,
  url,
  resetKey,
  slotRef,
  mounted = true,
  look,
  wait,
  onStale,
}: {
  offer: ReadyOffer | undefined
  url: string
  resetKey: string
  slotRef: RefObject<HTMLElement | null>
  /** Whether the slot is on screen, for a view that puts it there later. */
  mounted?: boolean
  look: FrameLook
  wait: { ref: (node: HTMLIFrameElement | null) => void; onLoad: () => void }
  onStale: () => void
}): {
  /** The view shows a page loaded ahead: it renders no frame of its own. */
  taken: boolean
  /** Still asking whether the page is the design as it is now: keep it covered. */
  checking: boolean
  /** The answer is only just due: cover it without words. */
  quiet: boolean
} {
  const [first] = useState({ offer, resetKey })
  const [spent, setSpent] = useState(false)
  if (!spent && first.offer && (first.resetKey !== resetKey || first.offer.page.src !== url)) setSpent(true)
  const taking = spent ? undefined : first.offer
  const [checked, setChecked] = useState(false)
  const [quiet, setQuiet] = useState(true)
  const latest = useRef({ look, wait, onStale })
  latest.current = { look, wait, onStale }

  useLayoutEffect(() => {
    const slot = slotRef.current
    if (!taking || !mounted || !slot) return
    const { page } = taking
    applyLook(page.iframe, latest.current.look)
    holdReadyDesign(page, slot)
    latest.current.wait.ref(page.iframe)
    return () => {
      latest.current.wait.ref(null)
      releaseReadyDesign(page)
    }
  }, [taking, mounted, slotRef])

  // The look follows every render: the width picker and the pane's size.
  useLayoutEffect(() => {
    if (taking?.page.held) applyLook(taking.page.iframe, look)
  })

  useEffect(() => {
    if (!taking || !mounted) return
    const { iframe, loaded } = taking.page
    const onLoad = () => latest.current.wait.onLoad()
    if (loaded) onLoad()
    iframe.addEventListener('load', onLoad)
    return () => iframe.removeEventListener('load', onLoad)
  }, [taking, mounted])

  useEffect(() => {
    if (!taking || !mounted) return
    let live = true
    const timer = setTimeout(() => setQuiet(false), QUIET_CHECK_MS)
    void taking.stillFresh().then((fresh) => {
      if (!live) return
      if (fresh) setChecked(true)
      else latest.current.onStale()
    })
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [taking, mounted])

  const checking = !!taking && !checked
  return { taken: !!taking, checking, quiet: checking && quiet }
}
