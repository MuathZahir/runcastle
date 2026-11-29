## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word ("Run the \"Yours to start\" features yourself"), from the draft `fix-tests-failing-on-main`, which belongs to no epic. Its brief, unchanged:

Found while checking the-design-server-picks-a-free-port (2026-11-23). On a clean main checkout these fail when run alone too: restart-carry-on.test.ts ("leaves a human Stop and an archive stopped by them, and wakes neither"), workers-recovery.test.ts ("a stalled turn" cases: past the ceiling; agent ignores the cancel; sometimes the silence-bound one), and apps/web chat-typing-renders.test.tsx ("redraws no message for a key...").

Find whether the code or the tests are wrong and fix that.

## Since then

About twenty features merged into main after 2026-11-23. Run the whole suite first and fix what fails on main today, which may be more or fewer than the list above. Say in the review package which were the code's fault and which the tests'.

## Must not swallow

Any behaviour change to restarts, stalled-turn recovery or chat rendering beyond what the failing tests pin. If a test fails because the code is wrong in a way that changes behaviour the human would notice, stop and say so instead of merging.

Involve me in: Nothing

## Decisions

### 1. Which tests fail on main today
**Decision:** Four server tests and one web test fail when run, some only some of the time. Restart-carry-on's "leaves a human Stop and an archive stopped by them, and wakes neither" fails every run. Workers-recovery's three "a stalled turn" cases fail whenever they run beside other tests, and the full run caught them some of the time. Chat-typing-renders' "redraws no message for a key" fails on a loaded machine. Nothing else fails.
**Why:** A full run on main (5652 passed, 1 failed), then the three files run together three times (3 or 4 failed each time).
**Decided without you.**

### 2. The restart and stalled-turn failures were the code's fault, and the fix stays in scope
**Decision:** The code was wrong. A turn logs "started", then takes a snapshot of the folder (tens to hundreds of milliseconds), and only then sends the message to the agent. A cancel in that gap reaches an agent with no turn running, which drops it. So a human Stop pressed in that gap did nothing, and the turn worked on. The stall timer also started before the snapshot, so a slow snapshot counted as the agent's silence, and the stall's cancel was lost the same way. The fix: a Stop in that gap ends the turn there ("Stopped by you"), and the agent never gets the message. The stall timer starts once the message is sent.
**Why:** This is the behaviour the failing tests already pin. A Stop now does what it says, and the stall bound (minutes in real use) is unchanged. Nothing changes that the human would notice beyond Stop working in a window that used to swallow it, so the brief's "stop instead of merging" rule does not apply.
**Decided without you.** Alternative: send the message, then the cancel right behind it, so the agent hears both. Rejected because the agent could start acting on the message first.

### 3. The chat typing failure was the test's fault
**Decision:** The test draws a 150-turn chat in a fake browser and counts redraws. It needs 5 to 8 seconds on a loaded machine, past vitest's 5-second default, so it now gets 30 seconds. The redraw counts it checks were right every time.
**Why:** It pins how many messages redraw, never how fast. Making the chat shorter would weaken what it checks.
**Decided without you.** Alternative: fewer turns.

## Build notes

The lead built it alone. The fix is in the agent host's turn start (`packages/server/src/threads/host.ts`). A turn cancelled before its message goes out ends the way a turn still waiting for its usage slot already did. That ending is now shared and gives back the turn's slot. A new test file, `agent-host-unheard-cancel.test.ts`, holds the snapshot open on purpose, so the gap is certain. It fails on the old code and passes on the new.

Checks: typecheck plus the full vitest run, with the inherited RUNCASTLE_* asset paths unset.

A subagent reviewed the change and found nothing serious. One edge was fixed: a compaction stopped before its message goes out (or while it waits for its slot, which was already the case) now ends as a compaction, with no feature turn-ended step. The drive-worker test waited a fixed 200 ms for the agent's work before stopping the drive. It now waits for the agent's words, so it no longer loses that race on a busy machine.

Left out: a shutdown in the same gap still marks the turn "cut off", so the next boot tells the chat to carry on a message the agent never heard. That is a restart change, so it is parked as the draft [A restart never wakes a chat for a message the agent never heard](feature:a-restart-never-wakes-a-chat-for-a-message-the-agent-never-heard). A few git-heavy tests (epic-branch, workers-recovery's landing conflict, settings-dialog) run past vitest's 5-second limit only while this machine is badly overloaded (load average 40 to 57 on 6 cores, from other sessions). They fail the same way on main and pass at normal load, so their 5-second guard stays.

The last full run, on the merge with main, had one other failure, which no earlier run had: agent-host's "a crashed turn is recent" compaction test. It allows only 30 ms between reading the chat's log and sending the next message, and the machine was at load 22 to 29. It passed six times in a row when run again, and this change does not touch that path, so it is left as it is.

## Review summary

- Shipped: 2026-11-29
- 7 commits · 5 files

### The lead's own review

- **A compaction cancelled before its prompt went out ran the feature's turn-ended lifecycle** (defect, low) — fixed: Fixed in e25a5aae "fix(threads): an unheard compaction ends as a compaction, with no lifecycle": endUnheardTurn now hands a compaction to compacted(t, 'cancelled') instead of the lifecycle.
- **A shutdown before the prompt goes out still marks the turn cut off** (observation, low) — open
