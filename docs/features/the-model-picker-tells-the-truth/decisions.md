# Decisions — The model picker tells the truth

Planned without the human (a headless planning run, 2026-11-19). Decisions 1–3
come from the brief and are the human's; every decision marked **Assumed.** is
the planner's own call until the human confirms it.

Check first: 4, 5, 6, 7, 8

## 1. The picker always shows the model actually answering, in every chat
**Decision:** The model picker in every chat's message box (epics, feature leads, workers) always shows the model that is actually answering. It is for the human.
**Why:** The human saw an orchestrator chat show "Opus 5.5" while every recent reply came from Fable 5.2: "The selector should ALWAYS be accurate. Regardless of if I leave the app, leave the chat, etc."

## 2. The agent's own report wins, and a pick that did not take is said in one line
**Decision:** When the picker and the agent disagree, the picker shows what the agent says it runs on. When a model the human picked did not take, the chat says so in one line instead of the picker quietly showing the pick.
**Why:** The picker can then never drift from the agent. Chosen by the human over forcing the agent back onto the pick.

## 3. It holds across leaving and restarts
**Decision:** The picker stays accurate after leaving the chat, leaving the app, a server restart, and an idle stop and reopen.
**Why:** The brief's own words; those are the moments the picker drifts today.

## 4. "Actually answering" means the model stamped on the agent's latest reply
**Decision:** The truth is the model the agent's own replies come from (the main agent, not its subagents). As soon as a reply comes from a model other than the one the picker shows, the picker switches to it. Between a (re)start and the first reply, the picker shows what the agent reports at start, as today. The model named under each reply is that reply's real model too.
**Why:** The Claude agent already reports, with every reply, the model that reply came from; it is the one signal that cannot drift, and the picker and reply labels then read the same truth. Chosen over trusting only the agent's start-up claim, which is what drifts today.
**Assumed.** Alternative: leave the labels under past replies as they are and fix only the picker.

## 5. A model change nobody picked shows the "Now on …" divider
**Decision:** When the agent ends up on another model without a pick (a reopen, a resume, the agent switching on its own), the chat shows the existing "Now on Fable 5.2" divider line at that point and the picker follows.
**Why:** It reuses the divider the chat already draws when a model changes, so the human can see when and where it happened.
**Assumed.** Alternative: the picker updates silently, with no line in the chat.

## 6. One notice per pick that did not take
**Decision:** When the human picks a model and the agent either refuses the switch or its next reply still comes from another model, the chat shows one line, once for that pick: "You picked Opus 5.5, but the agent is still answering on Fable 5.2." A refused switch adds the agent's reason when it gives one. The picker shows the model actually answering. Today a refused switch fails silently.
**Why:** The human asked for one line saying so; once per pick keeps the chat calm while the agent keeps running on the other model.
**Assumed.** Alternative: a warning mark on the picker itself instead of a line in the chat.

## 7. Fast mode is covered; effort shows the agent's own setting
**Decision:** Fast mode follows the agent's report the same way, including the notice when a fast-mode pick does not take (the Claude agent reports when it turns fast mode off and why). Effort shows the effort the agent reports as its setting; no agent reports which effort a reply ran with, so effort gets no per-reply check.
**Why:** The brief asks to include them if the same fix covers them. Fast mode is reported by the agent; effort is not, so it is as truthful as the agent lets it be.
**Assumed.** Alternative: leave effort and fast mode out of this feature entirely.

## 8. Codex chats follow Codex's own switch reports
**Decision:** Codex does not stamp replies with a model. A Codex chat's picker shows the model Codex reports it is set to, and switches when Codex reports it rerouted to another model (it sends a "Model rerouted from X to Y" notice today).
**Why:** It is the only report Codex gives. Reading Codex's own session files for each reply's model is more work for a case not yet seen.
**Assumed.** Alternative: read each reply's model from Codex's session files on disk.

## 9. Past chats correct themselves on their next reply
**Decision:** Nothing is rewritten in old chats. A chat showing the wrong model today corrects itself with its next reply after this ships.
**Why:** Backfilling from the agent's own transcript files touches every old chat for a mismatch that fixes itself on one message.
**Assumed.** Alternative: correct every open chat from its transcript when the server starts.
