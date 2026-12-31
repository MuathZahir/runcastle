import type { ThreadEntry } from './thread'

/**
 * An epic's lifecycle rules (close-and-delete-epics), IO-free so the server and
 * the web read one answer: which epics are open for new work, and why one
 * cannot be closed or deleted right now.
 */

/**
 * Whether a chat is an open epic, a home new work may go to: a project chat,
 * not the project's orchestrator, not hidden (a routed New chat), not completed (`closedAt`), not archived, and either named (by its
 * orchestrator or the human) or holding a feature cut from it. The server's
 * accepted homes (`openEpics`) and the web's picker both read this.
 */
export function epicIsOpen(
  chat: Pick<ThreadEntry, 'id' | 'role' | 'hidden' | 'closedAt' | 'epicNamed' | 'humanNamed'> & Pick<Partial<ThreadEntry>, 'archivedAt' | 'orchestrator'>,
  features: readonly { chatId?: string | null }[],
): boolean {
  if (chat.role !== 'project' || chat.orchestrator || chat.hidden || chat.closedAt !== undefined || chat.archivedAt !== undefined) return false
  return !!chat.epicNamed || !!chat.humanNamed || features.some((f) => f.chatId === chat.id)
}

/**
 * Why the epic cannot be closed or deleted now (decision 7), or null when it
 * can: one of its own features in progress (`features` are the epic's), else
 * its own agent working. An epic that only waits on the human can be closed.
 */
export function epicBlockedReason({
  working,
  features,
}: {
  working: boolean
  features: readonly { status: string }[]
}): string | null {
  const active = features.filter((f) => f.status === 'active').length
  if (active > 0) return `${active} ${active === 1 ? 'feature' : 'features'} still in progress`
  if (working) return 'Working — wait for it or stop it'
  return null
}
