## Purpose

The human said the app feels stuck and "Sometimes reloading the page just gets stuck too." Runcastle's server is one process, so any slow job on its main thread makes every request wait. This feature removes the jobs that freeze it, makes a restart come back quickly, and stops its memory growing without limit.

## Decided with the human (2026-11-30)

- What: the server stops freezing in bursts, and a reload does not hang. After a full audit they agreed the cut this feature is part of ("Go for it").
- Where: the runcastle server.
- Who: the human, over an SSH tunnel; several agents often work at once.
- Behaviour stays the same, only faster.

## Understood (audit by the orchestrator's subagents, measured on the live server 2026-11-30 — verify before relying on a line number; "Chats open fast" will have changed the log-reading code by the time this starts)

- Every agent turn end and session end re-reads the agent's whole conversation file on the main thread to count tokens: `packages/server/src/launcher/sessions.ts:133` and `:244` call `refreshSessionTokens`, reaching `services/usage.ts:202` (`countConversation`, `readFileSync` plus parsing every line). 154 ms for a 43 MB file, 197 ms for 72 MB, before counting.
- After a restart, lists parse whole chat logs: `threads/log.ts:150` (`loggedEvents`) runs zod `safeParse` on every line; 165 ms for an 8k-event log. `thread.list`, `feature.list` (`leadState`) and the watchers touch every chat's log, 622 logs and 926 MB in all, so the first page load after a restart waits seconds. This is the best explanation found for a reload that hangs; it was not reproduced.
- Memory: the `tails` map (`threads/log.ts:127`) and the `folds` map (`threads/read.ts:158`) keep every thread ever read, with no eviction. The process sat at 2.2-2.8 GB and has peaked at 4.7 GB, on a 12 GB machine.
- `start()` reads a whole thread log synchronously when a lead chat reopens (`threads/host.ts:1463`).
- The `quiet-watch` timer (`services/quiet-watch.ts:317`) runs per active feature every 60 s and on turn signals; cheap today, grows with active chats.
- Measured stalls in normal use: p50 0.9 ms, p99 21 ms, a 0.2-0.4 s stall about once a minute with one or two agents active.
- Checked and fine: `countOffMain` (`epic-branch.ts:318`, cached, 4 ms), SQLite writes (about 1 ms each), SSE fan-out.

## Open

- Reproduce a hung reload if you can (restart a server on a copy of the data, load the page) before and after.
- Whether token counting should be incremental or moved off the main thread: the lead's call.
- Garbage-collection pauses at this memory size were not measured.

## Must not swallow

- What a chat open sends and how the client folds it: done by "Chats open fast".
- The feature list's own cost and which queries refetch: "Updates fetch only what changed".
- Merge and archive cleanup, including the synchronous folder delete there: "Merge answers right away".

## Ordering

Waits on "Chats open fast", because both change how chat logs are read. Starts by itself when that merges.

Involve me in: Result only
