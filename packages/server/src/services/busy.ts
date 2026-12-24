import type { Busy } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { getSessionRow } from '../launcher/sessions'
import { emit, emitForSession } from './events'

/**
 * What a merge, an archive or an epic's close is doing right now, per feature
 * or epic (merge-answers-right-away decisions 1-3, 6, 7). The click answers
 * once the merge has landed; what is left (cleanup) runs after, here.
 *
 * In memory on purpose (decision 2): a server restart loses the work along
 * with the note, and the boot and hourly sweeps collect whatever was left.
 * Every change emits `busy.changed`, so an open page hears it over the stream
 * and a reloaded one reads it off the feature's full read or the thread list.
 */

/** A feature's id, or an epic's thread id. */
export type Owner = { featureId: string } | { threadId: string }

const notes = new Map<string, Busy>()
const cleanups = new Map<string, Promise<void>>()

const BUSY_WORDS: Record<Busy['kind'], string> = { merging: 'merging', cleaning: 'cleaning up', opening: 'opening a pull request', starting: 'starting' }

const keyOf = (o: Owner): string => ('featureId' in o ? `f:${o.featureId}` : `t:${o.threadId}`)

/** What runs for this feature or epic now, or null. */
export function busyOf(o: Owner): Busy | null {
  return notes.get(keyOf(o)) ?? null
}

/** Set (or, with null, clear) the note, and say so on the owner's timeline. */
export function setBusy(ctx: AppCtx, o: Owner, busy: Busy | null): void {
  const key = keyOf(o)
  const was = notes.get(key) ?? null
  if (busy) notes.set(key, busy)
  else notes.delete(key)
  if (was?.kind === busy?.kind && was?.step === busy?.step) return
  const e = {
    type: 'busy.changed',
    message: busy ? `${BUSY_WORDS[busy.kind]}: ${busy.step}` : 'done',
    data: { busy },
  }
  try {
    if ('featureId' in o) emit(ctx, o.featureId, e)
    else {
      const row = getSessionRow(ctx, o.threadId)
      if (row) emitForSession(ctx, row, e)
    }
  } catch (err) {
    // The note is the truth; a lost signal only delays the page by one poll.
    console.error(`busy ${key}: emit`, err)
  }
}

/**
 * Run `work` while the note says `merging` at `step`; clears the note when it
 * ends either way, unless the work handed over to a cleanup.
 */
export async function whileMerging<T>(ctx: AppCtx, o: Owner, step: string, work: (step: (s: string) => void) => Promise<T>): Promise<T> {
  setBusy(ctx, o, { kind: 'merging', step })
  try {
    return await work((s) => setBusy(ctx, o, { kind: 'merging', step: s }))
  } finally {
    if (notes.get(keyOf(o))?.kind === 'merging') setBusy(ctx, o, null)
  }
}

/**
 * Run `work` while the note says a pull request is `opening` at `step`; the
 * note is cleared when it ends either way.
 */
export async function whileOpening<T>(ctx: AppCtx, o: Owner, step: string, work: (step: (s: string) => void) => Promise<T>): Promise<T> {
  setBusy(ctx, o, { kind: 'opening', step })
  try {
    return await work((s) => setBusy(ctx, o, { kind: 'opening', step: s }))
  } finally {
    if (notes.get(keyOf(o))?.kind === 'opening') setBusy(ctx, o, null)
  }
}

/** One cleanup step: a label for the note, and the work. A step that throws is reported and the next one runs. */
export interface CleanupStep {
  step: string
  run: () => Promise<unknown> | void
}

/**
 * Run the steps after the click has been answered, one after another in the
 * given order, with the note at `cleaning`. Never throws: a failed step is an
 * event on the owner's timeline (decision 4), and the next step still runs.
 * Returns the promise so tests (and {@link cleanupDone}) can wait on it.
 */
export function cleanUpInBackground(ctx: AppCtx, o: Owner, steps: CleanupStep[]): Promise<void> {
  const key = keyOf(o)
  // At once, so a merge handing over never shows a gap between "merging" and "cleaning".
  if (steps[0]) setBusy(ctx, o, { kind: 'cleaning', step: steps[0].step })
  const before = cleanups.get(key) ?? Promise.resolve()
  const run = before.then(async () => {
    for (const s of steps) {
      setBusy(ctx, o, { kind: 'cleaning', step: s.step })
      try {
        await s.run()
      } catch (err) {
        report(ctx, o, s.step, err)
      }
    }
    setBusy(ctx, o, null)
  })
  const tracked = run.finally(() => {
    if (cleanups.get(key) === tracked) cleanups.delete(key)
  })
  cleanups.set(key, tracked)
  return tracked
}

/** Resolves once any cleanup for this feature or epic has finished: a launch waits on it before it re-makes a folder. */
export function cleanupDone(o: Owner): Promise<void> {
  return cleanups.get(keyOf(o)) ?? Promise.resolve()
}

function report(ctx: AppCtx, o: Owner, step: string, err: unknown): void {
  const e = {
    type: 'cleanup.failed',
    message: `${step} failed after the merge: ${err instanceof Error ? err.message : String(err)}`,
    data: { step },
  }
  try {
    if ('featureId' in o) emit(ctx, o.featureId, e)
    else {
      const row = getSessionRow(ctx, o.threadId)
      if (row) emitForSession(ctx, row, e)
    }
  } catch {
    console.error(`cleanup ${keyOf(o)}: ${e.message}`)
  }
}

/** Tests only: forget every note and cleanup. */
export function resetBusyForTests(): void {
  notes.clear()
  cleanups.clear()
}

/** Tests: resolves once every cleanup running now (and any it chains) has finished. */
export async function allCleanupsDone(): Promise<void> {
  while (cleanups.size > 0) await Promise.all([...cleanups.values()])
}
