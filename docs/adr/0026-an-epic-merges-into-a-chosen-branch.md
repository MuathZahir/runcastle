# ADR-0026: A project has a chosen branch for new work, and an epic merges into its own target

- **Status:** accepted (2026-12-17); the choice at the start is in force since
  `you-choose-the-branch-when-work-starts` merged into the epic on 2026-12-17, and the
  target on a running epic since `an-epic-names-its-real-target-and-you-can-change-it` merged the same day.
- **Deciders:** Muath + the orchestrator, in the epic "Base Branch Choice"
- **Amends:** ADR-0025 (where it says "main"); CONTEXT.md decisions 6 and 18
- **Amended by:** ADR-0027: the routing card is gone; the branch is picked in the orchestrator's
  chat or its top bar

## Context

ADR-0025 spoke of "main" as where an epic is cut from and merges to. In the code that
was one branch per project, guessed when nobody had set it: the remote's default, then
a local `main`, then `master`. The human opened a project where they work on `dev`, and
an epic was cut from `main` without a word. Their reaction: "it didn't ask me for which
branch I want to branch from in the router chat.. This is annoying. It needs to be
explicit to the user what branch he'll work on. Maybe even make it possible to change
the target branch".

The choice existed, but out of sight: a menu on an empty New chat that turned into plain
text after the first message, and a settings field with stale help text. Every label
said "main" whatever the real branch was. A quick feature followed a different rule, the
branch the human's checkout happened to be on. An epic's target was looked up again at
merge time, so changing the project's branch redirected epics already running.

## Decision

1. **A project has one remembered branch for new work.** Epics and quick features start
   from it and merge back to it. The routing card names it beside the accept button,
   with a menu to change it; a change there is saved when the card is accepted and
   becomes the project's branch. One branch per card.
2. **Runcastle never guesses it silently.** With no branch remembered there are two
   candidates: the repo's main line and the branch the human's checkout is on (a branch
   runcastle made itself does not count). If they are the same, the card shows it and
   accepting remembers it. If they differ, the card cannot be accepted until the human
   picks. A remembered branch that no longer exists is treated the same way.
3. **An epic keeps its own target.** The branch it was cut from is stored with the epic.
   Changing the project's branch affects only work started later.
4. **Everything an epic shows names its real target**: "Merge to dev", "3 not on dev",
   the Complete card, the conflict message. Where ADR-0025 and the charter say "main"
   for an epic, read "the epic's target".
5. **The human can change a running epic's target**, on the epic's bar. Runcastle shows
   what extra would come along before they confirm, then tells the epic's agent in one
   line, and the agent brings the new target into the epic's branch, as it already does
   to keep up. Nothing is rebased or cut again. A target that is gone is the human's to
   replace; the agent never picks one.
6. **A quick feature follows the project's branch**, not the human's checkout.

## Consequences

- ADR-0025's rules stand unchanged otherwise: only the human moves an epic's work to its
  target, and the epic's agent keeps its branch up to date with that target.
- The human's checkout sitting on a side branch no longer steers a quick feature there;
  they pick it on the card.
- An epic cut from one branch and pointed at another carries along whatever the first
  has that the second lacks.
- A parked draft with no epic still picks its branch at Start with its own menu.
- A pull request, where the human opens one instead of merging, goes against the same
  branch the epic or feature would merge into (`a-pull-request-targets-the-epic-s-real-branch`,
  2026-12-17). While a request is open for an epic its target cannot change, since GitHub
  does not move a request's base; the human closes the request first. A target that is
  only on this machine is refused, never pushed for the human, and a target that is gone
  offers no request.
