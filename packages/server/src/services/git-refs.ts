import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

/**
 * Reading refs without a git process: cheap enough for reads that run on every
 * list (an epic's "not on main" counts, a pull request's unpushed commits).
 */

/** The repository's common git dir (the main checkout's `.git`, also for a linked worktree), or undefined. */
function commonGitDir(repoPath: string): string | undefined {
  const dotGit = join(repoPath, '.git')
  try {
    if (statSync(dotGit).isDirectory()) return dotGit
    const pointer = readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)$/m)?.[1]?.trim()
    if (!pointer) return undefined
    const gitdir = isAbsolute(pointer) ? pointer : resolve(repoPath, pointer)
    const common = existsSync(join(gitdir, 'commondir')) ? readFileSync(join(gitdir, 'commondir'), 'utf8').trim() : '.'
    return isAbsolute(common) ? common : resolve(gitdir, common)
  } catch {
    return undefined
  }
}

/** A ref's sha from its loose file or `packed-refs`; undefined when neither holds it. */
function readRef(gitDir: string, ref: string): string | undefined {
  try {
    const loose = readFileSync(join(gitDir, ...ref.split('/')), 'utf8').trim()
    if (/^[0-9a-f]{40}/.test(loose)) return loose.slice(0, 40)
  } catch {
    // not loose — try packed-refs
  }
  try {
    for (const l of readFileSync(join(gitDir, 'packed-refs'), 'utf8').split('\n')) {
      if (l.endsWith(` ${ref}`)) return l.slice(0, 40)
    }
  } catch {
    // no packed-refs
  }
  return undefined
}

/** The local branch's tip, read from the ref files. */
export function refSha(repoPath: string, branch: string): string | undefined {
  const dir = commonGitDir(repoPath)
  return dir ? readRef(dir, `refs/heads/${branch}`) : undefined
}

/** {@link git.detectMainBranch}'s answer, read from the ref files: origin's HEAD, else `main`, else `master`, else `main`. */
export function mainBranchSync(repoPath: string): string {
  const dir = commonGitDir(repoPath)
  if (!dir) return 'main'
  try {
    const head = readFileSync(join(dir, 'refs', 'remotes', 'origin', 'HEAD'), 'utf8').trim()
    const m = head.match(/^ref:\s*refs\/remotes\/origin\/(.+)$/)
    if (m?.[1]) return m[1]
  } catch {
    // no origin/HEAD
  }
  if (readRef(dir, 'refs/heads/main')) return 'main'
  if (readRef(dir, 'refs/heads/master')) return 'master'
  return 'main'
}
