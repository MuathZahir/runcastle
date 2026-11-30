import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { parseDesignFrameSignal } from '@runcastle/core'
import { IconButton, StatusLabel, cx } from '../../ui'
import { IconExternalLink, IconRefresh, IconSelectArea } from '../../icons'
import { useToast } from '../../lib/toast'
import {
  cropRect,
  isCapturable,
  selectionRect,
  tabCaptureSupported,
  type Rect,
} from '../../lib/capture'
import { frameSize, readPreviewWidth, writePreviewWidth, type PreviewWidth } from '../../lib/preview-width'
import { WidthMenu } from './WidthMenu'
import { useKeptFrame, type FrameKeep } from '../../lib/kept-frame'

/**
 * The app itself, in the drive's window, with the video's annotate-and-attach
 * loop pointed at it (decisions 7b, 17, 39).
 *
 * The dev server is a plain cross-origin iframe — no proxy — because the capture
 * reads *composited pixels*, which makes it agnostic to what the dev server is
 * (Vite, HMR sockets, absolute URLs: all irrelevant). What reads them is tab
 * self-capture: one native "share this tab" prompt per drive session, then every
 * drag-select crops the current stream frame and hands the PNG to `onCapture`:
 * the note box on a drive, the chat's composer on the design view.
 *
 * Chromium-only, and that is designed for rather than worked around: elsewhere —
 * and when an app refuses to embed at all — the panel is `Open app ↗` beside the
 * paste-a-screenshot floor (decision 7a), under this same chrome.
 */

/** How long an iframe gets to load before the panel offers the way out. */
const EMBED_TIMEOUT_MS = 6000

/** The compositor's settle when a browser cannot say which frame is fresh. */
const FRAME_SETTLE_MS = 120

/**
 * The next frame the capture stream actually decodes.
 *
 * `requestVideoFrameCallback` answers this exactly and is available on every
 * browser this path runs in; the timeout is the spike's measured settle, kept as
 * the fallback so a missing API costs a slower capture rather than a marquee
 * baked into the shot.
 */
function nextStreamFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    if (typeof video.requestVideoFrameCallback === 'function') {
      video.requestVideoFrameCallback(() => resolve())
      return
    }
    setTimeout(resolve, FRAME_SETTLE_MS)
  })
}

/**
 * Where the panel's own frame is while its page loads (the-design-tab-shows-it-is-loading
 * decision 1): when it began, whether the page is loading again after it had
 * loaded (a reload after a change), and how many of its files the page says
 * have arrived (`null` before it says).
 */
export interface FrameWait {
  since: number
  reloading: boolean
  files: number | null
}

/** The words that differ between a drive and the design view. */
const CAPTURE_COPY = {
  note: {
    frameTitle: 'the app on this branch',
    open: 'Open app',
    cannotCapture: 'This browser can’t capture its own tab — paste a screenshot into a note instead',
    cannotEmbed: 'Can’t embed? Open the app and paste a screenshot into a note.',
  },
  chat: {
    frameTitle: 'the design preview',
    open: 'Open in a new tab',
    cannotCapture: 'This browser can’t capture its own tab — tell the chat instead',
    cannotEmbed: 'Can’t embed? Open it in a new tab.',
  },
} as const

/**
 * The screen width the frame lays out at, and the pane it is scaled into
 * (design-mode ticket 19). The human's pick is remembered per browser; a width
 * the agent asked for wins for as long as it asks, and is not remembered.
 */
/** A frame address's origin, resolved against this page; null for one that does not parse. */
function originOf(url: string): string | null {
  try {
    return new URL(url, window.location.href).origin
  } catch {
    return null
  }
}

function useFrameWidth(asked: number | undefined, stageRef: RefObject<HTMLDivElement | null>) {
  const [chosen, setChosen] = useState<PreviewWidth>(() => asked ?? readPreviewWidth())
  useEffect(() => {
    if (asked !== undefined) setChosen(asked)
  }, [asked])
  const pick = (width: PreviewWidth): void => {
    setChosen(width)
    writePreviewWidth(width)
  }

  const [pane, setPane] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const stage = stageRef.current
    if (!stage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setPane({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stageRef])

  return { chosen, pick, size: frameSize(chosen, pane) }
}

export function DrivePanel({
  url,
  /** An agent is holding this drive — the human watches (decision 20): the label to show, or true for the review's. */
  agentDriving = false,
  frameKey = '',
  leading,
  toolbar,
  trailing,
  strip,
  cover,
  footer,
  width,
  onCapture,
  copy = 'note',
  frameRef,
  keep,
  reload,
  openLabel,
  loading,
}: {
  url: string
  agentDriving?: boolean | string
  /**
   * Remounts the frame when it changes — a scenario's landing id, so landing on
   * the same entry URL twice still reloads the app (drive-scenarios decision 7).
   */
  frameKey?: string
  /** Controls first in the toolbar (the design view's Back). */
  leading?: ReactNode
  /** What the page is on, at the toolbar's left after `leading` (the scenario control, App | API). */
  toolbar?: ReactNode
  /** Controls after the page tools, at the toolbar's far right (the design server's menu). */
  trailing?: ReactNode
  /** Under the toolbar, above the page: a scenario's progress or failure, a hint (decision 4). */
  strip?: ReactNode
  /** Shown in the page's place, the page kept mounted under it and its tools put away (the API view). */
  cover?: ReactNode
  /** Under the page, inside the window: the drive's status line and its output. */
  footer?: ReactNode
  /** The screen width the agent asked to show (`show_panel`'s `width`), over the remembered one. */
  width?: number
  /** Where a selected area goes. Without it there is no Select area. */
  onCapture?: (png: Blob) => void
  /** Which words the frame says things in. */
  copy?: keyof typeof CAPTURE_COPY
  /** Given the page's frame, for a caller that listens to it (the design view's reports). */
  frameRef?: RefObject<HTMLIFrameElement | null>
  /**
   * The project drive this frame belongs to: the app keeps running, parked,
   * while the human is elsewhere, and comes back as they left it
   * (the-drive-keeps-your-place decision 1). Without it the frame dies with the panel.
   */
  keep?: FrameKeep
  /** Reload's place taken by another action: a scenario's Restart scenario (decision 4). */
  reload?: { label: string; onReload: () => void; busy?: boolean }
  /** The new-tab button's words, over the copy's (decision 5). */
  openLabel?: string
  /**
   * Shown over the panel's own frame until its page has loaded, in the page's
   * place (the design view's waiting look); it carries its own way out, so the
   * "Can't embed?" note stays away. A drive's kept frame never shows it.
   */
  loading?: (wait: FrameWait) => ReactNode
}) {
  const toast = useToast()
  const words = CAPTURE_COPY[copy]

  const panelRef = useRef<HTMLDivElement>(null)
  const frame = useFrameWidth(width, panelRef)
  // The capture stream, kept for the whole drive session: the prompt is the one
  // cost of reading cross-origin pixels, and paying it per capture would make
  // annotating the live app worse than annotating the video.
  const tapRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  // A browser that cannot read its own tab has nothing to offer.
  const [canCapture] = useState(
    () => !!onCapture && tabCaptureSupported(typeof navigator === 'undefined' ? undefined : navigator),
  )
  const [arming, setArming] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [marquee, setMarquee] = useState<Rect | null>(null)
  const anchor = useRef<{ x: number; y: number } | null>(null)
  // A drive's frame lives in the kept-frame store and is lent the stage. A
  // frame reloads by replacement: `location.reload()` across origins throws,
  // and re-setting `src` on a navigated frame pushes history entries.
  const look = {
    title: words.frameTitle,
    sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups',
    className: frame.chosen === 'fit' ? 'min-h-0 flex-1 border-0' : 'absolute top-0 origin-top-left border-0',
    style:
      frame.chosen === 'fit'
        ? undefined
        : {
            left: frame.size.left,
            width: frame.size.width,
            height: frame.size.height,
            transform: `scale(${frame.size.scale})`,
          },
  }
  const kept = useKeptFrame({
    slotRef: panelRef,
    keep,
    url,
    frameKey,
    frameRef,
    look,
  })
  // Without `keep` (the design view) the panel renders its own frame, which
  // reloads by remount.
  const [generation, setGeneration] = useState(0)
  const [ownLoaded, setOwnLoaded] = useState(false)
  const [ownStartedAt, setOwnStartedAt] = useState(() => Date.now())
  const [reloading, setReloading] = useState(false)
  const [files, setFiles] = useState<number | null>(null)
  useEffect(() => {
    setOwnLoaded(false)
    setOwnStartedAt(Date.now())
    setReloading(false)
    setFiles(null)
  }, [url, frameKey, generation])
  // The page itself says when it starts to go and how far it has loaded, through
  // the pass-through's frame script: from across origins nothing else shows a
  // reload until the next page's `load`. Only this frame's own window is heard.
  // A page's `leaving`, sent as it unloads, reaches here after its window has
  // gone, so the browser hands it over with no source: that one is heard by the
  // frame's origin instead.
  const ownFrameRef = useRef<HTMLIFrameElement | null>(null)
  const ownOrigin = useRef<string | null>(null)
  ownOrigin.current = originOf(url)
  useEffect(() => {
    if (keep) return
    const onMessage = (event: MessageEvent) => {
      const own = ownFrameRef.current?.contentWindow
      if (!own) return
      const signal = parseDesignFrameSignal(event.data)
      if (!signal) return
      const fromOwn =
        event.source === own ||
        (signal.phase === 'leaving' && event.source === null && event.origin === ownOrigin.current)
      if (!fromOwn) return
      if (signal.phase === 'leaving') {
        setOwnLoaded(false)
        setOwnStartedAt(Date.now())
        setReloading(true)
        setFiles(null)
      } else if (signal.files !== undefined) {
        setFiles(signal.files)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [keep])
  const setFrame = (node: HTMLIFrameElement | null): void => {
    ownFrameRef.current = node
    if (frameRef) (frameRef as { current: HTMLIFrameElement | null }).current = node
  }
  const loaded = keep ? kept.loaded : ownLoaded
  const startedAt = keep ? kept.startedAt : ownStartedAt
  const reloadFrame = keep ? kept.reload : () => setGeneration((g) => g + 1)
  const [slowSince, setSlowSince] = useState<number | null>(null)
  const slow = !loaded && slowSince === startedAt

  // An app sending `X-Frame-Options`/`frame-ancestors: deny` fails to embed with
  // nothing observable from here — no error event, no reachable document. A
  // frame that has not loaded by now gets the fallback said out loud; the
  // `Open app ↗` beside it was always there. Counted from when the page began
  // loading, so a frame kept from before is judged by its own clock.
  useEffect(() => {
    if (loaded || !startedAt) return
    const timer = setTimeout(() => setSlowSince(startedAt), Math.max(0, startedAt + EMBED_TIMEOUT_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [loaded, startedAt])

  // The stream outlives every capture and dies with the panel — a drive that
  // ended still sharing the tab is a browser indicator over nothing.
  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    },
    [],
  )

  /** Attach the stream if this is the session's first capture, then arm the drag. */
  const armSelection = async (): Promise<void> => {
    if (!streamRef.current) {
      setArming(true)
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          // `preferCurrentTab` makes the picker one click AND guarantees the
          // captured surface is this viewport, which is what makes the
          // selection → stream-pixel mapping exact rather than approximate.
          video: { displaySurface: 'browser' },
          audio: false,
          preferCurrentTab: true,
          selfBrowserSurface: 'include',
          // The last two are Chromium options the DOM typings do not carry;
          // {@link tabCaptureSupported} is what keeps them from reaching a
          // browser that would ignore them.
        } as DisplayMediaStreamOptions)
        streamRef.current = stream
        // Chrome's own "stop sharing" ends the track without telling this
        // component, and a dead stream draws a frozen frame. Dropping the
        // reference makes the next Select area ask again, which is the honest
        // behaviour — one prompt per SESSION, not one per capture.
        stream.getVideoTracks().forEach((track) => {
          track.addEventListener('ended', () => {
            if (streamRef.current === stream) streamRef.current = null
          })
        })
        const tap = tapRef.current
        if (tap) {
          tap.srcObject = stream
          await tap.play()
        }
      } catch (e) {
        toast.push(
          e instanceof Error && e.name === 'NotAllowedError'
            ? 'tab sharing was declined — nothing to capture from'
            : `tab capture failed: ${e instanceof Error ? e.message : String(e)}`,
        )
        return
      } finally {
        setArming(false)
      }
    }
    setSelecting(true)
  }

  const grab = async (selection: Rect): Promise<void> => {
    const panel = panelRef.current
    const tap = tapRef.current
    if (!panel || !tap) return
    // Two frames with the marquee and the dim already gone, so the selection
    // chrome never bakes into the shot the human is selecting — then the first
    // stream frame decoded after that paint, which is the frame that actually
    // shows the app without the overlay on it.
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    await nextStreamFrame(tap)

    if (!tap.videoWidth) {
      toast.push('the tab is no longer being shared — click Select area again')
      streamRef.current = null
      return
    }
    const box = panel.getBoundingClientRect()
    const crop = cropRect(selection, box, tap.videoWidth, window.innerWidth)
    const canvas = document.createElement('canvas')
    canvas.width = crop.width
    canvas.height = crop.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(tap, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!png) {
      toast.push('the selected region could not be turned into a picture')
      return
    }
    onCapture?.(png)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    const box = panelRef.current?.getBoundingClientRect()
    if (!box) return
    anchor.current = { x: e.clientX - box.left, y: e.clientY - box.top }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const box = panelRef.current?.getBoundingClientRect()
    if (!anchor.current || !box) return
    setMarquee(selectionRect(anchor.current, { x: e.clientX - box.left, y: e.clientY - box.top }))
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const box = panelRef.current?.getBoundingClientRect()
    const from = anchor.current
    anchor.current = null
    if (!from || !box) return
    const selection = selectionRect(from, { x: e.clientX - box.left, y: e.clientY - box.top })
    setSelecting(false)
    setMarquee(null)
    if (isCapturable(selection)) void grab(selection)
  }

  const notice = 'min-w-0 truncate px-1.5 text-xs text-text-tertiary'

  return (
    // The drive's window (test-drive-looks-the-part decisions 2, 12): flush with
    // what surrounds it, the head above the page at the full height left, and
    // whatever the caller puts above the page (`strip`) and under it (`footer`).
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Every control in one bar above the page, covering none of it
          (design-mode decision 12's one-row rule): what the page is on the
          left, the tools that act on it on the right. The bar never wraps; the
          left side's words give way first (decision 10). */}
      <div
        role="toolbar"
        aria-label="Page controls"
        className="flex h-(--topbar-h) shrink-0 items-center gap-1 border-b border-border px-2"
      >
        {leading}
        {toolbar && <div className="flex min-w-0 shrink items-center gap-1">{toolbar}</div>}
        {agentDriving && (
          <span className="min-w-0 truncate px-1.5">
            <StatusLabel tone="live">{typeof agentDriving === 'string' ? agentDriving : 'Review agent driving'}</StatusLabel>
          </span>
        )}
        {!cover && onCapture && !canCapture && <span className={notice}>{words.cannotCapture}</span>}
        {!cover && !loaded && slow && !(loading && !keep) && <span className={notice}>{words.cannotEmbed}</span>}
        <span className="flex-1" />
        {!cover && (
          <div className="flex shrink-0 items-center gap-0.5">
            {canCapture ? (
              <IconButton
                label={arming ? 'Sharing…' : selecting ? 'Drag a region' : 'Select area'}
                icon={<IconSelectArea />}
                active={selecting}
                disabled={arming}
                tooltipSide="bottom"
                onClick={() => void armSelection()}
              />
            ) : null}
            <IconButton
              label={reload?.label ?? 'Reload'}
              icon={<IconRefresh />}
              tooltipSide="bottom"
              disabled={reload?.busy}
              onClick={reload ? reload.onReload : reloadFrame}
            />
            <WidthMenu width={frame.chosen} scale={frame.size.scale} onPick={frame.pick} />
            <IconButton label={openLabel ?? words.open} href={url} target="_blank" icon={<IconExternalLink />} tooltipSide="bottom" />
          </div>
        )}
        {trailing}
      </div>
      {strip}
      {cover}
      {/* The stage: the frame and every layer over it. The selection is
          measured against this box, so a crop is of the frame alone — and,
          since a crop reads on-screen pixels, of the frame as drawn, scaled. */}
      <div
        ref={panelRef}
        data-drive-frame=""
        className={cx('relative min-h-0 flex-1 flex-col overflow-hidden bg-fill', cover ? 'hidden' : 'flex')}
      >
        {/* At a screen width the page lays out at that width and is drawn
            shrunk to the pane, so it wraps as it would on that screen; at Fit
            it lays out at the pane's own width. */}
        {/* A drive's frame is the stage's first child, put there by the
            kept-frame store rather than rendered here: it outlives this panel
            while the drive runs. */}
        {!keep && (
          <iframe
            key={`${frameKey}:${generation}`}
            ref={setFrame}
            className={look.className}
            style={look.style}
            src={url}
            title={look.title}
            sandbox={look.sandbox}
            onLoad={() => setOwnLoaded(true)}
          />
        )}
        {!keep && !ownLoaded && loading && (
          <div className="absolute inset-0 z-5 flex bg-surface" data-frame-loading="">
            {loading({ since: ownStartedAt, reloading, files })}
          </div>
        )}

        {selecting && (
          <div
            className="absolute inset-0 z-10 cursor-crosshair touch-none bg-scrim/20 animate-fade-in"
            aria-label="drag over the part of the app that needs fixing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {marquee && (
              <div
                className="absolute rounded-sm border-2 border-accent bg-accent-subtle/40"
                style={{
                  left: marquee.x,
                  top: marquee.y,
                  width: marquee.width,
                  height: marquee.height,
                }}
              />
            )}
          </div>
        )}

        {/* The tab's own pixels, never shown: the panel reads frames off it. In
            the document rather than detached, because that is what the spike
            proved; absent entirely where there is nothing to capture from. */}
        {canCapture && <video ref={tapRef} muted playsInline className="hidden" />}
      </div>
      {footer}
    </div>
  )
}
