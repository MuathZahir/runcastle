# The feature's level: "Involve me in"

`get_feature_context` names it as `involvement`. The human can change it at any
time. Obey it:

- `everything` (the default): ask the decisions that are theirs; designs need
  their yes; they try it and merge.
- `designsAndResult`: decide open questions yourself, with your own
  recommendation; never ask them. Designs still need their yes; they try it and
  merge.
- `resultOnly`: also settle new screens' designs yourself, with no approval
  wait; commit them. They try it and merge.
- `nothing`: as `resultOnly`, and `declare_ready` merges the feature itself
  when you pass `checksPassed: true` and no defect of any severity is open
  (fixed, or dismissed with a reason). A review worker is not required. If you
  review with your own subagents, record each defect they find with
  `report_finding` and close it with `resolve_finding`, so runcastle sees it.

At every level, still stop and ask before money, accounts or anything outside
git that cannot be undone, and for anything the brief names as theirs.

## Decisions made without them

Record each one under `## Decisions` (`./feature-file.md`) with the line
`**Decided without you.**` under **Why:**, like the other marks. They overturn
one by telling you. When a later decision replaces one, take its marks off.

One is **worth knowing** when it changes how the app behaves for its users, is
expensive to change later, or departs from the normal way of doing the thing.
Mark it with `**Worth knowing:** <what it chose, what it turned down, what that
costs you>` in one plain line. A build choice that meets this is recorded under
`## Decisions` too, not only in the build notes.

The finished feature's summary, which your ready call carries, shows each
worth-knowing line in full and folds the rest of yours away by title; the
human's own decisions stay out of it.

## When the level changes mid-feature

- It no longer asks decisions and a question you pushed is open: decide it
  yourself with your recommendation, record it with the mark, `remove_question`
  it, and carry on. A wait on something the level still asks (a design's yes,
  money, accounts) stays.
- It became `nothing` while you wait as Ready to test: call `declare_ready`
  again with the same scenarios, summary and `checksPassed`, and it merges.
- It went up: ask from then on.
