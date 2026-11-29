## Purpose

An epic can only start, edit and follow features it created. A feature made with New feature, or a draft parked by a lead, belongs to no epic, and every epic tool refuses it. On 2026-11-29 the human asked the epic "Pre-Launch Polish" to run six such drafts; it had to recreate each one with a copied brief, leaving six originals for the human to archive.

## The human's words (2026-11-29)

"Why can't you take features? I feel like this is something that should be there? Do we add it?"

## Decided with the human

The outcome: an epic can take a feature that has no epic. The rules below are the epic's recommendation, which the human has not gone through one by one. They are at "Result only", so list each in the review package as decided without them.

- **Only a feature with no epic can be taken.** One that belongs to another epic is refused as today, with a link to it; moving work between epics stays the human's own act.
- **Only when the human asks.** A rule in the orchestrator's skill: take a feature when the human says to, naming it or clearly meaning it, never on the epic's own idea.
- **A draft that is taken becomes the epic's in full**: it is cut from the epic's branch when it starts (ADR-0025), the epic may edit its brief, set what it waits on, and start it.
- **A feature already started that is taken keeps its base branch** and merges where it was going; the epic follows it and hears of its merge. Do not move a live branch.
- The human can also do it by hand: a feature with no epic offers "Move to an epic" where its other actions are. Check first whether "New work finds its own home" already built this (its review mentions "a lead's parked draft joining its epic"); reuse it, and give the epic's tool the same code path.
- Emits an event, like every change.

## Must not swallow

- Taking a feature out of an epic, or moving one between epics.
- Routing of new work.

## Understood

- CONTEXT.md decision 18 says a feature is the human's and nothing is locked to an epic; this keeps that. Tell the epic when it merges so the decision's text can say an epic may take a feature with no epic.
- Changes to skills reach live sessions only after the human publishes and reinstalls.

Involve me in: Result only

## Decisions

Check first: 7, 8, 9

### 1. Only a feature with no epic can be taken
**Decision:** An epic may take a feature only when it belongs to no epic. One that belongs to another epic is refused as today, with a link to it; moving work between epics stays the human's own act.
**Why:** From the brief.

### 2. Only when the human asks
**Decision:** The orchestrator's skill says to take a feature only when the human says to, naming it or clearly meaning it, never on the epic's own idea.
**Why:** From the brief.

### 3. A taken draft becomes the epic's in full
**Decision:** A draft that is taken is cut from the epic's branch when it starts; the epic may edit its brief, set what it waits on, and start it.
**Why:** From the brief.

### 4. A taken started feature keeps its base branch
**Decision:** A feature already started keeps its base branch and merges where it was going; the epic follows it (messages its lead, merges it when asked) and hears of its merge. Its live branch is never moved.
**Why:** From the brief.

### 5. The human can move one by hand
**Decision:** A feature with no epic offers "Move to an epic" in its "⋯" menu, on the feature page and on its rows in the sidebar and All features. The epic's tool and this menu item go through one server function. "New work finds its own home" built nothing to reuse here: it only sets the epic when a lead parks a new draft.
**Why:** From the brief, which asked to reuse that feature's work if it existed.

### 6. Every take emits an event
**Decision:** Each take, by the epic or by hand, emits one event on the feature's timeline saying which epic it joined.
**Why:** From the brief.

### 7. The menu item opens a list of open epics
**Decision:** "Move to an epic" opens a second list beside the menu with the project's open epics, each with its icon and name, newest first, the same set the routing card offers. With no open epic it is shown greyed, saying there is none. Picking one moves the feature at once, with no confirm step, and a short message names the epic.
**Why:** It is quick to undo the effect of (nothing about the feature changes but its epic) and the menu already uses this kind of second list for "Involve me in". The alternative was a dialog with a picker and a Move button.
**Decided without you.**

### 8. Shipped and archived features cannot be taken
**Decision:** Only a draft or a feature in progress can be taken or moved. A merged or archived one is refused and is not offered "Move to an epic".
**Why:** There is nothing left for an epic to start or follow. The alternative was letting a merged feature join an epic's history.
**Decided without you.**

### 9. A move by hand does not wake the epic
**Decision:** When the human moves a feature by hand, the epic is not sent a message. It sees the feature as its own the next time it reads the project, and it hears of the merge as with any of its features.
**Why:** Waking the epic costs an agent turn for news the human made themselves. The alternative was a line in the epic's chat saying the feature joined.
**Decided without you.**

### 10. A refusal tells the epic it can take the feature
**Decision:** When an epic tries to act on a feature with no epic, the refusal now says it can take the feature first if the human asked it to run it.
**Why:** That is how the epic finds the new tool at the moment it needs it. The alternative was a skill line only.
**Decided without you.**

## Build notes

One server function makes an open epic of the same project the feature's epic: it checks the feature has no epic and is a draft or in progress, sets the feature's epic, and emits `feature.epic_joined` with who did it. Nothing else changes: a draft already starts from its epic's branch, and the merge news, the "this epic's" marks and every epic action already follow the feature's epic. The epic's new tool, `take_feature`, and a new `feature.moveToEpic` call for the web both go through it; the tool also adds a "Taken into this chat" row to the epic's chat, reusing the action word older logs still carry.

The web adds a `submenu` kind of item to the shared "⋯" menu component, and one hook that lists the open epics the same way the routing card does, so the feature page and the row menus share it.

Tests: server tests on the service and the MCP tool (refusals, draft then start from the epic branch, started feature keeps its base), a web test on the menu item, and the skill's size test. SKILL.md is at its 7,000-byte budget: rule 1 gained one sentence on `take_feature`, and rules 3, 13 and 14 were worded tighter, with the same meaning, to pay for it.

Left out: taking a feature out of an epic, moving one between epics, routing of new work (the brief's "must not swallow"). CONTEXT.md decision 18's text is the orchestrator's to amend after merge.

## Review summary

- Shipped: 2026-11-29
- 7 commits · 21 files

### Review · drive review

- Outcome: dropped

- **The epic's own take_feature tool was not driven live; only the human's "Move to an epic" was** (observation, medium) — open
- **With no open epic, the greyed "Move to an epic" says why only in a hover tooltip** (observation, low) — open
- **To stay in the orchestrator skill's size budget, rules 3, 13 and 14 were reworded, not rule 1** (observation, low) — open
