import { useCallback } from 'react'
import { trpc } from '../trpc'

/** How often typing tells the server again: enough to keep the agent's idle time counting from the last keys. */
export const READY_EVERY_MS = 15_000

/** When each chat's agent was last asked for, whichever box it was typed in. */
const asked = new Map<string, number>()

/**
 * Tell the server the human is typing to this chat, so its stopped agent is up
 * by the time they send (the-agent-is-ready-when-you-send). Call it with what
 * the box holds after each key: an emptied box asks for nothing, and a draft
 * coming back into the box is no key. It says nothing back, not even when it
 * fails: sending starts the agent anyway. It holds no state, so a key redraws
 * nothing for it.
 */
export function useReadyAgent(): (threadId: string | null | undefined, text: string) => void {
  const { client } = trpc.useUtils()
  return useCallback(
    (threadId, text) => {
      if (!threadId || !text.trim()) return
      const now = Date.now()
      if (now - (asked.get(threadId) ?? -Infinity) < READY_EVERY_MS) return
      asked.set(threadId, now)
      client.thread.ready.mutate({ threadId }).catch(() => undefined)
    },
    [client],
  )
}
