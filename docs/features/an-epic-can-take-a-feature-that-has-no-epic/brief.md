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
