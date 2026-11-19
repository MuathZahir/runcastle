## Purpose

The model picker in a chat's message box can show a model that is not the one answering. The human saw an orchestrator chat in their helix project show "Opus 5.5" in the picker while the chat's own Claude Code transcript stamped all recent replies as `claude-fable-5-2` (2,106 Fable replies, 341 earlier Opus ones). The human's words: "The selector should ALWAYS be accurate. Regardless of if I leave the app, leave the chat, etc." A picker they cannot trust also casts doubt on every feature and worker chat's label.

## Decided with the human

- **What:** the model picker always shows the model actually answering.
- **Where:** the model picker in every chat: epics, feature leads, workers.
- **Who:** the human.
- **When the picker and the agent disagree, the agent's own report wins.** The picker shows what the agent says it runs on, so it cannot drift. When a model the human picked did not take, the chat says so in one line, instead of the picker quietly showing the pick. (The human said yes to this over the alternative of forcing the agent back onto the pick.)
- It holds after leaving the chat, leaving the app, a server restart, an idle stop and reopen.
- Planned automatically; anything that changes what the human sees still comes back for their yes.

## Understood (orchestrator's reading, not settled)

The picker shows the last `model` entry in the chat's log (`thread.jsonl`). Runcastle writes one only at process start, on a pick, and on the adapter's `config_option_update` (`packages/server/src/threads/host.ts` setConfig/start around lines 900–1345, `acp-map.ts` modelEvent). A model change any other way — a reopen or resume landing on another model, Claude Code switching on its own, a pick in the effort/fast path — never reaches the log. Unconfirmed: the helix chat lives on another machine, so the lead must reproduce it first. The model each reply was actually answered by is in the Claude Code transcript, and may be in the ACP stream too.

## Must not swallow

Reworking the model list, Settings → Models, or model discovery. Only the truth of what the picker shows, and the one-line notice when a pick did not take.

## Open

- How to learn the real model reliably (per-reply from the agent, the transcript, the adapter) for both Claude and Codex runtimes.
- Effort and fast mode can drift the same way (the screenshot showed effort Medium); include them if the same fix covers them.

## Ordering

Nothing before it; nothing waits on it.

Planning mode: automatic
