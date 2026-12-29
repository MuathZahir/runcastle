## Purpose

The human set "Epic and feature chats compact at" to 300,000 tokens, yet their chats compact from 150,000. The setting should be the only thing that decides when a chat compacts on its own.

## The human's words

"Why are my chats autocompacting at 150K tokens even though I have these settings set????" (with a screenshot of Settings: epic and feature chats 300000, workers 400000)

## Understood

The human asked a question, so open your first message with the answer in a few sentences, then the open question below.

- There are two separate compactions. The setting (`chatCompactTokens`) controls only the one Claude Code does inside a long turn, and it works: it reaches the session as `CLAUDE_CODE_AUTO_COMPACT_WINDOW=300000`. Those compactions fire at about 265k, presumably because Claude Code keeps some room free.
- Runcastle also compacts on its own at quiet moments, above a fixed 150,000 that no setting shows: after a lead's self-planning run, after 30 minutes idle just before the process stops, and before a turn that follows more than 55 minutes of quiet. This is `autoCompaction()` and `AUTOCOMPACT_MIN_TOKENS` in `packages/server/src/threads/host.ts`. Workers never get these.
- Thread logs on this machine from 2026-12-26 19:27 to 2026-12-29, epic and feature chats: 36 quiet-moment compactions (24 idle, 12 after planning), at 153k to 264k; 62 inside a long turn, at 235k to 281k.
- The 150k line comes from `docs/features/lead-chats-stay-small` (decision 6, recorded as confirmed by the human on 2026-11-06) and was extended to orchestrator chats by `agents-are-woken-only-when-it-matters` (decision 26). `chats-compact-later-by-kind` (2026-12-21) added the two settings and its brief never mentions the 150k line.
- Why the quiet compactions exist: after a long break the prompt cache has expired, so the next message re-reads the whole chat at full price. Compacting first makes that re-read small.

## Open

Ask the human before building, since this changes how their chats behave: remove the quiet-moment compactions? The orchestrator's pick is yes. Raising their line to the setting's 300k would leave them almost never firing, because the long-turn compaction comes first at about 265k. The cost: coming back to a big chat after a long break re-reads up to about 265k tokens instead of a short summary. The alternative is keeping them and showing their number as a setting.

## Must not swallow

- The two settings, their defaults, and the long-turn compaction they control.
- The "Compact now" button.
- Old logs, which must still show their past compactions with the reason.

## Ordering

Waits on nothing. Live chats get it only after the next publish and reinstall; test it by hand-starting this branch's server.
