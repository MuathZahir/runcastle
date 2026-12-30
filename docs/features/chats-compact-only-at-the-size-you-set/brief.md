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

## Decisions

### 1. The quiet-moment compactions go
**Decision:** Runcastle no longer compacts an epic or feature chat after planning, before an idle stop, or before a turn after a long quiet.
**Why:** The human set a bigger size to keep more of the chat, and these threw it away early at a hidden 150,000. Chosen over showing that number as a second setting. Coming back to a big chat after a long break can cost a full re-read.

### 2. The agent may compact its own chat at a milestone
**Decision:** Once an epic or feature chat is past half of "Epic and feature chats compact at", its agent is told the size and may compact when a piece of work is finished, saying what the summary must keep. It happens as the turn ends, and the agent carries on after if work was left. The setting stays as the safety net inside a long turn.
**Why:** The human's idea: "The agent would compact when he finishes a milestone or something", for better compaction points than a timer finds. Half was chosen over any size, since a small chat gains little from it.

## Build notes

The three quiet-moment triggers and their `RUNCASTLE_AUTOCOMPACT_*` env vars are gone from the agent host; the reasons they logged stay readable for old chats. An agent compacts with the MCP tool `compact_chat({ keep, next? })`, for a feature's main chat and an epic's chat only. The host runs it as the turn ends, then sends `next` as a prompt, unless the human stopped it or another message already waits.

The agent hears its chat's size on the hooks: once a turn, at its start or on the first tool call after it passes the line. The line is half of the smaller of the setting and the model's window, or half of the window when the setting is 0. Codex's compact command takes no instructions, so there what the agent kept is sent after. Tested at the agent host with the fake agent, and at the hook route.

To see it with a real agent without filling 150,000 tokens, set "Epic and feature chats compact at" low, such as 60,000, before the chat starts. Then ask the agent to finish a small piece of work, compact, and carry on with a second one. The chat should show "Chat compacted by the agent between pieces of work" with both sizes, then the agent carrying on by itself.

## Review summary

- Shipped: 2026-12-30
- 4 commits · 22 files

### Review · drive review

- Outcome: handed-back

- **A chat that passes half mid-turn is only told its size if it then edits a file or runs a shell command** (defect, low) — accepted, not fixed: Leads run shell commands in nearly every long turn, so they hear it then. Covering every tool would start a hook process on each read and search. The set size still catches a turn that never hears it.
- **Read in code, not driven: a failed agent compaction still tells the agent "Your chat was compacted"** (observation, low) — open
- **No scenario reaches an old chat with quiet-moment compactions in its log** (observation, low) — open
