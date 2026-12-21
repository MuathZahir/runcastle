## Purpose

Every lead, worker and orchestrator chat compacts at 200k tokens today, whatever its kind. An audit of a real epic (the "Targeted Ads" epic in the qisuite project, 2026-12-20/21) showed workers thrashing under it: a worker started at about 82k before doing anything, reached about 167k after its reading, and had about 33k of working room. One worker compacted 22 times in 107 minutes and spent 41 of those minutes compacting. This feature gives each kind of chat a ceiling that fits how it lives.

## Must not swallow

- What loads into a chat (assignments, reading lists, guidance): that is the sibling feature "Leads and the orchestrator work in parallel".
- Trimming the human's own tool servers and skills from sessions. The charter leaves that to the human.
- Clearing the per-session memory of what was already sent after a compaction. That reset is deliberate; leave it.

## Decided with the human

- On the first proposal (400k on 1M models): "Fable is also 1M (they just dropped the tag). So this would affect fable too." So the ceiling cannot hang on a model tag; every current model has a 1M window.
- On one number for every chat: "Can't we make it configurable per type of agent? Like epics and features at 300K but workers at 400K (or more)."
- Settled as: epic (orchestrator) chats and feature (lead) chats compact at 300k; workers compact at 400k; these are two settings the human can change.

## Understood

- Today the ceiling comes from `autoCompactWindow()` in `packages/server/src/launcher/runtimes/types.ts` (env `RUNCASTLE_AUTOCOMPACT_WINDOW`, default 200,000). `leadCompactEnv()` in `runtimes/claude.ts` passes it to Claude Code as `CLAUDE_CODE_AUTO_COMPACT_WINDOW`; Codex gets `model_auto_compact_token_limit` in `runtimes/codex.ts`. The function already receives the session kind.
- 200k was the human's cost choice in November (`docs/features/lead-chats-stay-small/brief.md`, `docs/features/workers-compact-like-leads/brief.md`): a replay found compacting at 200k saved about 600M tokens and at 300k about 400M. Keep that reasoning in view; the new numbers trade some of that saving for far fewer compactions.
- "Workers" means every kind of worker, review and drive workers included, unless you find a reason one kind must differ; say so in "Decided without you" if you do.
- The description of `get_feature_context` says a repeat call "returns only what changed". That is true of the docs only: the header (status, workers, findings) is rebuilt each call. Make the description say what a repeat really returns. Do not change what it returns.

## Open

- Where the two settings live and what they are called (the settings page, the config file, or both), and what becomes of the old single env variable. Decide and list it under "Decided without you".

## Ordering

Waits on nothing; nothing waits on it. It changes the machinery that launches agents, so live chats only get it after the next publish and reinstall; test it by hand-starting this branch's server.

Involve me in: Result only

## Decisions

Check first: 4, 5

### 1. Epic and feature chats compact at 300k
**Decision:** Orchestrator (epic) chats and feature lead chats compact on their own at 300,000 tokens, up from 200,000.
**Why:** The human's numbers. Leads read and plan; 300k gives them room while keeping most of November's token saving.

### 2. Workers compact at 400k
**Decision:** Every worker compacts at 400,000 tokens: builders, Review workers and drive workers alike.
**Why:** The human's numbers. Workers start near 82k and reach 167k after reading, so 200k left them about 33k of room.

### 3. Two settings the human can change
**Decision:** The two ceilings are two settings, one for epic and feature chats and one for workers.
**Why:** The human asked for a ceiling per kind of agent.

### 4. Both on Settings → General, and in the config file
**Decision:** Settings → General → Sessions gets two number rows, "Epic and feature chats compact at" and "Workers compact at", in tokens. They are saved to `~/.runcastle/config.json` as `chatCompactTokens` and `workerCompactTokens`. A change reaches the next chat or worker that starts, with no restart. `0` leaves the runtime's own ceiling.
**Why:** Every other machine-wide session switch lives on that page, so the human finds these beside "Carry on when the usage limit resets". Chosen over the config file alone, which only the human's hand edits reach.
**Decided without you.** Alternative: config file only, no settings row.

### 5. The old single env variable is retired
**Decision:** `RUNCASTLE_AUTOCOMPACT_WINDOW` is removed. Two env variables take its place, `RUNCASTLE_CHAT_COMPACT_TOKENS` and `RUNCASTLE_WORKER_COMPACT_TOKENS`; as with every setting, one that is set wins and locks its row.
**Why:** One variable for two ceilings would be ambiguous. An install that still sets the old one gets the new defaults instead, silently.
**Decided without you.** Alternative: keep the old variable as a fallback for both ceilings.

### 6. `get_feature_context` says what a repeat call returns
**Decision:** Its description, and the line the session start hook prints about it, say a repeat call resends the whole state but leaves out docs already sent unchanged. What it returns does not change.
**Why:** The human asked for the description to match what the tool does.

## Build notes

The two ceilings join the global config schema with defaults 300,000 and 400,000, the settings service as two global number fields with their env variables, and the web settings rows. The function that picks a session's ceiling (`autoCompactWindow()`) takes the config and picks by session kind: an orchestrator chat or a feature lead's chat gets the chat ceiling, a worker gets the worker ceiling, side and Q&A chats get none, as today. Claude Code's env, Codex's config line and the `autoCompactEnabled` setting all read it, so both runtimes follow.

Tests: the existing launch-artifact tests move to the new numbers and add a changed-setting case; the settings and config tests cover the new fields. Live chats get this only after a publish and reinstall.

## Review summary

- Shipped: 2026-12-21
- 3 commits · 15 files

### Review · drive review

- Outcome: dropped

- No findings
