import { useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { parseDesignFrameSignal } from '@runcastle/core'

/**
 * Where a design frame is while its page loads (the-design-tab-shows-it-is-loading
 * decision 1): when it began, whether the page is loading again after it had
 * loaded (a reload after a change), and how many of its files the page says
 * have arrived (`null` before it says).
 */
export interface FrameWait {
  since: number
  reloading: boolean
  files: number | null
}

/** A frame address's origin, resolved against this page; null for one that does not parse. */
function originOf(url: string): string | null {
  try {
    return new URL(url, window.location.href).origin
  } catch {
    return null
  }
}

/**
 * Whether a design frame's page has loaded, and while it has not, how far it
 * has got — shared by the desktop Design tab and the phone's Design screen, so
 * both cover the same waits the same way.
 *
 * A new `url` or `resetKey` (the frame remounted) starts the wait again. The
 * page itself says when it starts to go and how far it has loaded, through the
 * pass-through's frame script: from across origins nothing else shows a reload
 * until the next page's `load`. Only this frame's own window is heard. A page's
 * `leaving`, sent as it unloads, reaches here after its window has gone, so the
 * browser hands it over with no source: that one is heard by the frame's origin
 * instead.
 *
 * Give the frame `ref` and `onLoad`. Off (`enabled` false), nothing is heard.
 */
export function useFrameWait(
  url: string,
  resetKey: string,
  { enabled = true, frameRef }: { enabled?: boolean; frameRef?: Ref<HTMLIFrameElement> | undefined } = {},
) {
  const [loaded, setLoaded] = useState(false)
  const [since, setSince] = useState(() => Date.now())
  const [reloading, setReloading] = useState(false)
  const [files, setFiles] = useState<number | null>(null)
  // Before the browser paints, so the old page's "loaded" never uncovers the new frame.
  useLayoutEffect(() => {
    setLoaded(false)
    setSince(Date.now())
    setReloading(false)
    setFiles(null)
  }, [url, resetKey])

  const ownFrame = useRef<HTMLIFrameElement | null>(null)
  const ownOrigin = useRef<string | null>(null)
  ownOrigin.current = originOf(url)
  useEffect(() => {
    if (!enabled) return
    const onMessage = (event: MessageEvent) => {
      const own = ownFrame.current?.contentWindow
      if (!own) return
      const signal = parseDesignFrameSignal(event.data)
      if (!signal) return
      const fromOwn =
        event.source === own ||
        (signal.phase === 'leaving' && event.source === null && event.origin === ownOrigin.current)
      if (!fromOwn) return
      if (signal.phase === 'leaving') {
        setLoaded(false)
        setSince(Date.now())
        setReloading(true)
        setFiles(null)
      } else if (signal.files !== undefined) {
        setFiles(signal.files)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [enabled])

  const ref = (node: HTMLIFrameElement | null): void => {
    ownFrame.current = node
    if (typeof frameRef === 'function') frameRef(node)
    else if (frameRef) (frameRef as { current: HTMLIFrameElement | null }).current = node
  }

  const wait: FrameWait = { since, reloading, files }
  return { loaded, wait, ref, onLoad: () => setLoaded(true) }
}
