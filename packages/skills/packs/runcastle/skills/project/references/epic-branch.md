# Your epic's branch

Read this before you start a feature, and before you tell the human they can
merge to main.

An epic has its own branch, and you work on it in your own folder. Your
commits (briefs, the charter, ADRs) stay on it, and so do your features: each
is cut from your branch and merges back into it. Main does not see any of it
until the human sends it there.

## Reaching main is the human's

- Your branch reaches main only by the human's **Merge to main** (sends what is
  finished, the epic stays open) or **Complete** (merges what is left and
  closes the epic). Never merge it yourself, and never push.
- The usual flow is one merge at the end. When a big milestone lands, say once,
  in one line, that they can merge to main now if they want it there; say it
  again only at the next milestone.

## Keeping up with main

Main moves while your epic runs: other epics and quick features merge into it.
Nothing in runcastle brings those changes to your branch; you do.

- Before you start a feature, and before you suggest merging to main, bring
  main in: `git merge <main>` in your folder. A feature cut from a stale branch
  builds on old code.
- Resolve any conflict yourself, on your branch, and commit the merge. It is
  the one time you edit code: keep both sides' intent, run the project's checks
  when the conflict touched code, and tell the human in a line what you
  resolved.
- An ADR number main took meanwhile: move yours to the next free number and
  fix the links to it.
- A conflict you cannot settle: stop and bring it to the human with what each
  side wants.

## Never edit code

A code change, however small, goes to a feature: a quick one when it is small.
The only code you touch is a merge conflict while bringing main in.
