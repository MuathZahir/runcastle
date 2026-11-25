## Purpose

The human: "fix the model page in settings. I feel like it can be simplified significantly (way too much text and very hard to scan). Also, I can't choose default efforts. There maybe some other missing features that users would like." The page has three overlapping sections, stale text about a "tickets agent" that no longer exists, no default effort, raw model ids, and a hidden rule: a model's use-case note silently decides whether a lead may give it to a worker. This feature makes the page one scannable table and makes the note's job visible, and lets the epic pick each feature's model.

## Must not swallow

- The model picker in a chat, and whether it tells the truth (`the-model-picker-tells-the-truth` shipped that). The composer keeps its per-chat model, effort and fast overrides as they are.
- How models are discovered from each runtime, beyond the line under the table.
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

## Decisions

Check first: 9, 12, 13, 17, 18, 19

### 1. One table replaces the three sections
**Decision:** A row for each kind of chat (feature chat, epic chat, worker, review, drive chats), each with a model and an effort picker, under a "Default" row that covers anything not set. The separate "Default model" block goes.
**Why:** The page had three overlapping sections and was hard to scan.

### 2. Default effort and fast mode per row
**Decision:** Each row sets a default effort, from the levels the model itself offers, and fast mode as a toggle wherever the model supports it. The composer keeps its per-chat override.
**Why:** Default effort could not be set anywhere.

### 3. One table, nothing folded
**Decision:** The models agents choose from are rows of the same table, under the kinds of work: each model on the left, its note across the row, an always-open last row to offer another. The other models this machine has live only in the model pickers. Where they come from is one quiet line under the table: each runtime's count, Refresh, Add by id, and models added by hand. Names show readably ("Opus 5.5 · 1M"), not raw ids.
**Why:** The human, seeing the first design: "I don't like the split between the models table at the top and the one at the bottom… Most people wouldn't realize they have to expand the bottom section to write notes." This replaces the folded list they first agreed.

### 4. A note is what puts a model in front of the agents
**Decision:** A model with a note is offered to agents (epics choosing for features, leads choosing for workers), and the note says when to use it. A model without a note is never picked by an agent; it runs only where the human set it in the table. One line under the list states this. No checkbox: writing a note is the opt-in.
**Why:** The human: "So the user can just add these notes so the agent knows when to use each." Offering every model would be too much.

### 5. Runtime errors only where they matter
**Decision:** A runtime's error shows in orange only when something the human set uses that runtime. Otherwise it is one grey line under the table.
**Why:** Today a Codex login error shouts on a page that uses no Codex model.

### 6. "This project" gets the same table
**Decision:** Each row can be set for the project or left to follow the global setting.
**Why:** Today a project can only override the single default model.

### 7. Dead rows go
**Decision:** Rows for steps nothing runs go, and so does wording about retired machinery (tickets, burns, rounds).
**Why:** The human asked to check for leftovers such as "Smoke".

### 8. The epic picks each feature's model
**Decision:** The epic proposes a model and effort for each feature beside its level when it proposes a cut, from the noted models. The human approves it with the cut and can change it in the feature's chat with the model picker. A feature whose epic picked none uses the "Feature chat" row.
**Why:** The human: "no reason for it to only be for workers". They accepted the costs: a little more to read per cut, and an epic may pick too low.

### 9. Which chats each row runs
**Decision:** Feature chat runs feature leads and their side chats. Epic chat runs epics. Worker runs the workers a lead starts, unless the lead picks a noted model for one. Review runs review workers. Drive chats runs drive workers, scenario setup and drive fixes. "Smoke" and "Implement" go: nothing launches either today. The Worker row starts as whatever Feature chat was set to, so no worker changes model on the day this ships.
**Why:** Today workers silently run on the feature chat's model and the "Implement" row does nothing. Chosen over keeping workers on the Feature chat row with no Worker row of their own.
**Decided without you.**

### 10. An unset cell shows what it follows
**Decision:** Model, effort and fast mode each follow the Default row on their own until set. An unset cell shows the value it follows in grey ("Default · Opus 5.5"); a set one shows in full with a reset button on hover. The fast switch shows the value the row ends up with, set or followed. If the effort it follows is one the row's model does not offer, the model's own default level is used.
**Why:** A reader sees what will actually run without reading the Default row. Chosen over setting a row's model, effort and fast mode as one bundle.
**Decided without you.**

### 11. A model with no effort or fast mode
**Decision:** Its effort cell shows a grey dash, with a tooltip "This model has no effort levels". Its fast cell is empty. The Default row's effort starts at "Model's default".
**Why:** The brief left this open. A dash keeps the columns lined up; an empty select would look broken.
**Decided without you.**

### 12. Fast mode shows only for models known to have it
**Decision:** The fast toggle appears on a row only when runcastle knows that model has fast mode: from a chat that ran it, or from a short built-in list of models known to offer it. Elsewhere the cell stays empty.
**Why:** Runcastle learns a model's levels from its chats; before any chat runs a model, a toggle could promise something the model will refuse. Chosen over showing the toggle everywhere and ignoring it where unsupported.
**Decided without you.**

### 13. Which setting wins in a project
**Decision:** The project's own row wins, then the project's Default row, then the global row, then the global Default. So a project that sets only its Default runs everything on it, as today. The project table shows each row's resulting value in grey, so nothing is hidden.
**Why:** It keeps today's meaning of a project's model. Chosen over letting a global row (say Review = Opus) beat the project's Default.
**Decided without you.**

### 14. Offering a model to agents
**Decision:** The last row picks a model and takes a note; both together offer it. Emptying a note, or the row's remove button, takes the model back. "New" and "Retires …" show beside a model's name in the pickers. Models added by hand show as removable chips in the line under the table. Removing a model a row uses is refused, naming the row.
**Why:** It follows decision 3: notes are visible and typed where you see them.
**Decided without you.**

### 15. The model picker in a row
**Decision:** Readable names grouped by runtime. A noted model shows its note in grey beside its name.
**Why:** The note is the reason to pick it.
**Decided without you.**

### 16. Effort levels come from the model
**Decision:** The effort picker lists the levels the model reports, including "Extra high" where a model offers it.
**Why:** The brief says the model's own levels decide; today runcastle drops `xhigh`.
**Decided without you.**

### 17. The epic's pick on the feature cards
**Decision:** In the epic's chat, each created feature's row shows its model and effort as quiet text beside "Involve me in", for example "Opus 5.5 · High". It is not a control: the human changes it in the feature's chat with the model picker, which starts on the epic's pick.
**Why:** The brief left this open and says the change happens in the feature's chat. Chosen over a dropdown on the card, which would be a second place to change it.
**Decided without you.**

### 18. Default effort and fast mode reach every kind of chat
**Decision:** When any chat or worker starts (feature, epic, worker, review, drive), runcastle applies its row's effort and fast mode. A pick in the composer wins after that, for that chat only.
**Why:** Today only a hand-picked effort ever reaches a chat; workers and epics always run on the model's own default.
**Decided without you.**

### 19. Rows named for the work
**Decision:** Rows say what the work is, with the app's own word in the description: Planning ("Epics, which turn your requests into features"), Running a feature ("The agent you talk with in each feature's chat"), Building parts ("Workers a feature's agent starts for parts of it"), Reviewing ("Checks a feature before you try it"), Test drives ("Gets the app ready for you to try it"). The first column is headed "Work".
**Why:** The human: "the names of the chats can be confusing… They'll see things like 'Feature chat', 'Epic chat'… They wouldn't understand what any of these mean." Chosen over role names (Planner, Feature agent, Helpers, Reviewer).
**Decided without you.**

### 20. A project changes the notes too
**Decision:** "This project" shows the models agents choose from under its table. Each global note shows in grey ("Global · Use for…") until the project writes its own. The project can reword a note, stop offering a model here ("Not offered in this project"), or offer a model only here. A reset button goes back to the global note. Agents in that project choose from the result.
**Why:** The human asked: "Why can't I change the notes for models per project?" Notes were global only because the first design kept the project page to the kinds of work.

## Build notes

The table and the offered models are designed as components with no data of their own (`ModelTable`; `OfferedRows` rendered inside it, and `ModelSources` under it), shown on two design pages (`preview/models-page.html`, `preview/project-models.html`). The build wires them to real data and never restyles them; the pages' states are the states the real screens must reach. The old roster table, step table and "Default model" row are deleted.

Settings: the step keys become feature chat, epic chat, worker, review and drive chats. "Implement" becomes the worker row and "Smoke" goes, with a one-time upgrade that copies the feature chat's model to the worker row. The Default row and each kind of chat gain an effort and a fast-mode setting. A project stores the same table as its own overrides, absorbing today's single project model, plus its own notes: reworded, hidden, or project-only; the noted models an agent gets (`annotatedModels`, the epic's list) come from the global notes with the project's changes applied. One resolver in core returns model, effort and fast for a kind of chat in a project, in the order of decision 13. Everything that starts a chat or worker uses it and applies effort and fast through the existing config-option path, where a human's pick in the composer still wins. The effort type widens to the levels models report, `xhigh` included. Readable names come from the server's existing id-to-name helper, moved to core so the web can use it.

The epic's pick: features gain a model and an effort. `create_feature` takes them and accepts only noted models. The epic's context lists the noted models. The feature chat launches on the feature's pick before the Feature chat row, and its picker starts there. The features card shows the pick beside "Involve me in". The orchestrator skill gains one line beside its level rule, kept separate from the routing line "New work finds its own home" edits.

Tests sit at the resolver (precedence, inheritance, a model without the inherited effort), the settings router (writes and the upgrade), `create_feature` (unnoted model refused), and the components at the web's component-test tier. Left out: the composer's picker and model discovery, except the line under the table.

Workers once the designs are approved: "Models settings" (on its own, Opus: config, resolver, launch defaults, both settings pages) and "Epic picks the model" (on its own, Sonnet: the feature columns, `create_feature`, the epic's context, the launch pick, the card text and the skill line). Then one review, driving the settings pages.

## Review summary

- Shipped: 2026-11-24
- 17 commits · 75 files

### Review · drive review

- Outcome: dropped

- **This project names the wrong source for a followed effort: "Project default · Low" when Low comes from the global row** (defect, low) — fixed: debfd1a7: a followed effort now names its own source (Project default only when the project's Default sets an effort), separately from the model's. Tested in model-table-data.test.ts.
- **Two different models both read "Haiku 4.5" in every model picker on the Models page** (defect, low) — fixed: debfd1a7: when two models' names collide, the dated snapshot shows its date ("Haiku 4.5 · 2025-10-01"); any still alike show their id. Tested in model-settings.test.ts.
