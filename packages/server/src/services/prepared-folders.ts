import * as git from './git'

/**
 * The folders of finished chats that were brought back because the human typed
 * there, before they sent anything (finished-chats-start-early-too decisions 1, 3).
 *
 * Such a folder stands on no branch, so the epic or feature stays as finished as
 * it was. A message's ordinary launch checks the branch out in it ({@link useFolder});
 * with no message it goes with the agent ({@link releaseFolder}). One that was
 * there already is never recorded here, so never removed.
 *
 * In memory: what a server that died leaves is the boot sweep's
 * ({@link removeLeftFolder}).
 */
interface Prepared {
  repoPath: string
  /** The chats whose early agents stand in it: a merged feature's lead and its workers share one. */
  holders: Set<string>
}

const prepared = new Map<string, Prepared>()
/** Which folder each chat's early agent stands in, brought back for it or not. */
const standsIn = new Map<string, string>()
/** The last work on each folder: preparing, using and removing one wait for each other. */
const queues = new Map<string, Promise<void>>()

function inTurn<T>(path: string, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(path) ?? Promise.resolve()).then(work)
  const settled = run.then(
    () => {},
    () => {},
  )
  queues.set(path, settled)
  void settled.then(() => {
    if (queues.get(path) === settled) queues.delete(path)
  })
  return run
}

/** Have a folder at `path` for the chat's early agent: as it stands, else made on no branch at the first of `refs` the repo has. */
export function prepareFolder(threadId: string, repoPath: string, path: string, refs: readonly string[]): Promise<void> {
  return inTurn(path, async () => {
    if (await git.addDetachedFolder(repoPath, path, refs)) prepared.set(path, { repoPath, holders: new Set() })
    prepared.get(path)?.holders.add(threadId)
    standsIn.set(threadId, path)
  })
}

/** The folder the chat's early agent was given, when its work was finished as the human typed. */
export function preparedFolderOf(threadId: string): string | undefined {
  return standsIn.get(threadId)
}

/** Run `ensure`, which puts the folder at `path` on its branch for a chat that works there: it is that chat's from then on. */
export function useFolder<T>(path: string, ensure: () => Promise<T>): Promise<T> {
  return inTurn(path, async () => {
    const got = await ensure()
    prepared.delete(path)
    return got
  })
}

/** The chat's early agent is over: its folder goes when it was brought back for it, no other chat stands in it and nothing would be lost. Never throws. */
export async function releaseFolder(threadId: string): Promise<void> {
  const path = standsIn.get(threadId)
  if (path === undefined) return
  standsIn.delete(threadId)
  await inTurn(path, async () => {
    const folder = prepared.get(path)
    if (!folder) return
    folder.holders.delete(threadId)
    if (folder.holders.size > 0) return
    prepared.delete(path)
    if (!(await git.holdsNothing(path))) return console.log(`kept ${path}: something was changed in it since it was brought back`)
    if (!(await git.discardWorktree(folder.repoPath, path))) console.error(`could not remove ${path}, brought back for a message that was never sent`)
  }).catch((err) => console.error(`removing ${path} failed`, err))
}

/** Remove a folder an earlier server prepared and never released, unless something would be lost: whether it went, or null when it stays. */
export function removeLeftFolder(repoPath: string, path: string): Promise<boolean | null> {
  return inTurn(path, async () => {
    if (prepared.has(path) || !(await git.holdsNothing(path))) return null
    return git.discardWorktree(repoPath, path, { attempts: 1 })
  })
}
