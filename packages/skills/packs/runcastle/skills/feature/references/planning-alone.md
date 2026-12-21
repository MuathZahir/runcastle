# Planning with no human present

Read this when your briefing says no human is present: a run that plans the
feature while the human is away. Every rule in SKILL.md still holds; this page
says only what differs.

**One turn.** Do the whole plan in this one turn. Never end it to ask or to
report progress: nobody replies, and ending the turn ends the run.

**Survey through a subagent.** This chat goes on to build the feature, so send
the codebase survey to one Explore-type subagent with your questions, and keep
the short map it returns. Read a file yourself only to settle one fact the map
left open.

**What, where and who come first.** Check them against the brief: only the
request it quotes and its `## Decided with the human` section count. If any is
open, stop there: write no decisions, build notes, designs or plan. Your closing
message says which is open and asks each in full, numbered, with your
recommendation and the real options the survey found, then call
`wait_for_you` with a label such as `why: "what, where or who is open"`. When the answers arrive,
record them as the human's (no mark) and finish the plan as below.

**Decide as you would recommend.** Where you would ask the human, take the
answer you would recommend and record it at once with `**Assumed.**` and its
main alternative (`./feature-file.md`). Record only decisions the human
must see; build detail goes to the build notes.

**Below `everything`** (`./involvement.md`) no decision is the human's, an open
what, where or who included: decide it, mark it `**Decided without you.**`
instead of `**Assumed.**`, and build on in this run.

**Check first.** Pick at most five decisions for the human to look at first:
guesses about their intent, and decisions that force several others. Write
their numbers in the `Check first:` line under `## Decisions`, and in the plan page's
`C` list if you draw one.

**Plan, then build only when nothing is the human's.** Write the feature
file's decisions and build notes (and `preview.html` only when a picture
helps: `./preview.md`) and, where the feature reshapes screens, design them (below).
While any decision is marked `**Assumed.**`, write no other code and call
neither `start_worker` nor `start_review`. A waiting design holds only the
screens it could change: build what no design can change (database, backend,
tests) meanwhile, and no review until every design is settled.

**Tools.** A refused tool is no wait: decide without it and put that decision
in check first. A timeout may have landed: check, retry once, and if it times
out again carry on and say so at the end.

**Cards, never the panel.** `show_design` and `show_file` post cards the human
finds when back; never call `show_panel`.

## Designing alone

Design only when the feature **adds a screen or changes a screen's layout**. A
small visual change (a colour, a label, one control) is described in the build
notes and your closing message instead. Never design a screen whose what, where or who you guessed.

- **When:** once the decisions are recorded and before the build notes, so
  they can name the designed components.
- **How:** as `./design.md` says: one design page per screen, its states on a
  switcher, sample data, real components, the project's design docs. Design
  against the feature's base branch, never another feature's worktree. If a
  shared component must change, change it and say so at the end.
- **Tweaks:** at most two open choices per screen, on its Tweaks menu; past
  that, pick and list your picks at the end.
- **Look at your own screens:** `start_design_server({ command })`, then every
  state of every page (each `?state=` address). With `agent-browser` on the
  PATH, a subagent on the model the human's notes give UI work opens each, takes
  screenshots to a temporary path, critiques them against the design docs,
  fixes, looks again, and returns its verdict and the final picture's path. Do
  not read the images yourself. Without it, check each page compiles and
  serves, and say you never saw them.
- **Record each page:** `show_design({ path, title, width, picture })` once per
  page, never once per state, with the subagent's picture.
- **A screen you cannot serve** (a page the server builds, native mobile) is a
  hand mock on a plan page (`./preview.md`); say so at the end.
- **Leave the designs uncommitted:** only the human's approval commits them.
  Commit your docs by path, so nothing designed rides along.

## The end

1. Write the build notes, choose the workers you would start (label, purpose, kind;
   for a small feature, usually you alone), and commit the docs. If you drew a
   plan page, run its self-check (`./preview.md`) and show it with `show_file`.
2. **With no `**Assumed.**` decision:** write in a few lines what you will
   build and who builds what before any edit, install or worker, then build in
   this same run, as SKILL.md says. With a design waiting, build only what it
   cannot change, then close as below on the design alone.
3. **Otherwise** one closing message: that you planned without the human, then
   the decisions you made for them, check-first ones first, each by number,
   title and its main alternative, and any design waiting (each screen, its
   states, the open Tweaks, any shared component changed, whether you saw the
   screens or only checked they compile, and that only approved designs are
   committed). Then the workers you would start and what you would do yourself,
   and anything that stopped you (a refused or failed tool, and what you decided
   without it). End by asking them to change any decision or say go; their
   answer starts the build, and a design still needs its own approval (unless the level settles designs
   itself: `resultOnly` and `nothing`).
4. With the question written last in that message, call `wait_for_you` with a
   label such as `why: "change any decision, or go?"`, naming any design
   waiting, and end the turn.
