## Purpose

The human finds that an agent often cannot change things it should be able to. Their words: "There are many things that I feel like the agent should be able to change. For example, it can't change the involvement level, model, etc.. of draft features."

Today an epic's agent (the orchestrator session of an epic) sets a feature's level, model and effort only when it creates the feature (`create_feature`). After that it can only append to the draft's brief (`add_to_brief`) and set what it waits on (`set_feature_dependencies`). This feature gives the epic's agent the missing abilities on its own features, so the human can say "make that one Result only" or "rename that draft" in the epic's chat and have it done.

## Decided with the human

The human agreed to all of this in the epic's chat on 2026-12-14.

**What:** four groups of new abilities.

1. **Edit a draft.** Change a parked draft's "Involve me in" level, model, effort, title and one-liner, and rewrite its whole brief (today only appending is possible).
2. **Set the level for the whole epic**, as the human's "Set all to…" does.
3. **Archive and unarchive** its own drafts.
4. **Add and dismiss project notes** (today it can only list, rewrite and triage them).

**Who:** the epic's agent only, and only on its own epic's features (the same ownership check its other tools use, `mayAct` in `packages/server/src/services/epic-acts.ts`). A feature's lead gets none of these: a lead should not change its own level.

**Level of a started feature:** the human chose "Drafts only, started when I ask". The agent changes a level freely on drafts. On a feature that has already started, it changes the level only when the human asked for it in the chat. This applies to the whole-epic "set all" too: on its own judgement it covers drafts only.

**Where:** agent tools and the rules the epic's agent reads. No new screen.

## Must not swallow

- Anything the charter or an ADR keeps with the human: merging an epic to main, Complete, approving designs, moving a feature between epics, stopping a feature, editing a started feature's brief.
- Deleting a feature (cannot be undone) and project settings or the model list (the human's own setup).
- New abilities for leads or workers.
- New edit controls in the web app for the human. The app has no edit for a draft's model, effort, title or one-liner today; that stays a separate idea.

## Understood

From a read of the code (not settled with the human, check it):

- The human's level changes go through `feature.setInvolvement` and `feature.setEpicInvolvement` in `packages/server/src/trpc/routers/feature.ts`; archive and unarchive through `feature.archive` and `feature.unarchive`; notes through `projectNotes.add` and `dismiss`. The services behind them can likely be reused.
- Nothing, for human or agent, edits a draft's title, one-liner, model or effort after creation, so those need new service functions. The slug and branch derive from the title at creation; decide what a rename does to them (keeping the slug is the simple path).
- `create_feature` refuses a model that is not in the project's noted models; an edit should refuse the same way.
- Every mutation must emit an event so the UI updates (CLAUDE.md).
- A shipped feature, "Level changes reach the lead", tells a lead when the human changes its level. A change by the epic's agent on a started feature should reach the lead the same way.
- The orchestrator's skill (`packages/skills`, the project skill's rule 1) and the charter's decision 18 list what an epic may do. Both need the new abilities named. The charter is the epic's to write: tell the epic what the line should say rather than editing `CONTEXT.md`.

## Open

- How the "started only when the human asks" rule is held: by the tool's description and the skill's rule (the project's "rules, not procedures" principle points here), or by a refusal in the tool.
- Whether a rewrite of the brief replaces `add_to_brief` or sits beside it.
- Tool names and whether the draft edits are one tool or several. Fewer tools is better: every session pays for each description.

## Ordering

Nothing must merge before it. Nothing waits on it.

Involve me in: Result only

## Decisions

Check first: 2, 5

### 1. What, who and where
**Decision:** An epic's agent can edit its own drafts (level, model, effort, title, one-liner, whole brief), set the level for the whole epic, archive and unarchive its own drafts, and add and dismiss project notes. Only the epic's agent, only its own features, through agent tools and the rules it reads. No new screen.
**Why:** the human agreed to all of it in the epic's chat on 2026-12-14, with "Drafts only, started when I ask" for levels.

### 2. The agent must state that you asked before it touches a started feature's level
**Decision:** On a started feature the level tool refuses unless the agent passes a mark saying the human asked. The same mark decides "set all": without it, drafts only; with it, started features too.
**Why:** "set all" needs a way to say which of the two is meant anyway, and a refusal is harder to forget than a sentence in the rules. It is still the agent's word: runcastle cannot check the chat. Chosen over a rule in the skill alone.
**Decided without you.**

### 3. A renamed draft keeps its address
**Decision:** A rename changes the title everywhere it shows; the link and the branch name stay as they were at creation.
**Why:** links already given and features waiting on it keep working. Chosen over deriving a new address from the new title.
**Decided without you.**

### 4. Adding to a brief stays beside rewriting it
**Decision:** The agent can still add a dated section to a draft's brief, and can now also replace the whole brief.
**Why:** an addition keeps what was there and when it was said; a rewrite is for a brief that is wrong. Chosen over one tool that only rewrites.
**Decided without you.**

### 5. A draft can be archived, and comes back to the backlog
**Decision:** Runcastle refused to archive any draft until now; that refusal goes. An unarchived draft returns to the backlog, never as a started feature, and no longer marked up next. The app's own menu for a draft still offers only Delete.
**Why:** archiving drafts was agreed, and it could not work with the old refusal. Dropping "up next" means nothing starts by itself on being brought back. Chosen over remembering the mark. An Archive item in the app's menu is a new control for the human, which the brief keeps out.
**Decided without you.**

## Build notes

Four new orchestrator tools, beside the existing ones: `edit_draft` (title, one-liner, brief, model, effort), `set_involvement` (one feature, or the whole epic when no slug is given), `archive_draft` (and back), `add_project_note`. Dismissing goes through `triage_project_note` with the outcome `dismissed`, which then does what the human's Dismiss does. All ownership goes through the one rule in `epic-acts.ts`.

A draft is told from a started feature, once archived, by having no base branch: one is set only when the branch is cut. An "Involve me in: …" line runcastle wrote into a draft's brief follows a level change, so the brief never contradicts the level. A started feature's lead hears a level change the same way as today, worded as the human's through the epic's chat. The chat's features card gains words for the new actions.

An archived draft's page is the draft's own, with Unarchive as its one step: no Merge, no chat box.

Tested at the tool functions against a real database, as the other acting tools are.

Left out: everything under "Must not swallow".

**For the epic to put in charter decision 18** (only it writes `CONTEXT.md`): after "edits a brief before it starts", say "changes its own drafts (title, one-liner, brief, level, model, effort), archives and unarchives them, changes a started feature's level only when the human asks, adds and dismisses project notes".

## Review summary

- Shipped: 2026-12-14
- 5 commits · 26 files

### Review · drive review

- Outcome: handed-back

- **An archived draft's page offers Merge and a chat box, though it never started and both are refused** (defect, low) — fixed: Fixed in f3569774: an archived draft keeps the draft's page, with no Merge and no chat box, and Unarchive as its one step.
- **The actions menu on an archived feature's page lists Unarchive twice** (observation, low) — open
