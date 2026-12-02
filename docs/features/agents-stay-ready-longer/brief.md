## Purpose

An agent's process stops after 30 idle minutes and has to start again on the next message. The audit found that 41% of the human's messages hit a stopped agent. This feature cuts that wait. It changes how agents behave and costs memory, so the human settles the details in this feature's chat before anything is built.

## Decided with the human (2026-11-30)

- What: agents answer sooner after a break. The human agreed to keep this in the backlog and settle the details before it is built ("Go for it" to a cut that said so).
- Where: the runcastle server's handling of agent processes.
- Who: the human; it must suit every runcastle user's machine, not only this 12 GB server.
- Nothing else is decided. In particular the idle time, and anything that overrides the human's own Claude Code setup, are theirs to decide.

## Understood (audit by the orchestrator's subagents, from recorded timestamps 2026-10-19 to 2026-11-30 — verify)

- First output after a message: 6.3 s median and 13 s p90 from a stopped agent (worst 136 s), against 3.9 s from a running one. Spawn plus session open is 2.2 s median, 6 s p90, in `connect()` (`packages/server/src/threads/host.ts:1488-1590`); the lost prompt cache makes the first answer slower on top.
- The idle stop is at `host.ts:298`, 30 minutes. About 36 process starts a day; 31% of restarts came within 30 minutes of the stop, 40% within 60.
- What lengthens a start (inferred): `sessionMcp` defaults to `inherit` (`packages/core/src/config.ts:256`), so every start connects the human's own tool servers (context7, mobbin, Neon, the claude.ai connectors); five plugins and about 116 personal skills load; each session has 5 hooks that each start `bun`.
- The charter says processes are lazy: "they start on a prompt and stop when idle" (locked decision 3), and that keeping a session's setup lean is the user's job (decision 4).

## Open (for the grill in this feature's chat)

- How long an idle agent should stay up, and whether that should depend on free memory or on the kind of chat. Each waiting agent holds memory.
- Whether to start an agent ahead of the message, for example when its chat is opened.
- Whether to do anything about the human's own tool servers and skills at launch, or only tell them what these cost.
- The split of the 2.2 s start between the adapter, the CLI and the tool-server connects was not measured.

## Must not swallow

- The design server's idle stop: "The Design tab shows it is loading".
- Server freezes and memory held by chat logs: "The server never freezes".

## Ordering

Backlog. Independent of the others; starts when the human says.

Involve me in: Everything

## Decisions

- **Idle time stays at 30 minutes** (human, 2026-12-02: "just keep it at 30 minutes"). Instead, look for anything that makes an agent start faster without affecting its quality; if there is nothing, end the feature.
- **Closed with no code change** (human, 2026-12-02: "Just close the feature"), after the start-time measurements below found no cut that leaves quality alone. Faster hooks were not parked.

## Build notes

Start-time measurements (2026-12-02, this 12 GB server):
- An idle agent holds ~450–500 MB (CLI + adapter + tool servers).
- Process start → running over the last 14 days: ~3 s median, barely affected by conversation length (2.9 s short, 3.4 s very long).
- Claude CLI to its init message: ~2.0 s with the human's tool servers, ~1.2 s without (`--strict-mcp-config`). The claude.ai connectors are ~0.2 s of that; `MCP_CONNECTION_NONBLOCKING` changed nothing.
- Adapter module load ~0.4–0.5 s. Each runcastle bun hook ~40–80 ms (an HTTP hook would be ~3 ms).
- Unmeasured: ~0.8 s of runcastle's own launch work and the ACP session open.

## Review summary

- Shipped: 2026-12-02
- 4 commits · 1 files

- No review ran
