## Purpose

The human works on a `dev` branch in one of their projects, and an epic there was cut from `main` without asking. Their words: "It needs to be explicit to the user what branch he'll work on. Maybe even make it possible to change the target branch or something. It's very important that you calculate this well".

The feature before this one makes the branch explicit when work starts. This one covers a running epic: everything it shows names the branch it really merges into, and the human can change that branch. It also rescues an epic that was cut from the wrong branch.

## Must not swallow

- The routing card, the first-time pick, the per-epic record of the branch, and quick features' branch. Those are `you-choose-the-branch-when-work-starts`; build on what it left, do not redo it.
- The "open a pull request instead of merging" option. Its code is on `epic/launch-features` and not on main. A parked follow-up covers it.
- Moving or rebuilding an epic's work. Changing the target changes where the epic merges; nothing is rebased or re-cut.

## Decided with the human

- **Changing a running epic's target:** they picked "Yes, on the epic's merge bar" (2026-12-17). The epic's merge bar names its target ("Merge to dev", "3 not on dev") and has a menu to change it. After a change, the epic's agent brings the new target branch into the epic's branch and settles any conflicts, as it already does to keep up with main. An epic cut from `main` and then pointed at `dev` carries along whatever `main` has that `dev` lacks; runcastle shows that count before the human confirms.
- **The cut:** agreed as proposed. "Merge to main", "3 not on main", "On main", the Complete card and the conflict message all name the epic's real branch. The agents' own guidance names the real branch too.

## Understood (the orchestrator's reading of the code on main, 2026-12-17; verify, and read what the first feature changed)

- Fixed "main" wording: `EpicMainBar.tsx` (status, tooltip, button, conflict text "Main has moved"), `project/EpicMerge.tsx`, `epic-actions.tsx` ("Complete epic"), the Complete card in `ProjectWorkspace.tsx`, a line in `ConversationsPage`, and a message in `services/git.ts` near `mergeEpicToMain`.
- `mergeEpicToMain` (`services/epic-branch.ts`, about line 238) resolved the target at merge time from the project's branch before the first feature; it should now read the epic's own.
- Nothing in runcastle merges the target into an epic's branch; the epic's agent does it by its skill (`packages/skills/packs/runcastle/skills/project/references/epic-branch.md`, which says "main" throughout) and by a briefing line (`launcher/artifacts.ts`, about lines 635-667).
- Other fixed fallbacks worth a look: `workers/review.ts` about line 264 (`feature.baseBranch ?? 'main'`), and the code-review skill's fallback order.
- ADR-0025 and CONTEXT.md decisions 6 and 18 say "main" for an epic's target. The orchestrator amends those, not this feature; tell the epic what wording changed.

## Open, for this feature's own grill and design

- How the merge bar shows the target and its menu, on desktop and phone, and how the confirm step shows what extra comes along.
- How the epic's agent learns of a changed target so it brings the new one in.
- What happens to the epic's features in progress when the target changes (they merge into the epic's branch, so likely nothing).
- An epic whose target branch was deleted.

## Ordering

Waits on `you-choose-the-branch-when-work-starts`, and starts by itself when that merges.

Involve me in: Designs and result
