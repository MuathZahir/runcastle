import { useEffect, useState, type RefObject } from 'react'
import { trpc } from '../trpc'

/**
 * Tell the server the human has this chat on screen
 * (dots-go-when-you-ve-seen-them decisions 5, 6), so what it waits on them for
 * stops dotting its feature, epic, project and the tab title. On screen means
 * the chat's column is laid out in a tab the human is looking at: a column
 * kept mounted behind the drive, or in a background tab, sees nothing.
 *
 * It tells again whenever `moment` changes while on screen, so a wait that
 * arrives in the chat already open (its turn ending, a question box or
 * routing card docking) is seen at once, and whenever a new need begins on it,
 * so one runcastle raises on an idle chat (the quiet alert, a failed wake) is
 * seen too.
 */
export function useMarkSeen(threadId: string | null | undefined, root: RefObject<HTMLElement | null>, moment: string): void {
  const { mutate } = trpc.thread.seen.useMutation()
  const laidOut = useLaidOut(root)
  const pageShown = usePageShown()
  const since = trpc.thread.need.useQuery({ threadId: threadId ?? '' }, { enabled: !!threadId }).data?.since
  useEffect(() => {
    if (threadId && laidOut && pageShown) mutate({ threadId })
  }, [threadId, laidOut, pageShown, moment, since, mutate])
}

/** Whether the element is laid out in the viewport; true where the browser cannot say. */
function useLaidOut(root: RefObject<HTMLElement | null>): boolean {
  const [laidOut, setLaidOut] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = root.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1]
      if (last) setLaidOut(last.isIntersecting)
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [root])
  return laidOut
}

/** Whether the browser tab is the one in front. */
function usePageShown(): boolean {
  const [shown, setShown] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible')
  useEffect(() => {
    const update = () => setShown(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return shown
}
