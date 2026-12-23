The human wants runcastle's own operations to feel instant: "runcastle operations (feature creation, starting, etc..) are 10x faster". This feature covers what runcastle does between the click and the agent's process starting, when a routing card is accepted and when a feature is created or started.

## Must not swallow

- The agent's own start-up time, and starting agents early: that is "The agent is ready when you send".
- Ready-made spare worktrees or a pool of warm agents. I looked at both and did not propose them to the human.
- Test drives (the Parallel Test Drives epic) and design mode.

## Decided with the human

On 2026-12-23 the human accepted this cut at "Result only", as I worded it:

- Accepting a routing card answers right away.
- Creating or starting a feature repeats less git work.
- If the git work then fails, they hear about it a moment after the click instead of during it.

## Understood (2026-12-23)

- Live event log, last 21 days, median / slowest tenth: feature created to agent process started 3.9 / 8.7 s; feature started to agent process started 4.4 / 9.6 s. About 2.4 s of that is the agent starting, which is not this feature's. I told the human to expect about 1 s saved here, not 10x.
- The following come from a helper's trace of the code and its timings on this machine; check them before relying on them:
  - Starting a draft runs 20 git calls one after another. Turning a chat into an epic runs about 15.
  - `git worktree add` takes 0.5 to 0.9 s here and 2.6 s at its slowest.
  - `git branch -v` takes 52 to 67 ms with this repo's 386 branches, against 7 ms for `git show-ref`. Replacing it would save about 250 ms per start.
  - The feature's folder is checked twice in one launch (about 100 ms), and the brief is committed before the answer is sent (about 100 ms).
  - Accept answers only after all the git work, then two lists load again. It can also wait up to 5 s for the old agent to stop (`services/epic-branch.ts:182`). Not waiting risks losing the last lines of that agent's transcript.
- Start on a draft already moves the screen at once (`clicks-respond-at-once`).

## Open

- How a late git failure is shown, and what state it leaves the card and the feature in. Nothing the human typed or accepted may be lost.
- Whether the wait for the old agent can go safely. If it cannot, keep it but do not hold the answer for it.

## Ordering

Nothing must merge before it, and nothing waits on it.

Involve me in: Result only
