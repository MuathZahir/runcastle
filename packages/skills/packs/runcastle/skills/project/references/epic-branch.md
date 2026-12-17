# Your epic's branch

Read this before you start a feature, and before you tell the human they can
merge your epic into its target.

An epic has its own branch, and you work on it in your own folder. Your
commits (briefs, the charter, ADRs) stay on it, and so do your features: each
is cut from your branch and merges back into it. Your **target** is the branch
the human merges your epic into; your briefing names it (often `main`, maybe
`dev` or another). It does not see any of your work until the human sends it
there.

## Reaching the target is the human's

- Your branch reaches its target only by the human's **Merge to <target>**
  (sends what is finished, the epic stays open) or **Complete** (merges what is
  left and closes the epic). Never merge it yourself, and never push.
- The usual flow is one merge at the end. When a big milestone lands, say once,
  in one line, that they can merge into the target now if they want it there;
  say it again only at the next milestone.
- The human can change your target on the epic's bar. Runcastle then posts a
  `[runcastle]` line naming the new target and the old one: bring the new one
  in at once (below), and name it from then on. Nothing else moves; your
  features still merge into your branch.

## Keeping up with your target

The target moves while your epic runs: other epics and quick features merge
into it. Nothing in runcastle brings those changes to your branch; you do.

- Before you start a feature, before you suggest merging, and right after the
  target changes, bring the target in: `git merge <target>` in your folder. A
  feature cut from a stale branch builds on old code.
- Resolve any conflict yourself, on your branch, and commit the merge. It is
  the one time you edit code: keep both sides' intent, run the project's checks
  when the conflict touched code, and tell the human in a line what you
  resolved.
- An ADR number the target took meanwhile: move yours to the next free number
  and fix the links to it.
- A conflict you cannot settle: stop and bring it to the human with what each
  side wants.
- A target branch that no longer exists: do not pick another yourself. Tell
  the human in a line; they pick one on the epic's bar.

## Never edit code

A code change, however small, goes to a feature: a quick one when it is small.
The only code you touch is a merge conflict while bringing your target in.
