# The agent's progress updates stay in view

## Purpose

For weeks, words an agent writes between tool calls have vanished from runcastle's chat. That includes questions written just before `wait_for_you`. The human sees a "needs you" flag, one "Ran 5 commands, read 1 file, used 1 tool" fold, and a closing line like "Waiting for your answer on both picks." The question itself is folded away.

The orchestrator found the cause on 2026-11-23. It is a documented Claude API change, not a runcastle display bug. Since Claude Opus 5.5 (also Fable 5.1 and Sonnet 5.5), narration the model writes between tool calls comes back as a **progress-update `thinking` block**, at most one before each tool call, not as `text`. Anthropic's Opus 5.5 migration guide ("Text between tool calls is returned in thinking blocks", platform.claude.com/docs/en/models/opus-5-5/migration-guide) says to read those blocks and "render each non-empty `thinking` block ahead of the `tool_use` block it precedes". The `display: "updates"` mode (beta header `thinking-display-updates-2026-08-18`) returns the updates while real reasoning stays hidden. `"summarized"` returns both, mixed.

Evidence the orchestrator gathered:
- Claude Code's own transcript (`~/.claude/projects/*/*.jsonl`) stores these lines as `thinking` blocks. Each message has the same shape: an empty thinking block (hidden reasoning), then a non-empty one (the update), then `tool_use`, with no `text` block. The ACP adapter passes them on as `agent_thought_chunk`. Runcastle stores them as `thought` events (`packages/server/src/threads/acp-map.ts`) and folds them in with the work (`foldThread` in `packages/core/src/thread.ts`, `Thought`/`WorkBlock` in `apps/web/src/components/chat/thread/Work.tsx`).
- It is not runcastle-specific. Plain Claude Code sessions on this machine show the same rate, about 8% of Opus 5.5 messages.
- On this machine, every non-empty thought runcastle stored in the last two weeks (517 of them) is a short, user-facing update under 600 characters. None is real reasoning.
- The reply text after the last tool call still comes back as `text`, which is why "write the question last" has worked as a workaround.

## Must not swallow

- Do not show the model's real reasoning as chat text. Only progress updates count as the agent's words. If a setup returns real reasoning (summarized display, older models, Codex), it stays folded as thinking, as today.
- No rule or skill changes asking agents to write differently. The fix is in how runcastle reads and shows what the API returns.
- No redesign of the work fold itself.

## Decided with the human

- The human rejected simply "show thinking as normal text": "We're brushing it under the carpet like that… There's another issue there. We're not the first people creating assistants." They agreed to the fix once it was framed as Anthropic's documented handling: show **progress updates** as the agent's words, keep reasoning hidden.
- What they get: the agent's progress updates, questions included, show in the chat as the agent's own words, in order, before the tool call they precede.
- Where: everywhere runcastle reads "what the agent said". That means every chat (orchestrator, lead, worker) and the Markdown export, plus anything that picks up an agent's words, such as handback and needs-you summaries and the last words of a turn.
- Who: the human reading any runcastle chat.
- Level: Result only.

## Understood

- Runcastle maps the adapter's events faithfully. The gap is that a progress update and real reasoning both arrive as thoughts.
- Old chats already stored these updates as `thought` events. Ideally they show correctly too, not just new ones.

## Open (for this feature's own grill)

- How to tell an update from reasoning reliably. Options include Claude Code's or the ACP adapter's thinking-display setting (does runcastle's launch, or Claude Code 2.1.x, already ask for `"updates"`?), the model, or what the adapter marks. Check the current Claude Code and adapter docs (Context7) rather than memory.
- What to do for stored chats whose model or display mode can't be told apart.

## Ordering

Nothing must merge first, and nothing waits on it.

Involve me in: Result only
