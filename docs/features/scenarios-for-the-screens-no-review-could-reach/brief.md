## Purpose

Several reviews in the epic "Pre-Launch Polish" could not test-drive a screen because no scenario reaches it. The human wants a click-through of these before publishing, and said (2026-11-29): "create the fixes and complete them". A scenario is a file in `.runcastle/scenarios/` that seeds the app and prints `ENTRY_URL`.

## The states to reach

From each review's open findings:

- The project home (the New screen with the dot field and quick access).
- A chat with subagents running, so the line on the message box's top edge shows; and that line outlasting the turn.
- Fast mode showing in the model chip.
- An agent held by the usage limit, showing why it waits and when it resumes.
- From "New work finds its own home": the epic agent's link for starting new work, a lead's parked draft joining its epic, the pop-up when work could go to several places together with the sidebar glow, and "+1 more".

## What done looks like

- A scenario (or a few) for each state above, following how this repo's existing scenarios are written; read them first.
- Drive each one yourself. A defect you find that is small, fix; a larger one, record as a finding and say so in the review package. Do not widen into redesign.
- The review package lists, per state, the scenario's name and what the human should see, so their click-through is a list to walk.
- Where a state truly cannot be seeded (it needs a live agent turn, say), say so and give the shortest way to reach it by hand.

## Must not swallow

- Changes to what those screens look like.

Involve me in: Nothing
