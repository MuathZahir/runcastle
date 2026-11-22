## Why
On 2026-11-22 the human restarted runcastle with `sudo systemctl restart runcastle.service`. The pocket-secretary worker "Habits memory" was mid-turn. After the restart it sat idle, its chat saying "Stopped by you", with 9 changed files in its folder and its work half done. The human had to notice it.

The cause: on a graceful stop, the agent host's stop (`stop()` in `packages/server/src/threads/host.ts`, reason `shutdown`) appends `turn_ended` with reason `cancelled` for the running turn. At boot, `reconcileStaleSessions` (`packages/server/src/launcher/reconcile.ts`) only counts a thread as cut off when its log still folds non-idle, so `wakeCutOffChats` never wakes it. The wake therefore works only after a crash. Every ordinary restart leaves any lead, orchestrator chat or worker that was mid-turn idle, and its chat blames the human.

## What the human asked for
"Do it": after a normal stop and start, every chat a restart cut off mid-turn is woken to carry on exactly as after a crash (same rules as `carriesOn` today: leads, orchestrator chats, workers still at work, planning runs), and its chat says the restart interrupted it, not "Stopped by you".

## Must not swallow
- A real Stop by the human, an archive, or any other stop reason: those stay "Stopped by you" and are not woken.
- Workers whose prompt never started: `resumeCaughtWorkers` already handles them; don't wake them twice.
- Changing who gets woken (`carriesOn`) or the wake message.

## How to work
Build it yourself; use subagents if useful but start no runcastle workers, not even a Review worker (the machine runs short of memory and disk). Review with your own subagents and record what they find as findings. Add a test that a shutdown-stopped turn is woken at the next boot and a human Stop is not. Merge main in, then run `bun run typecheck` and the full suite (unset every `RUNCASTLE_*` env var first) before you declare ready.

Involve me in: Result only

## Decisions

### 1. The cut-off turn keeps its "what changed" card
**Decision:** A turn a normal restart cut off reads "Interrupted — runcastle restarted" (the same line a crash leaves) and keeps the card listing the files it changed by then, which a crash cannot show.
**Why:** The worker that prompted this had 9 changed files; seeing them next to the restart line tells the human what the woken agent is carrying on from. Chosen over making a normal stop look exactly like a crash, which drops the card.
**Decided without you.**

## Build notes

A normal server stop that cuts a running turn now leaves a mark in the chat's log: the turn ends as interrupted by the restart (with its files), and the stop's "process stopped" line carries a shutdown mark. At boot, the step that finds cut-off chats (`reconcileStaleSessions`) also counts a log whose last process line carries that mark, writes the usual restart line over it (so a later boot never wakes it twice), and hands it to the existing wake step, which applies `carriesOn` and the wake messages unchanged. A crash still works as before. Stops for any other reason (archive, idle, stall, crash) and the human's Stop (which cancels the turn, never stops the process) are untouched.

A planning run stopped by a shutdown is no longer closed at the stop, so the next boot wakes it as a planning run; if it is not woken, the wake step closes it as today. Workers already keep "working" through a shutdown, and the woken ones are already skipped by the step that resends a worker's unstarted message. A worker whose turn was still waiting for a free slot is left unmarked, since its agent never heard the message: the resend step sends it again, as before (found by the review).

Tested in the restart carry-on test file, through the real agent host and lifecycle: a turn stopped by a shutdown is woken at the next boot (once, across two boots) and reads the restart line with its files; an archived turn and a human Stop are not woken and still read "Stopped by you"; a planning run stopped by a shutdown is woken as one.

Review: no runcastle workers (the brief asks for none). I build it myself and review it with my own subagents, recording what they find as findings.

## Review summary

- Shipped: 2026-11-22
- 5 commits · 6 files

### The lead's own review

- **A worker waiting for a free slot is woken with "carry on" and loses its kickoff** (defect, high) — fixed: Fixed in "fix(restart): leave a turn still waiting for its slot unmarked at shutdown": the stop marks a turn only when it is not still waiting for its slot, so the boot's resend step sends its message again. New test "does not mark a turn still waiting for its slot" covers it.
