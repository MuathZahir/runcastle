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

## Decisions
Check first: 1, 2, 3

### Agreed with the human
- Accepting a routing card answers right away.
- Creating or starting a feature repeats less git work.
- If the git work then fails, they hear about it a moment after the click instead of during it.

### 1. A quick feature is saved first and its branch is made after the answer
**Decision:** Accepting a card saves the quick feature, with its brief, and opens it at once. Its branch, folder and agent follow in the background, and its page looks as it does after pressing Start.
**Why:** The save takes milliseconds and nothing accepted can be lost once it is done. This replaces the decision in clicks-respond-at-once that Accept answers only once the branch exists.
**Decided without you.**

### 2. A feature whose branch could not be made goes to the backlog and says why
**Decision:** The feature stays, as a backlog feature with its brief whole. Its page says "Couldn't start" with git's reason and a Start button that tries again, and the sidebar keeps listing it until it starts. The card is not put back.
**Why:** The card's other pieces have already gone to their homes, and the feature holds everything the card did. Putting the card back would risk sending work twice.
**Decided without you.**
**Worth knowing:** If runcastle itself stops in the second or two while a branch is being made, the feature waits in the backlog the same way.

### 3. A new epic whose branch could not be made says so in its chat
**Decision:** The chat becomes the epic at once and its branch is made as its agent starts. If that fails, the chat shows the line it already shows when an agent cannot start, with the reason, and the next message tries again and carries what was not delivered.
**Why:** A chat already has a place for a failed start; a second kind of notice would say the same thing.
**Decided without you.**

### 4. The wait for the old agent stays, but nothing waits for it on screen
**Decision:** When a chat becomes an epic, its new agent still waits up to 5 seconds for the old one to stop. Accept no longer does.
**Why:** Moving the conversation while the old agent still writes to it can lose its last lines.
**Decided without you.**

## Build notes
- Quick pieces are created as drafts and started by the same code as Start. A `starting` busy state is set before Accept answers, so the page never shows an idle draft and a second Start is refused. The failure is read from the feature's newest start event, so there is no migration.
- While a feature is starting, Archive and Delete are refused for that second or two, and a message sent to it waits for the agent instead of starting a second one. A message whose agent failed to start is kept for the next try.
- A plain Start that git refuses is recorded the same way, so any backlog feature says why it couldn't start, and a second failure replaces the first reason.
- An epic's launch already claims its branch and folder; Accept now only records the name and the branch to cut from.
- Git: branch names come from `for-each-ref` instead of `git branch -v`, one listing serves a whole cut, an existing folder on its branch is confirmed with one call, and a new folder's files are written in parallel.
- Screens change only by existing parts: the page's alert bar, the sidebar's chip and list. No new layout, so no design round.
- Test seams: `routeCard`, `startDraft`, the git service against real temporary repos, and the web's pure next-step and sidebar functions.
- Left out: agent start-up time, spare worktrees, test drives, design mode.

## Review summary

- Shipped: 2026-12-23
- 9 commits · 34 files

### Review · drive review

- Outcome: handed-back

- **After a retry fails for a new reason, the "Couldn't start" bar still shows the old reason** (defect, medium) — fixed: Every Start git refuses now records its reason on the feature, so the bar shows the newest one; the pop-up says the same reason instead of raw git text. Commit "fix(server): any Start git refuses says why on the feature", covered in routing.test.ts.
- **Start on an ordinary backlog draft still reports a git failure as a raw toast only** (observation, low) — open
