/**
 * The status's click (a-simpler-feature-top-bar decision 10): it lands on what
 * the status refers to in the chat in front, which glows a moment. "Needs you"
 * lands on the lead's newest message; "Ready to test" on the newest full
 * review package (an older copy shrinks to one line), or on the lead's newest
 * message when no review ran.
 */

export type JumpTo = 'message' | 'package'

/** One chat row as the jump reads it: its kind, and whether it is a shrunk older copy. */
export interface JumpRow {
  kind: string
  older: boolean
}

/** The index of the row a jump lands on, or -1 when the chat has none. */
export function jumpIndex(rows: readonly JumpRow[], to: JumpTo): number {
  const newest = (match: (r: JumpRow) => boolean) => rows.findLastIndex(match)
  const message = () => newest((r) => r.kind === 'agent')
  if (to === 'message') return message()
  const pack = newest((r) => r.kind === 'review_package' && !r.older)
  return pack >= 0 ? pack : message()
}

/** The chat rows shown in `root`: a hidden chat (the drive's, a hidden column) is not the one in front. */
function shownRows(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-thread-item]')].filter((el) => el.getClientRects().length > 0)
}

/**
 * Scroll the landing row's top to the top of its chat and let it glow, once
 * its rows are shown: right away, or once the chat a click brought forward
 * has drawn them (within `waitMs`). Returns a cancel for the wait.
 */
export function jumpInChat(root: ParentNode, to: JumpTo, { waitMs = 2000, skip }: { waitMs?: number; skip?: ReadonlySet<Element> } = {}): () => void {
  const until = performance.now() + waitMs
  let frame = 0
  const attempt = () => {
    const rows = shownRows(root)
    const fresh = rows.length > 0 && !(skip && rows.every((r) => skip.has(r)))
    if (!fresh) {
      if (performance.now() < until) frame = requestAnimationFrame(attempt)
      return
    }
    const at = jumpIndex(
      rows.map((el) => ({ kind: el.dataset.itemKind ?? '', older: el.hasAttribute('data-older') })),
      to,
    )
    const row = rows[at]
    if (row) land(row)
  }
  attempt()
  return () => cancelAnimationFrame(frame)
}

/** The rows shown now, so a jump that brings another chat forward waits for that chat's own. */
export function rowsShown(root: ParentNode): Set<Element> {
  return new Set(shownRows(root))
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Bring the row's top to the top of the chat (a centred card would sink behind the composer), then glow it. */
function land(row: HTMLElement) {
  const target = (row.firstElementChild as HTMLElement | null) ?? row
  target.style.scrollMarginTop = '24px'
  target.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' })
  // A card has its own corners; bare text gets a little air and a rounded ring.
  const card = row.dataset.itemKind === 'review_package'
  const ring: Keyframe = card ? { outlineOffset: '3px' } : { outlineOffset: '8px', borderRadius: '6px' }
  target.animate?.(
    [
      { outline: '2px solid var(--color-accent)', ...ring },
      { outline: '2px solid transparent', ...ring },
    ],
    { duration: 1600, easing: 'ease-in', delay: reduced() ? 0 : 300 },
  )
}
