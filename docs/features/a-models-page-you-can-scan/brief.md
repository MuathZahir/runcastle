## Purpose

The human: "fix the model page in settings. I feel like it can be simplified significantly (way too much text and very hard to scan). Also, I can't choose default efforts. There maybe some other missing features that users would like." The page has three overlapping sections, stale text about a "tickets agent" that no longer exists, no default effort, raw model ids, and a hidden rule: a model's use-case note silently decides whether a lead may give it to a worker. This feature makes the page one scannable table and makes the note's job visible, and lets the epic pick each feature's model.

## Must not swallow

- The model picker in a chat, and whether it tells the truth (`the-model-picker-tells-the-truth` shipped that). The composer keeps its per-chat model, effort and fast overrides as they are.
- How models are discovered from each runtime, beyond what the folded list shows.
- Other settings pages, except the model part of "This project".

## Decided with the human

They agreed ("Yes to all", 2026-11-23, then "Alright, do it" to the two changes below):

1. One table replaces the three sections. A row for each kind of chat: feature chat, epic chat, worker, review, drive chats. Each row has a model and an effort picker. A "Default" row on top covers anything not set. The separate "Default model" block goes.
2. Default effort per row, with the levels the model itself offers. Fast mode joins it as a toggle wherever the model supports it. The composer keeps its per-chat override.
3. The model list folds away behind one line such as "13 models available · Refresh". Add model lives inside it. Names show readably ("Opus 5.5 · 1M"), not raw ids.
4. A note is what puts a model in front of the agents. The human: "So the user can just add these notes so the agent knows when to use each." A model with a note is offered to agents (epics choosing for features, leads choosing for workers), and the note says when to use it. A model without a note is never picked by an agent; it runs only where the human set it in the table. The page states this rule in one line under the list. No checkbox: writing a note is the opt-in. The human questioned offering agents every model ("wouldn't adding a list of all available models be too much?"), which is why the note decides.
5. A runtime's error (today "Codex: failed — no Codex models cache — log in to Codex", in orange) shows only when something the human set uses that runtime. Otherwise it is one grey line inside the folded list.
6. "This project" gets the same table, where each row can be set or left to follow the global setting. Today it can only override the single default model.
7. Check for dead rows: the "Smoke" step may be a leftover of the old build system. If nothing runs it any more, the row goes. Same for any step whose name describes retired machinery (tickets, burns, rounds).
8. The human: "I was also thinking we can have the epic be able to choose the model for features too (no reason for it to only be for workers)." The epic proposes a model and effort for each feature alongside its level when it proposes a cut, from the noted models. The human sees and approves it with the cut, and can change it in the feature's chat with the model picker. A feature whose epic did not pick one uses the "feature chat" row.

The human was told two costs: a little more to read in each proposed cut, and an epic may pick too low and a feature struggles, which the human fixes by switching the model in the chat.

## Understood

- The page: `apps/web/src/components/settings/ModelsPage.tsx`, `RosterTable.tsx`, `StepTable.tsx`; step labels in `apps/web/src/lib/settings.ts`; steps are `MODEL_STEPS` in `packages/core/src/config.ts` (chat, implement, review, prepare, project, smoke). `prepare` is labelled "Drive chats".
- Notes are read today by `annotatedModels()` (`packages/server/src/services/tickets.ts`), given to leads through `get_feature_context`, and enforced for workers by `requireAnnotatedModels` (`packages/server/src/workers/service.ts`). The orchestrator's `create_feature` takes no model today; it needs one, and the epic needs the noted models in its context. The orchestrator's skill says to recommend each feature's level; the matching rule for model and effort is one short line beside it (charter: rules, not procedures). The orchestrator's skill lives in `packages/skills`.
- Effort exists per chat: `Effort` in `packages/core/src/thread.ts` (low, medium, high, max; no `xhigh`, which the levels a model reports should decide), applied through ACP `session/set_config_option` (`packages/server/src/threads/controls.ts`, `host.ts`). The config has no effort field and the launcher passes none; the existing config-option path is the likely way to apply a default to both runtimes.
- Changes to the orchestrator's and the lead's rules reach live sessions only after publish and reinstall; to try the epic's model pick, hand-start this branch's server.

## Open

- What the table shows for a row whose model offers no effort or fast mode.
- How the epic's model pick looks on the feature cards in its chat.

## Ordering

Nothing must merge before it. "New work finds its own home" changes the orchestrator's skill too (its routing rule); if both are in progress together, keep to separate lines of the skill.

Involve me in: Designs and result
