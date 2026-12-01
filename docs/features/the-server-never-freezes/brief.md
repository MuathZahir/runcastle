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

## Decisions

Check first: 2, 3

### 1. Behaviour stays the same, only faster
**Decision:** The server stops freezing in bursts and a reload does not hang; nothing a user sees changes except speed. Where: the runcastle server. Who: the human over an SSH tunnel, with several agents at once.
**Why:** From the brief, agreed with the human on 2026-11-30.

### 2. A restart checks only the end of each chat log
**Decision:** At boot the server used to read and parse every chat log (640 logs, 984 MB, measured at about 13 s before it listens) just to find chats a restart cut off. It now reads only the last few kilobytes of a log when that log already ends with its agent stopped, which 606 of the 640 do. The rest are read in full as before.
**Why:** It gives the same answer as the full read for those logs, at a fraction of the cost. An orchestrator chat is still read in full when it ever showed a "where the work goes" card, since an open card counts as waiting.
**Decided without you.** Alternative: keep a small saved summary of each log on disk and trust it at boot.

### 3. Memory holds only the chats in use
**Decision:** The server keeps parsed chat logs in memory for about 256 MB of log files, the most recently used first. A chat read in the last 10 minutes is never dropped, even past that size. A chat outside that set is read again from disk when something needs it, which costs about 1 s for the largest (80 MB) log. Today every chat ever read stays in memory, and boot reads them all.
**Why:** The chats the lists and watchers touch every minute (orchestrator chats and active features, about 185 MB today) stay in memory however much they grow, so normal use never re-reads them, and memory stops growing with history. On a copy of today's data, memory with every chat read fell from 1.9 GB to 0.4 GB.
**Decided without you.** Alternative: a smaller cap (less memory, more re-reads of big orchestrator chats) or no cap.

### 4. Token counting reads only what is new
**Decision:** At each turn's end the server counts tokens from only the part of the agent's conversation file written since the last count, instead of re-reading the whole file (up to 197 ms for a 72 MB file).
**Why:** The figures stay exactly the same and the cost per turn shrinks to the turn's own lines. Moving the full read to a background thread was the alternative; it still reads tens of MB per turn and adds a second thread to keep correct.
**Decided without you.** Alternative: count on a background thread.

## Build notes

Lead builds it alone; it is a few focused changes in the server, no worker.

- Thread log cache (`threads/log.ts`): the per-log cache of parsed events becomes least-recently-used, bounded by the log files' total size. The next event index for a write comes from the log's last line, not a full read. A tail reader (last lines of a log) serves the boot check and the reopen of a lead chat (`host.ts` start), which only needs the last logged work.
- Fold cache (`threads/read.ts`): keeps the folded state without its message items (nothing on the list paths reads them) and no longer holds its own copy of the events, so an evicted log is really freed.
- Boot check (`launcher/reconcile.ts`): the fast path above; same decision as the full fold for a log ending in a stop.
- Token counting (`services/usage.ts`): a small least-recently-used cache per transcript file of the counted messages and the byte offset read so far; a file that shrank or was replaced is read again from the start. Codex transcripts keep the full read (their parser carries state between lines and they are small).
- Tests in `server-never-freezes.test.ts`: eviction and in-use logs, tail reads against full reads, the boot check against a full fold for every log shape, and incremental counting against a fresh full count.
- Measured on a copy of the live data (boot check, then every project's thread list; base `epic/app-speed` → this branch): boot check 10.8 s → 1.1 s with the same sessions closed; first thread lists 0.7 s → 1.9 s, since boot no longer pre-reads them; time to a usable first page about 11.6 s → 3 s; heap after everything is read 1.9 GB → 0.4 GB. A real reload in the browser was not driven: booting a copy would restart the cut-off agents.
- Left out: the first list after a restart still parses the orchestrator chats once (1.9 s measured); the quiet-watch timer is cheap once logs are cached; garbage-collection pauses were not measured separately.

## Review summary

- Shipped: 2026-12-01
- 5 commits · 8 files

### Review · gates review

- Outcome: dropped

- **The hung reload the human reported was never reproduced, so nothing shows it is fixed** (defect, medium) — fixed: Measured on a copy of the live data, base epic/app-speed vs this branch (565575eb, brief build notes): boot check 10.8 s → 1.1 s with the same sessions closed; first thread lists 0.7 s → 1.9 s; time to a usable first page ~11.6 s → ~3 s; heap 1.9 GB → 0.4 GB. A browser reload was not driven: a server booted on a copy still wakes the chats the restart cut off (index.ts wakeCutOffChats has no copy guard).
- **Orchestrator chats already fill about 70% of the 256 MB log cache; past the cap, list scans would re-read logs every time** (observation, medium) — open
- **The fold cache stores a full ThreadView with its items quietly emptied** (defect, low) — fixed: 5eb03f99: the fold cache holds Omit<ThreadView, 'items'>, so a caller reading items fails to compile.
- **Token counting copies core's per-message fold rule instead of sharing it** (defect, low) — fixed: 5eb03f99: core exports the Claude tally (newClaudeTally, tallyClaude, claudeTallied, copyClaudeTally); countedMessages and the incremental count both use it.
- **Reading a log from its end copies its carry-over buffer on every 64 KB chunk, which is quadratic for one very long line** (defect, low) — fixed: 5eb03f99: linesFromEnd collects a long line's chunks and joins them once; the test's long line now spans several chunks (200 KB).
- **Smaller gaps: the fold map is still unbounded, the cap counts file bytes, a rewritten transcript keeps stale counts, and boot reads each orchestrator log whole** (observation, low) — open
