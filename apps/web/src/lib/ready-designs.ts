import { parseDesignFrameSignal, parseDesignReport, type DesignReport } from '@runcastle/core'
import { applyLook, canMoveFrames, placeFrame, type FrameLook } from './kept-frame'

/**
 * Design pages loaded out of sight, ready for the human to open
 * (designs-open-ready decision 3).
 *
 * Most of a design's first open is its dev server preparing the files the page
 * asks for, and only a browser knows which those are. So the page itself is
 * loaded, in a frame made here, outside React, and parked where it has its real
 * size but cannot be seen, clicked or focused. The design view then takes that
 * same frame (`use-ready-design.ts`), moved with the browser's state-keeping
 * move. A frame is taken once: the view that leaves it marks it used, and a
 * fresh one is loaded while the design still waits (decision 5).
 *
 * A browser that cannot move a frame without reloading it keeps none: loading
 * the page has still prepared the server.
 */
export interface ReadyDesign {
  /** The feature, the design and when it was shown: a design shown again is another page. */
  key: string
  featureId: string
  src: string
  /** What the page was made of when it began loading (`design.stamp`). */
  stamp: string
  iframe: HTMLIFrameElement
  loaded: boolean
  /** A design view shows it now. */
  held: boolean
  /** A design view showed it and left. */
  used: boolean
  /** The last state the page reported while out of sight, for the view that takes it. */
  report: DesignReport | null
}

const entries = new Map<string, ReadyDesign>()
const listeners = new Set<() => void>()
let version = 0

function changed(): void {
  version++
  listeners.forEach((listener) => listener())
}

export function subscribeReadyDesigns(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Goes up on every change to the ready pages: what a watcher re-renders on. */
export const readyDesignsVersion = (): number => version

export function readyDesignKey(featureId: string, design: { id: string; shownAt: number }): string {
  return `${featureId}\n${design.id}\n${design.shownAt}`
}

export const readyDesign = (key: string): ReadyDesign | undefined => entries.get(key)
export const readyDesigns = (): ReadyDesign[] => [...entries.values()]

/**
 * Where ready pages wait. Laid out over the window, so a page measures a real
 * screen; hidden and inert, so it is never seen, clicked, read out or given
 * the keyboard.
 */
function parking(): HTMLElement {
  let spot = document.querySelector<HTMLElement>('[data-ready-designs]')
  if (!spot) {
    spot = document.createElement('div')
    spot.setAttribute('data-ready-designs', '')
    spot.setAttribute('aria-hidden', 'true')
    spot.setAttribute('inert', '')
    spot.style.cssText = 'position:fixed;inset:0;overflow:hidden;visibility:hidden;pointer-events:none;z-index:-1'
    document.body.appendChild(spot)
  }
  return spot
}

/** What ready pages say about themselves: a reload under way, and the state the page shows. */
function onMessage(event: MessageEvent): void {
  if (!event.source) return
  const entry = readyDesigns().find((e) => e.iframe.contentWindow === event.source)
  if (!entry) return
  const signal = parseDesignFrameSignal(event.data)
  // The frame script's first word on a page is "0 files": the page is another
  // one than the frame loaded, on its way (a dev server reloading it).
  if (signal?.phase === 'loading' && !signal.files && entry.loaded) {
    entry.loaded = false
    entry.report = null
    changed()
  }
  const report = parseDesignReport(event.data)
  if (report) entry.report = report
}

/** Load a design's page out of sight. */
export function loadReadyDesign(
  page: Pick<ReadyDesign, 'key' | 'featureId' | 'src' | 'stamp'>,
  look: FrameLook,
): void {
  if (entries.has(page.key)) return
  if (entries.size === 0) window.addEventListener('message', onMessage)
  const iframe = document.createElement('iframe')
  const entry: ReadyDesign = { ...page, iframe, loaded: false, held: false, used: false, report: null }
  iframe.addEventListener('load', () => {
    if (entries.get(page.key) !== entry || entry.loaded) return
    entry.loaded = true
    if (!canMoveFrames()) iframe.remove()
    changed()
  })
  // Before its address: a frame's sandbox holds from the page it loads next.
  applyLook(iframe, look)
  iframe.src = page.src
  entries.set(page.key, entry)
  parking().appendChild(iframe)
  changed()
}

/** Show a ready page in a view's slot. */
export function holdReadyDesign(entry: ReadyDesign, slot: Element): void {
  entry.held = true
  entry.used = false
  placeFrame(slot, entry.iframe)
  changed()
}

/** The view is done with it. Parked rather than removed: React may put the same view straight back. */
export function releaseReadyDesign(entry: ReadyDesign): void {
  entry.held = false
  entry.used = true
  if (entries.get(entry.key) === entry) placeFrame(parking(), entry.iframe)
  else entry.iframe.remove()
  changed()
}

/** Drop the pages `gone` picks. One a view shows stays until it is released. */
export function dropReadyDesigns(gone: (entry: ReadyDesign) => boolean): void {
  let dropped = false
  for (const entry of readyDesigns()) {
    if (entry.held || !gone(entry)) continue
    entries.delete(entry.key)
    entry.iframe.remove()
    dropped = true
  }
  if (!dropped) return
  if (entries.size === 0) window.removeEventListener('message', onMessage)
  changed()
}
