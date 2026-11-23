/**
 * The account hold on worker turns (burns-become-workers decision 21). When an
 * agent fails on an account-level error (a usage limit, a bad key), its
 * runtime is put on hold: no worker turn on it starts, so none starts only to
 * fail the same way, until the hold is lifted at the human's next message.
 * Turns on other runtimes go by meanwhile.
 *
 * This is all that is left of the machine's limit of agents working at once:
 * the count and its queue were removed (no-worker-limit-and-the-foot-shows-
 * everyone-working decision 1). A turn waits here only while its runtime is on
 * hold. Purely in memory: a restart ends every turn and lifts every hold.
 */

export interface AccountHolds {
  /**
   * Resolves once `runtime` is not on hold: at once when it is not. Aborting
   * `withdraw` while it waits resolves it at once too; the caller checks.
   */
  clear(runtime: string | undefined, withdraw?: AbortSignal): Promise<void>
  /** Start no turn on `runtime` until {@link lift}, saying `reason`; the first reason stands. */
  hold(runtime: string, reason: string): void
  /** Why `runtime` is on hold, or undefined when it is not. */
  holdOf(runtime: string | undefined): string | undefined
  /** Lift every hold, letting waiting turns go. True when there was one. */
  lift(): boolean
}

export function createAccountHolds(): AccountHolds {
  const holds = new Map<string, string>()
  const waiters = new Set<() => void>()

  return {
    clear(runtime, withdraw) {
      if (runtime === undefined || !holds.has(runtime) || withdraw?.aborted) return Promise.resolve()
      return new Promise((resolve) => {
        const done = (): void => {
          waiters.delete(done)
          withdraw?.removeEventListener('abort', done)
          resolve()
        }
        waiters.add(done)
        withdraw?.addEventListener('abort', done, { once: true })
      })
    },
    hold(runtime, reason) {
      if (!holds.has(runtime)) holds.set(runtime, reason)
    },
    holdOf: (runtime) => (runtime === undefined ? undefined : holds.get(runtime)),
    lift() {
      if (holds.size === 0) return false
      holds.clear()
      // Each waiter checks again on waking: one held anew meanwhile waits again.
      for (const done of [...waiters]) done()
      return true
    },
  }
}

let shared: AccountHolds | undefined

/** The one set of holds the whole server shares. */
export function accountHolds(): AccountHolds {
  return (shared ??= createAccountHolds())
}

/** Forget the shared holds (tests). */
export function resetAccountHoldsForTests(): void {
  shared = undefined
}
