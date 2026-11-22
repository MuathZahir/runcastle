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
