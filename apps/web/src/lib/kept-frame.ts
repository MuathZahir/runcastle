import { useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react'

/**
 * The drive's app, kept alive while the drive runs (the-drive-keeps-your-place
 * decisions 1 and 6).
 *
 * A React `<iframe>` dies with the page that renders it, and the drive's app is
 * on another origin, so nothing can say where the human had got to. So the
 * frame is made here, outside React, one per project's drive: a panel lends it
 * a slot while it is on screen, and when the panel goes the frame moves to a
 * hidden parking spot at the end of the page, still running. Both moves use the
 * browser's state-keeping move (`moveBefore`, Chromium); a browser without it
 * moves it the plain way, which reloads the page, as before.
 *
 * A frame is replaced only when what it shows changes (its address, its key, the
 * drive's branch) or on Reload. A panel with no `keep` (the design view)
 * renders its own frame as before, and this hook does nothing for it.
 */

/** Which drive a kept frame belongs to: one per project's drive slot. */
export interface FrameKeep {
  projectId: string
  /** The drive's own address and branch: a parked frame of a drive that ended or moved is dropped. */
  devUrl: string
  branch?: string
}

interface Entry {
  iframe: HTMLIFrameElement
  /** What the frame shows: its address, its key and the drive's branch. */
  identity: string
  src: string
  loaded: boolean
  /** When the current page began loading, for the "can't embed" hint. */
  startedAt: number
  /** The panel showing it right now, if any. */
  holder: object | null
  keep: FrameKeep
}

const entries = new Map<string, Entry>()
const listeners = new Set<() => void>()

function changed(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Where a frame no panel shows waits, still running. */
function parking(): HTMLElement {
  let spot = document.querySelector<HTMLElement>('[data-kept-frames]')
  if (!spot) {
    spot = document.createElement('div')
    spot.hidden = true
    spot.setAttribute('data-kept-frames', '')
    document.body.appendChild(spot)
  }
  return spot
}

type Movable = Element & { moveBefore?: (node: Node, child: Node | null) => void }

/** Whether this browser can move a frame and keep its page running. */
export function canMoveFrames(): boolean {
  return typeof (document.body as Movable).moveBefore === 'function'
}

/**
 * Put `node` first in `parent`, keeping its page alive where the browser can.
 * First, so it sits under whatever the panel layers over it; React places its
 * own children by their fibers, never by the DOM, so a node it does not own
 * there is left alone.
 */
export function placeFrame(parent: Element, node: Element): void {
  if (node.parentNode === parent) return
  const target = parent as Movable
  if (typeof target.moveBefore === 'function' && node.isConnected && parent.isConnected) {
    try {
      target.moveBefore(node, parent.firstChild)
      return
    } catch {
      // A move the browser refuses falls back to the plain one, which reloads.
    }
  }
  parent.insertBefore(node, parent.firstChild)
}

function keyOf(projectId: string): string {
  return `drive:${projectId}`
}

function makeFrame(id: string, src: string): HTMLIFrameElement {
  const iframe = document.createElement('iframe')
  iframe.addEventListener('load', () => {
    const entry = entries.get(id)
    if (entry?.iframe === iframe && !entry.loaded) {
      entry.loaded = true
      changed()
    }
  })
  iframe.src = src
  return iframe
}

function drop(id: string): void {
  const entry = entries.get(id)
  if (!entry) return
  entries.delete(id)
  entry.iframe.remove()
  changed()
}

/** Every project with a kept frame, for the watcher that drops them. */
export function keptFrames(): { projectId: string; keep: FrameKeep; held: boolean }[] {
  return [...entries.values()].map((entry) => ({
    projectId: entry.keep.projectId,
    keep: entry.keep,
    held: entry.holder !== null,
  }))
}

/** Drop a project's parked frame: its drive ended or moved. A frame on screen stays. */
export function dropKeptFrame(projectId: string): void {
  const entry = entries.get(keyOf(projectId))
  if (entry && !entry.holder) drop(keyOf(projectId))
}

/** Forget every frame (tests). */
export function forgetKeptFrames(): void {
  for (const id of [...entries.keys()]) drop(id)
}

/** Re-renders on every change to the kept frames; the value is the list's shape. */
export function useKeptFrameList(): string {
  return useSyncExternalStore(
    subscribe,
    () =>
      keptFrames()
        .map((f) => `${f.projectId}\n${f.keep.devUrl}\n${f.keep.branch ?? ''}\n${f.held}`)
        .join('\n\n'),
    () => '',
  )
}

/** The attributes the panel sets on its frame. */
export interface FrameLook {
  title: string
  /** Left out, the frame is not sandboxed. */
  sandbox?: string
  className: string
  /** Inline sizes in pixels (a number) or as written (a string). */
  style?: Partial<Record<'left' | 'width' | 'height' | 'transform', number | string>>
}

/** What a frame of a drive or a design may do. */
export const FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups'

/** What a design's frame is, whichever view shows it or before any does. */
export const DESIGN_FRAME_LOOK = { title: 'the design preview', sandbox: FRAME_SANDBOX } as const

const STYLE_PROPS = ['left', 'width', 'height', 'transform'] as const

export function applyLook(iframe: HTMLIFrameElement, look: FrameLook): void {
  if (iframe.title !== look.title) iframe.title = look.title
  if (look.sandbox !== undefined && iframe.getAttribute('sandbox') !== look.sandbox) iframe.setAttribute('sandbox', look.sandbox)
  if (iframe.className !== look.className) iframe.className = look.className
  for (const prop of STYLE_PROPS) {
    const value = look.style?.[prop]
    if (value === undefined) iframe.style.removeProperty(prop)
    else iframe.style.setProperty(prop, typeof value === 'number' ? `${value}px` : value)
  }
}

/**
 * The project drive's one kept frame, shown first in `slotRef` while the
 * panel is mounted. Without `keep` it does nothing.
 */
export function useKeptFrame({
  slotRef,
  keep,
  url,
  frameKey,
  look,
  frameRef,
}: {
  slotRef: RefObject<HTMLElement | null>
  keep?: FrameKeep
  url: string
  frameKey: string
  look: FrameLook
  frameRef?: RefObject<HTMLIFrameElement | null>
}): { loaded: boolean; startedAt: number; reload: () => void } {
  const id = keep ? keyOf(keep.projectId) : null
  const identity = `${url}\n${frameKey}\n${keep?.branch ?? ''}`
  // Who this panel is, so a panel that left never parks a frame another now shows.
  const holder = useRef<object>({})
  const lookRef = useRef(look)
  lookRef.current = look
  // The kept identity's parts, read when the drive is checked.
  const keepDevUrl = keep?.devUrl
  const keepProject = keep?.projectId
  const keepBranch = keep?.branch

  useLayoutEffect(() => {
    const slot = slotRef.current
    if (!slot || id === null || keepProject === undefined || keepDevUrl === undefined) return
    const kept: FrameKeep = { projectId: keepProject, devUrl: keepDevUrl, ...(keepBranch !== undefined ? { branch: keepBranch } : {}) }
    let entry = entries.get(id)
    if (!entry || entry.identity !== identity) {
      if (entry) drop(id)
      entry = {
        iframe: makeFrame(id, url),
        identity,
        src: url,
        loaded: false,
        startedAt: Date.now(),
        holder: null,
        keep: kept,
      }
      entries.set(id, entry)
    }
    entry.keep = kept
    applyLook(entry.iframe, lookRef.current)
    placeFrame(slot, entry.iframe)
    entry.holder = holder.current
    if (frameRef) frameRef.current = entry.iframe
    changed()

    const held = entry
    return () => {
      if (held.holder !== holder.current) return
      held.holder = null
      if (frameRef && frameRef.current === held.iframe) frameRef.current = null
      if (entries.get(id) !== held) return
      // Parked, still running, until the panel comes back or the drive ends.
      placeFrame(parking(), held.iframe)
      changed()
    }
  }, [id, identity, url, slotRef, frameRef, keepProject, keepDevUrl, keepBranch])

  // The look follows every render: the width picker and the page's sizes.
  useLayoutEffect(() => {
    const entry = id === null ? undefined : entries.get(id)
    if (entry && entry.holder === holder.current) applyLook(entry.iframe, look)
  })

  const entryOf = () => (id === null ? undefined : entries.get(id))
  const loaded = useSyncExternalStore(subscribe, () => entryOf()?.loaded ?? false, () => false)
  const startedAt = useSyncExternalStore(subscribe, () => entryOf()?.startedAt ?? 0, () => 0)

  /** A fresh copy of the frame at its address, in its place. */
  const reload = (): void => {
    const entry = entryOf()
    if (!entry || id === null) return
    const old = entry.iframe
    const fresh = makeFrame(id, entry.src)
    applyLook(fresh, lookRef.current)
    entry.iframe = fresh
    entry.loaded = false
    entry.startedAt = Date.now()
    old.replaceWith(fresh)
    if (frameRef && frameRef.current === old) frameRef.current = fresh
    changed()
  }

  return { loaded, startedAt, reload }
}

/**
 * Whether a parked frame's drive is gone or moved: `drive` is the project's
 * `driveInfo` (`undefined` while it has not answered, `null` with no drive).
 */
export function shouldDropKept(
  keep: FrameKeep,
  drive: { devUrl?: string | null; branch?: string | null } | null | undefined,
): boolean {
  if (drive === undefined) return false
  if (drive === null || !drive.devUrl) return true
  return drive.devUrl !== keep.devUrl || (keep.branch !== undefined && drive.branch !== keep.branch)
}
