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

## Decisions

Check first: 3, 4, 5

### 1. Progress updates show as the agent's words, reasoning stays folded
**Decision:** The agent's progress updates, questions included, show in the chat as the agent's own words, in order, before the tool call they precede. Real reasoning stays folded as thinking, as today.
**Why:** The human's framing: Anthropic's documented handling, not "show thinking as normal text".

### 2. Everywhere runcastle reads what the agent said
**Decision:** Every chat (orchestrator, lead, worker) and the Markdown export, plus anything that picks up an agent's words: handback and needs-you summaries and the last words of a turn.
**Why:** From the brief, in the human's words.

### 3. Told apart by the mark Claude Code itself reads
**Decision:** A thought counts as a progress update only when the API marked its block as one. Every thinking block carries a signature, and the signature names the block's kind: "narration" for a progress update, "thinking" for reasoning. Claude Code's own terminal uses exactly this mark to show narration as text. Runcastle asks the Claude adapter to also forward each finished reply, reads the mark there, and logs which thought was an update.
**Why:** It is exact per block, so it holds whatever display mode is set, including a human who turned on thinking summaries (where updates and reasoning arrive mixed). The rule "on Opus 5.5 and later, every non-empty thought is an update" is simpler but would show reasoning summaries as words for anyone with summaries on. The mark is not in Anthropic's public docs, only in Claude Code's own code; if it ever changes, updates fold away again (today's behaviour), nothing worse.
**Decided without you.** Alternative: the model rule alone.

### 4. Old chats show their updates too, by the model they ran on
**Decision:** Chats logged before this change have no marks. There, a non-empty thought counts as an update when the turn ran on a model that returns updates as thinking (Opus 5.5, Sonnet 5.5, Fable 5 and later, Mythos 5 and later); on any other model it stays folded.
**Why:** The brief asks for old chats to show correctly. On this machine all 517 stored non-empty thoughts were updates; Claude Code hides reasoning unless thinking summaries are turned on. The cost if wrong: someone who had summaries on sees old reasoning summaries as words in old chats only.
**Decided without you.** Alternative: leave old chats folded as they are.

### 5. Codex and other runtimes keep thoughts folded
**Decision:** Only Claude chats get the mark. A Codex chat's thoughts are reasoning summaries and stay folded, as today.
**Why:** The brief: real reasoning from any setup stays folded.
**Decided without you.** Alternative: none worth weighing.

### 6. The cut-off placeholder stays folded
**Decision:** When a reply is cut off mid-work, the API can put the fixed line "This part of the response was interrupted before it finished." in an update block. That line stays folded, not shown as the agent's words.
**Why:** The agent did not write it.
**Decided without you.** Alternative: show it as words.

## Build notes

The chat stays built from the same log. The thought events stay as they are; one new event sits beside them. The Claude adapter is asked to also forward each finished reply block (Claude Code's own "assistant" messages). For each thinking block the host reads the kind its signature names, and logs which text of that thought was a progress update (or that none was). When the chat is laid out, a thought with updates becomes the agent's words at its place in the turn. Any reasoning in it stays a folded thought just above. A thought with no such record falls back on the turn's model (decision 4). Everything that reads the agent's words from the laid-out chat (every chat, Copy, the Markdown export, a branch's preface) follows by itself. The few readers that read the log directly also get the updates: the "is the agent asking" check behind the needs-you state, and a drive worker's hand-back.

Accepted quirk: with thinking summaries turned on, a reasoning summary shows as words for the few seconds it streams. It folds away once its block ends and its kind is known. With Claude Code's default (summaries off), reasoning never reaches runcastle at all.

Tests: the fold's unit tests (marked, unmarked by model, mixed, Codex, the cut-off line), the signature reader on built signatures (the review also ran it over 40 real local transcripts: all 146 non-empty blocks read as updates, all 3,314 empty ones as reasoning), and the host's raw-message path. A new "Progress updates" scenario (`.runcastle/scenarios/chat/progress-updates.ts`) seeds an Opus 5.5 chat with marked updates, a question written just before a tool call, folded reasoning, and a second turn logged the old way with no marks. The older "Words between work" scenario marks its two thoughts as reasoning, so it still shows a folded thought.

Left out: the fork point (which reply a branch starts from) and the usage-limit check keep reading text only; neither is about what the human reads.

## Review summary

- Shipped: 2026-11-23
- 7 commits · 14 files

### Review · drive review

- Outcome: dropped

- **The older "Words between work" scenario's note-to-self thoughts now show as the agent's words** (observation, low) — open
- **Not driven live: a running Claude agent's marks end to end, and the needs-you check on a question written as an update** (observation, low) — open
