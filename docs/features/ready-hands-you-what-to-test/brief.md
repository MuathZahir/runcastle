## Purpose

Test drives are not used to their potential. The machinery for several scenarios per feature exists (files under `.runcastle/scenarios/`, the "This feature" group in the picker, the review running each one), but the lead rarely writes the ones the human needs, the human is never told what to check, and the review package is buried in the chat. This feature makes "ready" one clear moment: here is what to look at, and here is what to drive.

## Must not swallow

- The feature top bar. A sibling, "A simpler feature top bar", owns it, including making the status a link to the review package. Leave the bar alone.
- How a project sets up scenarios in the first place (the runner, seeding recipes).
- A Review tab in the side panel. It was removed once and does not come back.
- How drive notes are delivered (the draft `test-drive-notes-reach-a-busy-agent-at-once` owns that).

## Decided with the human

The human's own words (2026-11-22): "We're not using test drives to their potential.. After important features (or ones that need testing), I would expect the agent to have a scenario ready for me to test. For example for "The model picker tells the truth" feature, I expected to have a test drive that puts me in the exact position that failed before so I can test the model picker and make sure it doesn't fail. Or for design-related features, I would want the test drive to put me in the exact position that would allow me to see the new design that was implemented. In fact, I feel like the perfect scenario would be if it also gives me multiple scenarios so I can test different aspects of the feature (ex. when the customer has an empty cart, etc..)."

They agreed ("Yes this is good") to this, automatic, with the lead judging the size:

- A bug fix gets a scenario that puts the human where it used to fail.
- A visible change gets a scenario that lands on the changed screen.
- Each state worth checking separately gets its own (an empty cart and a full one). Normally one to four in total.
- Nothing extra when the state is one click from the opening screen; the lead says so in a line.
- Each scenario carries one line saying what to check. The drive panel shows it, and the Start test drive button opens the scenario the lead named at ready (today it starts the first own scenario by path order, which is a bug).
- The human can still ask for another scenario in the chat at any time.
- A state that cannot be seeded (the model picker depends on the human's CLI account): the lead says what it could not set up and how to reach it by hand.
- At the "Nothing" level nobody drives, so the hand-off scenarios are skipped.

On the review package, the human said: "maybe we can add a way for the scenarios to show in the review package too. So the user just looks at the screenshots, etc.. and can choose to test drive himself" and "the review package ... should probably be more obvious. What happens nowadays is that I open the chat and I'll have to scroll all the way to look for the package. We should make it easier to see (maybe put it at the end of the turn or something)". They agreed ("Alright this is fine") to:

- The package shows each scenario's "what to check" line under its name, and a "Drive this" button beside it.
- When commits came after the review, the package says clearly, next to the pictures, that they may be out of date (it already knows `commitsSince`).
- Runcastle itself posts the package again when the feature is declared ready, so the ready message ends with it. The earlier copy shrinks to one line, so there are never two full ones.
- A wording pass over the review package: any label or sentence that does not help the human act is cut. (The human: "remove all the extra text that serves no purpose".)

## Understood

- `declare_ready` takes one free-text title and stores only that; nothing checks the scenario exists. It likely needs to carry the scenario files with a "what to check" line each. The exact shape is the lead's.
- The lead's rule today asks for a scenario only for a state that is "slow to reach" (`feature-file.md`). Per the charter, sharpen that rule rather than add a mechanism.
- The package already groups screenshots by scenario (`packages/core/src/review-package.ts`).
- The parked draft `ready-s-scenario-reaches-the-epic-as-a-file` is about autopilot, which is retired. What remains of it (ready naming a real scenario file) is covered here.
- This feature changes the test drive itself, and a normal drive of runcastle runs the installed version. To let the human try it, hand-start this branch's server.

## Open

- Where the "what to check" line is stored (in the scenario file, beside it, or only in the ready declaration). Runcastle never reads scenario contents today, and must stay language-agnostic.
- What the drive panel shows when a scenario has several things to check.

## Ordering

Nothing must merge before it. "A simpler feature top bar" links its status to the package this feature reposts; it is parked and reads whatever exists when it starts.

Involve me in: Designs and result

## Decisions

Check first: 8, 10, 11, 13, 15

### 1. The lead prepares the scenarios the human needs at ready
**Decision:** Automatic, with the lead judging the size. A bug fix gets a scenario that puts the human where it used to fail. A visible change gets one that lands on the changed screen. Each state worth checking separately gets its own; normally one to four in total. Nothing extra when the state is one click from the opening screen, and the lead says so in a line.
**Why:** The human's words (2026-11-22), agreed with "Yes this is good".

### 2. Each scenario carries one line saying what to check
**Decision:** The drive panel shows it, and Start test drive opens the scenario the lead named at ready, not the first one by path order.
**Why:** Agreed with the human (2026-11-22).

### 3. Asking for more, states that cannot be seeded, and "Nothing"
**Decision:** The human can ask for another scenario in the chat at any time. When a state cannot be seeded (the model picker depends on the human's CLI account), the lead says what it could not set up and how to reach it by hand. At the "Nothing" level nobody drives, so the hand-off scenarios are skipped.
**Why:** Agreed with the human (2026-11-22).

### 4. The package shows each scenario's check line and a "Drive this" button
**Decision:** Under each scenario's name, its "what to check" line; beside it, a "Drive this" button.
**Why:** The human: "the user just looks at the screenshots, etc.. and can choose to test drive himself". Agreed with "Alright this is fine".

### 5. The package says when its pictures may be out of date
**Decision:** When commits came after the review, the package says so clearly, next to the pictures.
**Why:** Agreed with the human (2026-11-22).

### 6. Runcastle posts the package again at ready
**Decision:** When the feature is declared ready, runcastle itself posts the package again so the ready message ends with it. The earlier copy shrinks to one line, so there are never two full ones.
**Why:** The human had to "scroll all the way to look for the package". Agreed with "Alright this is fine".

### 7. A wording pass over the review package
**Decision:** Any label or sentence that does not help the human act is cut.
**Why:** The human: "remove all the extra text that serves no purpose".

### 8. The "what to check" lines live in the ready declaration
**Decision:** The lead's ready call names the scenario files, in order, each with its one line. Runcastle refuses a file that is not committed on the branch. Nothing is added to the scenario files themselves.
**Why:** Runcastle never reads scenario contents and must stay language-agnostic, and the line is about this hand-off, not the scenario forever. Chosen over a line inside each scenario file (runcastle would have to parse every language) or a small file beside each one (one more file per scenario to keep in step).
**Decided without you.**

### 9. Start test drive opens the first scenario the lead listed
**Decision:** The first one listed at ready is what Start test drive opens. The others sit in the picker's "This feature" group, each with its line under its name. When the lead lists none (the state is one click from the opening screen), Start test drive opens the app's opening page.
**Why:** The lead knows which state matters most. Chosen over asking the human to pick on every first click.
**Decided without you.**

### 10. Several things to check means several scenarios, not a checklist
**Decision:** Each scenario keeps exactly one short line. The drive panel shows the running scenario's line in a strip above the app, and switching scenario switches the line. When a state has several things to check, the lead writes them into that one line or splits the state into scenarios.
**Why:** One line reads at a glance and matches the human's "a line on what to check". Chosen over a checklist the human ticks off, which is new machinery for little gain.
**Decided without you.**

### 11. Scenarios the review never ran still appear in the package
**Decision:** The package lists the scenarios handed to the human first, in the lead's order, each with its line and "Drive this", with pictures under it when the review took some. A handed scenario the review never ran gets its row with no pictures. Scenarios the review ran but the lead did not hand over follow, with "Drive this" but no line.
**Why:** The package is where the human chooses what to drive, so every handed scenario must be there. Chosen over showing only what the review ran.
**Decided without you.**

### 12. "Drive this" starts or switches the drive
**Decision:** With no drive running it starts a test drive at that scenario. With this feature's drive running it switches the drive to that scenario. Either way it opens the drive view.
**Why:** Same as picking it in the drive's own scenario picker, so nothing new to learn.
**Decided without you.**

### 13. How the out-of-date warning reads
**Decision:** Runcastle records the commit each review ran on. When the branch has moved on, the card and the page say "3 commits since these pictures. They may be out of date." in the warning colour, right above the pictures. When it has not, nothing shows: the grey "This build" label goes.
**Why:** Today the "N commits behind" label never appears for a review, because the reviewed commit is not stored. Chosen over keeping a small grey label in the header, which is easy to miss.
**Decided without you.**

### 14. The package is posted again only when the human will drive
**Decision:** Runcastle reposts it when the feature waits on the human as ready. Not when "Nothing" merges it on its own, and not when no review ran. Each new ready (say, after the human asks for one more scenario) posts it again, and the earlier copy shrinks.
**Why:** The repost exists to put the drive choice in front of the human; with nobody driving it is noise.
**Decided without you.**

### 15. What the wording pass cuts
**Decision:** The card loses its "4 screenshots · walkthrough · 2 calls · 1 defect" line and the "This build" label; the verdict and pictures already say it. The page header loses "Round 2" and "Ticket #7". "The review's full account" becomes "Full account". A scenario that failed reads "Could not set this up: it exited 1" under its own name, not in a separate list. The shrunken earlier copy reads "Review package · shown again below".
**Why:** Each cut line repeats something already on screen or names machinery the human does not act on. Chosen over keeping the counts line, which some may like as a summary.
**Decided without you.**

### 16. Scenarios for anything but trivial changes, reusing first
**Decision:** The lead's default is to hand a scenario. It skips one only for trivial changes: copy, a settings toggle, an internal change you cannot see, or a state on the opening screen. It says so in one line with where to look. It reuses an existing scenario with a new "what to check" line whenever one reaches the state, and writes a new one when none does. A bug fix still gets one that puts you where it failed, and each state worth checking separately still gets its own.
**Why:** The human (2026-11-23): scenarios take time, so not for every feature, "But make sure it doesn't go the other extreme of only creating scenarios rarely. I do still want them but not for trivial things". Chosen over writing one only for "important" features, which is hard to judge the same way each time.
Supersedes: 1

## Build notes

**The ready call.** `declare_ready` swaps its free-text title for an ordered list of scenarios, each a repo-relative file under `.runcastle/scenarios/` and a one-line check (capped short). Runcastle refuses a file the branch's scenario listing does not hold, so the lead must commit first. The list may be empty; at "Nothing" it is ignored. The declaration row keeps the list (a new column); the old title column stays filled with the first scenario's name for older readers and the wait label. Old rows with no list keep today's Start test drive behaviour.

**Where the lines show.** The drive scenario listing joins the latest declaration onto its entries, so the picker's "This feature" group shows each line under its name in the lead's order, Start test drive opens the first listed file (or the opening page when the list is empty), and the drive's strip above the app shows the running scenario's line. The package builder merges the same list into its groups (decision 11), and stores the commit a Review worker ran on so `commitsSince` finally works.

**The repost.** On a declaration that waits on the human and has a review behind it, runcastle appends a `review_package` event to the lead's thread. The thread fold renders a package added during a turn last in that turn (as the workers card already is), so it ends the ready message, and marks every earlier copy of the feature's package `older`, whether it came as a review handback or a `review_package` item. "Drive this" calls the same start-or-switch path as the drive's picker and opens the drive view.

**The lead's rule.** The feature skill's scenarios section (`feature-file.md`) and rule 8 get the agreed rules in place of "slow to reach": decisions 2, 3 and 16 (scenarios by default, skipped only for trivial changes, existing ones reused first), plus pass every scenario with its line to the ready call, and declare ready again after adding one the human asked for.

**Testing.** Server: the ready call's validation and stored list, the listing's join, the package merge and stored commit, the repost event. Core: the thread fold (last in turn, older copies). Web: the card and page (rows, Drive this, warning), the scenario menu's default, the drive strip. One scenario of our own that lands a feature declared ready with handed scenarios and a review package, so the human can drive the new card. Driving it needs this branch's server hand-started, since a normal drive runs the installed runcastle.

**Who builds.** Design is approved first. Then one "on its own" worker (Opus, since it reaches the UI) builds the server, core and web wiring against the approved components and design page; I write the skill text and the scenario myself, then run one drive review.

## Review summary

- Shipped: 2026-11-23
- 14 commits · 55 files

### Review · drive review

- Outcome: handed-back

- **Drive toolbar cuts the scenario name to "A …" when the Notes panel is open** (observation, low) — open
