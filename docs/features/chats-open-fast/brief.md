## Purpose

The human finds the whole app slow, and named this first: "when I open a chat it takes way too long to load it." They reach runcastle over an SSH tunnel from another PC, so every byte and round trip costs more than it does on the server. This feature makes opening a chat fast, whatever its length.

## Decided with the human (2026-11-30)

- What: opening a chat is fast. Their words: "I feel like the whole app is pretty slow. I want to speed things up. For example, when I open a chat it takes way too long to load it." After a full audit they agreed the cut this feature is part of ("Go for it").
- Where: the chat view of the runcastle web app, and the server code that reads and sends a chat's log.
- Who: the human, over an SSH tunnel.
- Agreed direction: stop saving the full text of every file change in the chat log and load a "changes" card's lines only when it is opened; open a chat at its most recent part and load older parts on scrolling up; do not re-process the whole chat on every streamed chunk; do not re-download a chat reopened a few minutes later.
- Behaviour and looks stay the same, only faster.

## Understood (audit by the orchestrator's subagents, measured on the live server 2026-11-30 — verify before relying on a line number)

- The chat view asks for the whole log (`apps/web/src/lib/use-thread.ts:134`) and fires a second full read on mount (`:178`). The server copies the log and rewrites every event's paths (`packages/server/src/threads/read.ts:146-148`) and gzips it on the main thread (`packages/server/src/index.ts:81`).
- Longest chat: 80.5 MB raw, 14,969 events, 14.3 MB gzipped, 1.5-1.9 s on localhost; a tiny request fired right after took 0.49 s against 3 ms idle, so each big open stalls the server for everyone. 622 logs total 961 MB; 229 are over 1 MB, 35 over 5 MB.
- `turn_ended` events carry every changed file's full diff text: 65.7 MB of the 80.5 MB in the longest chat (one event is 23.9 MB), 400 MB of 961 MB across all logs. Only the "changes" card uses it (`apps/web/src/components/chat/thread/ChatThread.tsx:373`; shape at `packages/core/src/thread.ts:469`, folded at `:1572` and `:1707`).
- While an agent streams, the client re-folds the whole log about 8 times a second (`use-thread.ts:~207`, `foldThread(log)` then a deep compare). The transcript is not windowed; items are memoised.
- The held log is dropped from the client cache after 5 minutes unwatched (`use-thread.ts:~150`, default `gcTime`), so reopening downloads it all again.
- Earlier work: `a-faster-web-app` (typing lag, compression, code splitting) and `threads-open-fast-and-show-the-truth`. Neither changed what a chat open downloads.

## Open

- What to do with the 400 MB of diff text already in existing logs: leave it and just stop sending it, or rewrite old logs. Sending less is what the human feels; rewriting old logs is a judgement call for the lead (keep a way back if you rewrite).
- Real numbers over the tunnel and browser time for a cold open of the 80 MB chat were not measured. Measure before and after, and report both.

## Must not swallow

- The server's in-memory log caches and their eviction, parsing of logs at startup, and token counting: those belong to "The server never freezes", which waits on this feature.
- Which queries refetch on a live event (`apps/web/src/lib/live.ts`): that is "Updates fetch only what changed", running alongside. Touch `live.ts` only where a chat's own stream needs it.
- Any visual redesign of the chat.

## Ordering

Starts now, alongside "Updates fetch only what changed", "Merge answers right away" and "The Design tab shows it is loading". "The server never freezes" waits on this one.

Involve me in: Result only

## Decisions

Check first: 2, 4

### 1. Opening a chat is fast, whatever its length
**Decision:** Opening a chat is fast. Behaviour and looks stay the same, only faster. The agreed direction: stop saving the full text of every file change in the chat log and load a "changes" card's lines only when it is opened; open a chat at its most recent part and load older parts on scrolling up; stop re-processing the whole chat on every streamed chunk; stop re-downloading a chat reopened a few minutes later.
**Why:** The human's own words and the cut they agreed ("Go for it"), copied from the brief.

### 2. Old logs are left as they are
**Decision:** The 400 MB of diff text already saved in existing chat logs stays on disk untouched. The server simply stops sending it: an old changes card loads a file's lines when you open that file, the same as a new one.
**Why:** Sending less is what the human feels; rewriting 622 logs risks their history for disk space alone, and "The server never freezes" can still choose to shrink them later.
**Decided without you.** Alternative: rewrite old logs to move their diff text out, keeping a backup of each.

### 3. New file changes are saved beside the log
**Decision:** From now on a turn's diff text is saved in its own small file next to the chat log; the log keeps only each file's name and its +/− counts.
**Why:** It is the agreed "stop saving the full text in the chat log". The diff cannot be rebuilt from git later (it depends on files that were already dirty when the turn started), so it has to be kept somewhere.
**Decided without you.** Alternative: keep saving it in the log and only strip it when sending.

### 4. A chat opens at its latest part and loads the rest as you scroll up
**Decision:** A chat opens showing roughly its last 400 events, starting at a message (yours or runcastle's) so the top reads as the start of a turn; one very long turn is always sent whole. Scrolling near the top loads the part before it automatically, with a quiet "Loading earlier messages…" line while it comes. Your place on screen stays put as it lands.
**Why:** The agreed "open at its most recent part". 400 events is several screens of a normal chat and well under 1 MB; loading on scroll keeps the look unchanged, with no new button.
**Decided without you.** Alternative: a "Show earlier messages" button at the top instead of loading on scroll.

### 5. A changes card loads a file's lines when you open that file
**Decision:** The changes card shows its file count and +/− at once, as now. Opening one file in it fetches that file's lines, with a short "Loading…" in the diff's place until they come.
**Why:** It is the agreed direction; the card's summary needs no diff text, so nothing visible changes until a file is opened.
**Decided without you.** Alternative: fetch every file's lines when the card itself opens.

### 6. Chats you opened stay ready for an hour
**Decision:** A chat you opened stays held in the page for an hour after you leave it (was five minutes), so going back to it only fetches what is new.
**Why:** The agreed "do not re-download a chat reopened a few minutes later". Only each chat's loaded part is held, which is now small.
**Decided without you.** Alternative: hold it until the page reloads.

## Build notes

Measured before (2026-11-30, on the server machine, no tunnel): opening the longest chat (80.5 MB log, 14,969 events) downloads 14.3 MB gzipped in 1.8–2.2 s; folding its whole log into what the chat shows takes about 30–55 ms in Bun, and the client redoes that fold on every streamed chunk. 66 MB of the log is diff text in turn ends, 8 MB tool output, 2.5 MB repeated slash-command lists.

**Opening at the latest part.** The fold in core learns to start from a "seed": the small state an earlier part of the log leaves behind (model, commands, title, plan, tasks, cost so far, the subagents and calls already shown, and the rest of what crosses a turn). The server picks the cut: the latest message at or before ~400 events from the end where no turn is open, no subagent card is still running and no rewind reaches back past it. It folds up to there once to get the seed and sends the seed plus the events after it. Older parts come the same way, by cut. The client folds only the events it holds onto the seed, so a streamed chunk re-folds the loaded part, not the whole chat. If a rewind (edit-and-resend) reaches past what is held, the client drops it and opens the chat afresh. New events still come by the existing cursor read.

**Diff text.** The server strips diff lines from every turn end it sends. New turn ends write their diffs to a file beside the log, named in the event; a branch copies the files its events name. A new read returns one file's lines for one turn end, from the sidecar or, for old logs, from the event itself.

**Held chats.** The client keeps each chat's loaded part for an hour.

**Tests.** The seam is the fold: a core test that, for real-shaped logs (turns, subagents left running, restarts with cost, rewinds, compactions), folding seed + tail gives the same tail items and header as the full fold. Server tests for the page read (cut placement, rewind rule, stripped lines) and the diff read (sidecar and old-log). Web tests in the thread-column suite for the opening read, loading older and the changes card fetching a file. Measured again after, on the same chat.

**Measured after (2026-11-30, same chat, same machine, no tunnel).** The opening read is 494 events: 362 KB raw, 112 KB gzipped (64 KB of it the seed), against 14.3 MB gzipped before, about 128 times less. The server's own work for the open (read the held log, cut and fold the seed, rewrite paths, gzip) is 34–52 ms against 1.26–1.29 s before; the first parse of the file from disk (0.8 s cold) is unchanged and is "The server never freezes"'s. The client folds 0.8–7 ms of events per streamed chunk against 30–55 ms for the whole log. Each older part is the same size again. The whole log without diff text would still be 4.3 MB gzipped, so paging matters as much as the diff move. Not measured: the tunnel and the browser's own time to first paint; over a tunnel the gain is larger, since the bytes are what it carries slowest.

**Tests at the end.** The full suite: 5,723 passed, 4 failed under load (compaction quiet timing, epic branch, merge news, settings dialog), all four green when rerun alone (timeouts while the machine was loaded).

**Left out.** The server's log caches, start-up parsing and token counting ("The server never freezes"); which queries a live signal refetches ("Updates fetch only what changed"); tool output and the repeated slash-command lists in old logs (they shrink to the loaded part anyway).

## Review summary

- Shipped: 2026-11-30
- 8 commits · 21 files

### Review · drive review

- Outcome: dropped

- **Returning to a chat after a rewind past its loaded part flashes the empty "New chat" welcome** (defect, low) — fixed: 9d3a99d1: a returning read that drops the held part for a rewind no longer marks the chat drawn; the fresh page does. A test in chat-opens-fast.test.tsx fails without the fix and passes with it.
- **Diff text saved beside the log (new turns) was not seen in the running app; only tests cover it** (observation, low) — open
- **Opening time over the SSH tunnel and in the browser still not measured** (observation, low) — open
