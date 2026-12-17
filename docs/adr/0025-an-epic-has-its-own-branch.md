# ADR-0025: An epic has its own branch, and the human merges it to main

- **Status:** accepted (2026-11-24); in force since `an-epic-has-its-own-branch` merged on 2026-11-28.
- **Deciders:** Muath + the orchestrator, in the epic "Pre-Launch Polish"
- **Amends:** CONTEXT.md decisions 6 and 18; ADR-0023 (where a feature is cut from and merges to)
- **Amended by:** ADR-0026: "main" here means the epic's target, a branch the human chooses and can change

## Context

An epic's own commits sat on one shared side branch, `runcastle/project`, and reached
the base branch when the epic's agent process stopped, or just before a feature start
or a dry-run drive. Its features were cut from the base branch and merged straight
into it. The human could not tell what was on main, and an epic told them "Close this
chat before you push", repeating a briefing line from the terminal era. Their
reaction: "Why would the changes only land when I close the chat. This is a weird
thing to tell the user".

The orchestrator first proposed landing an epic's commits at the end of every turn.
The human rejected that as messy, since it puts unfinished work on main, and proposed
the model below: "can't we make it so that the epic has its own branch and the
features cut from that?"

## Decision

1. **Each epic has its own branch**, `epic/<slug>`, and its own folder on it. The
   epic's agent commits there. Nothing "lands": the shared side branch and the
   landing at stop time, mid-chat and at launch are removed.
2. **An epic's features are cut from the epic's branch and merge back into it.** A
   feature with no epic keeps the base branch. A feature at "Nothing" still merges
   itself, into its epic's branch.
3. **Only the human moves an epic's work to main**, with two actions. "Merge to main"
   sends what is finished and keeps the epic open. "Complete" merges what is left and
   closes the epic; it replaces Close. The epic shows how many features are not on
   main yet.
4. **The epic's agent suggests merging at a milestone, once, and never merges.**
5. **The epic's agent keeps its branch up to date with main, by its skill.** Nothing
   in runcastle merges main into an epic's branch. The agent brings main in before it
   starts a feature and before it suggests a merge, and fixes conflicts there. That is
   the only code it edits: every other code change goes to a feature.
6. **Archive replaces Delete for epics.** Archive hides an epic and keeps its branch,
   features and chat; there is no "gone for good" action, so finished work that is not
   on main cannot be lost by a click.
7. **An epic can be test-driven as a whole**, with the project drive on its branch.

## Consequences

- Main holds only what the human chose to put there; a merged feature of an epic is
  not on main until the epic is merged.
- Two epics that touch the same files meet when each merges to main. The agent of the
  later one resolves the conflict on its own branch.
- An archived epic's branch stays in git.
- At the upgrade, what sat on `runcastle/project` landed on main one last time;
  features already started kept main as their base.
- A pull-request flow per epic is now a natural next step. It is not built.
