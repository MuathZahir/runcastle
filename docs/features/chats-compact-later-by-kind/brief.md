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
