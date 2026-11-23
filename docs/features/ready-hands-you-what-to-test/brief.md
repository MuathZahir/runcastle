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
