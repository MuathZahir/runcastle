## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word, from the draft `a-lead-s-message-wakes-an-idle-worker`, which belongs to no epic. Its brief, unchanged:

Seen in a-faster-web-app on 2026-11-16. The "Lag-free typing" worker asked a question (allow a Chrome install, or hand back without numbers) and went idle. The lead answered with message_worker. The answer showed in the worker's chat as a "Runcastle" note, but the worker did not start a new turn. It sat idle until the human typed "Why are you stuck?" into the worker's chat, which woke it.

Expected: a lead's message to an idle worker (especially one marked "needs you") starts its next turn, the same as a human's message does.

Not verified at the code level; start by reading how message_worker delivers to an idle worker versus a working one.

## Since then

Workers changed a great deal after 2026-11-16 (they run on the host in the feature's folder; a worker whose turn ends with no handback is nudged once, then shows "stalled"). First check whether the bug still happens. If a later feature already fixed it, add a test that pins it and say so.

## Must not swallow

Anything else about worker lifecycles. When a worker wakes is a rule the human cares about: fix only the case above, and if the fix needs a wider change to wake rules, stop and ask them.

Involve me in: Result only

## Decisions

Check first: 4, 1, 2

### 1. The bug no longer happens; this feature pins it with a test
**Decision:** Today a lead's message to a worker that has finished its turn starts the worker's next turn, whether the worker reads idle or "needs you". Nothing in a worker's state stops it. So the feature changes no behaviour: it adds a test that runs a real agent host and proves a worker that asked with `wait_for_you` and went idle starts a new turn, holding the lead's words, when the lead messages it. A second case covers a worker whose agent was stopped for being idle.
**Why:** The brief asked to check first and to pin it if a later change fixed it. The code path a lead's message takes (`promptWorker` → the agent host's prompt) is the same one a human's message takes, and no check reads the worker's wait. No single commit names the fix; the containers and their slot queue that workers used on 2026-11-16 are gone, and waiting for a slot was one way a message could sit logged but unrun.
**Decided without you.** Alternative: change code anyway, which would be guessing at a bug that does not reproduce.

### 2. The two holds that still keep a lead's message waiting stay as they are
**Decision:** Two rules still make a lead's message sit in the worker's chat as a "Runcastle" note until the human writes: while the account is over its usage limit, and while runcastle holds every turn after an account failure. Both are earlier decisions of yours about when work waits, so this feature leaves them alone.
**Why:** They match the reported symptom exactly, so the 2026-11-16 incident may have hit one of them. But the brief says any wider change to wake rules is yours to ask for. If you want a lead's message to break through either hold, that is a new feature.
**Decided without you.** Alternative: let a lead's message through the holds, which changes your wake rules.

### 3. A woken worker keeps reading "needs you" until the human answers
**Decision:** A lead's message wakes a worker that needs the human, but its wait stays open, so the sidebar keeps showing "needs you" while it works on the lead's answer. Unchanged, as an earlier decision already pins it.
**Why:** A lead's message is not the human's word. Clearing the wait on a lead's message would change who can answer a worker's question.
**Decided without you.** Alternative: a lead's message clears the worker's wait.

### 4. After a restart, a lead's message to a waiting worker is sent again
**Decision:** One restart path still showed the reported symptom. A "needs you" worker's turn can wait on the hold that follows an account failure. A restart lifts that hold, but the boot step that sends caught messages again only looked at workers reading "working" or "queued", so the lead's message stayed a note until you typed. That boot step now includes workers reading "needs you". It only sends a message that was already sent and never ran; the worker keeps its "needs you" until you answer.
**Why:** This is the exact case the brief names, a lead's message to a waiting worker that never starts its turn, on the restart path. It changes no other wake rule: the holds themselves (decision 2) still hold while the server runs. Found by the review.
**Decided without you.** Alternative: leave it, and ask you first as a change to wake rules.

## Build notes

One line of code changes: the restart step that sends caught messages again (decision 4). One test file grows: the worker-lifecycle tests gain a case on the real agent host over the fake agent. The worker calls `wait_for_you` in its first turn, the turn ends, the lead calls `message_worker`, and a second turn must start whose prompt holds the lead's text, with the worker still reading "needs you". A second case stops the worker's agent as idle first, so the message must relaunch it. A third restarts the server with the lead's message caught, and the boot step must send it.

The review is a `gates` review (reads the diff), since nothing a user meets changes.

## Review summary

- Shipped: 2026-11-29
- 4 commits · 3 files

### Review · gates review

- Outcome: dropped

- **After a restart, a lead's message to a "needs you" worker that a hold caught stays unrun until the human types** (defect, medium) — fixed: 7c9d1106: the boot resend now includes workers reading "needs you"; a new restart test in workers-life fails without it. Judged within the brief's named case (a lead's message to a waiting worker never starting), recorded as decision 4, Decided without you, check first.
- **The new tests ask with wait_for_you after the turn ends, and only for a worker that is never nudged** (observation, low) — open
- **The second new test nearly repeats the existing "idle stop and wake" test, and the file now has duplicated helpers** (observation, low) — open
- **The remote main is 259 commits behind local main, so the review read the diff against local main** (observation, low) — open
- **A lead's message to a worker paused mid-turn on its own question waits silently until the human answers** (observation, low) — open
