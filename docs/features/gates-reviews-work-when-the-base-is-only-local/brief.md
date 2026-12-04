Found by the gates review of reviews-skip-repeat-work. `packages/skills/review/review-gates.md` pins the diff with `git fetch origin <base>` and `origin/<base>...HEAD`. Epic branches such as epic/efficiency-audit exist only locally, so the fetch fails ("couldn't find remote ref") and the reviewer has to improvise against the local branch. The assignment should say to use the local base when the remote has none, or the server should fill in whichever ref resolves. This was true before reviews-skip-repeat-work. It must not change how reviews are chosen or run otherwise.

## Build notes

- The Gates assignment (`packages/skills/review/review-gates.md`) now reads the diff against the local base (`<base>...HEAD`) with no `git fetch origin`. The origin form was left from when gates reviews ran in a sandboxed clone with no local branches (ADR-0020 removed sandboxes). Runcastle merges into the local base and never pushes, so the local base is always the right fixed point, as the drive review and the server's own counts already use. Chosen over a server-side "whichever ref resolves" because a remote base could lag the local one and pull already-merged commits into the diff.

## Review summary

- Shipped: 2026-12-04
- 2 commits · 3 files

### Review · gates review

- Outcome: dropped

- No findings
