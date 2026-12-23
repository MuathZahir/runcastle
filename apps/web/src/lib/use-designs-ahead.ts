import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { preloadDesign } from '../components/lazy'
import { trpc } from '../trpc'
import { designAddress, usePassReachable } from './design-address'
import { oldestWaiting, orderDesigns, type DesignEntry } from './feature-ui/designs'
import { DESIGN_FRAME_LOOK, type FrameLook } from './kept-frame'
import { useLivePoll } from './live'
import { DEFAULT_PREVIEW_WIDTH } from './preview-width'
import {
  dropReadyDesigns,
  loadReadyDesign,
  readyDesign,
  readyDesignKey,
  readyDesigns,
  readyDesignsVersion,
  subscribeReadyDesigns,
} from './ready-designs'

/** How many waiting designs a computer loads ahead: each is a live page in the browser's memory. */
export const DESIGNS_AHEAD = 3

/** Whether the human can see this browser tab. */
function useTabVisible(): boolean {
  return useSyncExternalStore(
    (listener) => {
      document.addEventListener('visibilitychange', listener)
      return () => document.removeEventListener('visibilitychange', listener)
    },
    () => document.visibilityState === 'visible',
    () => true,
  )
}

/** The designs worth loading ahead: on a computer the list's first ones waiting, on a phone the one its Design button opens. */
export function designsToLoadAhead(designs: readonly DesignEntry[], phone: boolean): DesignEntry[] {
  if (phone) {
    const oldest = oldestWaiting(designs)
    return oldest ? [oldest] : []
  }
  return orderDesigns(designs)
    .filter((d) => d.state === 'waiting')
    .slice(0, DESIGNS_AHEAD)
}

/**
 * Gets a feature's waiting designs ready while the feature is open
 * (designs-open-ready): starts its design server, then loads the pages out of
 * sight, one after another. A feature with no design waiting starts nothing.
 *
 * It asks for the server once per opening, and again only for a design shown
 * since, so a server that stopped (idle, or on its own) stays stopped until the
 * human opens the feature or the design. It sends no heartbeat, and says
 * nothing when it fails: the Design tab tries again and shows why (decision 6).
 * While a design is open it loads nothing, leaving the connection to that one.
 */
export function useDesignsAhead({
  featureId,
  designs,
  active,
  phone,
  designOpen,
}: {
  featureId: string
  designs: readonly DesignEntry[] | undefined
  /** Started, and neither merged nor archived. */
  active: boolean
  phone: boolean
  /** A design is on screen. */
  designOpen: boolean
}): void {
  const targets = active && designs ? designsToLoadAhead(designs, phone) : []
  const wanted = targets.length > 0
  const visible = useTabVisible()
  const utils = trpc.useUtils()
  const status = trpc.design.status.useQuery({ featureId }, { enabled: wanted, refetchInterval: useLivePoll() })
  const { mutate: start } = trpc.design.start.useMutation({
    onError: () => undefined,
    onSettled: () => utils.design.status.invalidate({ featureId }),
  })
  const server = wanted ? status.data : undefined
  const running = server?.running === true
  const passPort = server?.passPort
  const { reach } = usePassReachable(running && visible ? passPort : undefined)

  useEffect(() => {
    if (wanted && visible) preloadDesign(phone)
  }, [wanted, visible, phone])

  // Asked even of a running server: one a headless run started is the human's
  // from here on, and outlives that run.
  const asked = useRef<{ featureId: string; shownAt: number } | null>(null)
  const newest = Math.max(0, ...targets.map((d) => d.shownAt))
  const startable = server?.hasRecordedCommand === true && server.lastError === undefined
  useEffect(() => {
    if (!wanted || !visible || !startable) return
    if (asked.current?.featureId === featureId && asked.current.shownAt >= newest) return
    asked.current = { featureId, shownAt: newest }
    start({ featureId })
  }, [wanted, visible, startable, featureId, newest, start])

  const version = useSyncExternalStore(subscribeReadyDesigns, readyDesignsVersion, readyDesignsVersion)
  const keys = targets.map((d) => readyDesignKey(featureId, d)).join('\0')
  const stopped = wanted && status.data !== undefined && !running
  useEffect(() => {
    const kept = new Set(stopped ? [] : keys.split('\0'))
    dropReadyDesigns((page) => page.used || !kept.has(page.key))
  }, [keys, stopped, version])
  useEffect(() => () => dropReadyDesigns(() => true), [])

  const targetsRef = useRef(targets)
  targetsRef.current = targets
  const [fetchStamp] = useState(() => (id: string) => utils.design.stamp.fetch({ featureId: id }, { staleTime: 0 }))
  const canLoad = running && visible && reach === 'reachable' && passPort !== undefined && !designOpen
  useEffect(() => {
    if (!canLoad || passPort === undefined) return
    if (readyDesigns().some((page) => !page.loaded)) return
    const next = targetsRef.current.find((d) => !readyDesign(readyDesignKey(featureId, d)))
    if (!next) return
    let live = true
    // Before the page: a file that changes while it loads makes it old.
    fetchStamp(featureId)
      .then(({ stamp }) => {
        if (!live || stamp === null) return
        loadReadyDesign(
          { key: readyDesignKey(featureId, next), featureId, src: designAddress(window.location, passPort, featureId, next.path), stamp },
          hiddenLook(next.width, phone),
        )
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [canLoad, passPort, featureId, keys, version, phone, fetchStamp])
}

/** The page at the size it will be shown at, sandboxed as the view that takes it sandboxes its own. */
function hiddenLook(width: number | undefined, phone: boolean): FrameLook {
  return {
    title: DESIGN_FRAME_LOOK.title,
    ...(phone ? {} : { sandbox: DESIGN_FRAME_LOOK.sandbox }),
    className: 'absolute top-0 left-0 border-0',
    style: { width: width ?? DEFAULT_PREVIEW_WIDTH, height: window.innerHeight },
  }
}
