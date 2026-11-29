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

Check first: 1, 2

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

## Build notes

No code change. One test file grows: the worker-lifecycle tests gain a case on the real agent host over the fake agent. The worker calls `wait_for_you` in its first turn, the turn ends, the lead calls `message_worker`, and a second turn must start whose prompt holds the lead's text, with the worker still reading "needs you". A second case stops the worker's agent as idle first, so the message must relaunch it and reload the same conversation.

The review is a `gates` review (reads the diff), since nothing a user meets changes.
