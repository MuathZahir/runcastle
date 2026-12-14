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
