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
