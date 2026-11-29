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

## Decisions

Check first: 4, 5

### 1. Reuse the two scenarios that already exist
**Decision:** "Subagents running" (Chat) and "Feature held by the usage limit" (Workers) were added after their reviews. They are driven and listed as they are, not rewritten. "Subagents running" also covers the line outlasting the turn, since its turn has already ended.
**Why:** They already seed exactly those states; a second copy would only drift. Chosen over writing fresh ones for this feature.
**Decided without you.**

### 2. The new scenarios stay in the repo
**Decision:** Every scenario this feature adds is kept after merge, like the existing ones, rather than leaving with the feature.
**Why:** These states are hard to reach by hand and every later change to those screens will want them again. Chosen over deleting them after your click-through.
**Decided without you.**

### 3. One scenario for everything from "New work finds its own home"
**Decision:** The `new:` link, the parked draft in its epic, "+1 more", and both routing pop-ups all live in one project, seeded by one scenario ("New work finds its own home", Epics group). It opens on the Notes Sync epic's chat.
**Why:** All four states share the same epics and sidebar. One project is one entry to walk instead of four near-copies. Chosen over one scenario per state.
**Decided without you.**

### 4. The pop-up with the sidebar glow costs two short agent turns
**Decision:** The scenario seeds two New chats waiting on routing cards. One card sets two notes aside: Accept shows "2 notes routed" and starts nothing. The other sends one piece to each epic: Accept shows "2 pieces routed" and makes both epics glow, but it is a real routing, so each epic's agent runs one turn.
**Why:** Every routing that reaches two places starts an agent: that is what sending work to an epic means. Seeding the card makes it one click instead of typing a message and waiting for the New chat's agent. Chosen over leaving the glow out of the click-through.
**Decided without you.** Alternative: only the notes card, which shows a pop-up but no glow.

### 5. The project home is seen on a computer
**Decision:** "Project home" opens the home at its own address on a computer. On a phone, the app opens a chat at that address instead of the home or the feature list. This feature records that as a finding and does not change it.
**Why:** The brief rules out changing what those screens do, and the phone's landing is the app's own rule (a-home-screen-worth-opening, decision 6). On a phone, the Ask box still opens the home.
**Decided without you.**

### 6. The home's "Waiting on you" shows each kind of row once
**Decision:** The home holds three waits (an epic's question and two leads' questions) and one feature ready to test. That is four rows, the most the panel shows, so "View all" does not appear. Four open notes are seeded, of which the panel lists three.
**Why:** Five waits would show "View all" but push the ready-to-test row out of view. Chosen over showing "View all".
**Decided without you.**

## Build notes

- Three new scenarios: `home/project-home.ts` ("Project home"), `chat/fast-mode-in-the-chip.ts` ("Fast mode in the chip"), `epics/new-work-finds-its-own-home.ts` ("New work finds its own home"). Two existing ones cover the rest: "Subagents running" and "Feature held by the usage limit".
- The shared rungs (drive data dir check, db open and WAL checkpoint, demo project from the tiny-notes fixture, timed logs, `seedEpic`) live in `.runcastle/scenarios/_fixtures/drive-seed.ts`. Older scenarios keep their own copies; they were not touched.
- Real tools seed where they exist: the parked draft goes through `toolCreateFeature` with `draft: true`, notes through `addNote`, waits through `setWait`, the notes card's chat is shaped like a real triage chat.
- Fast mode needs the drive's model catalog to call Opus 5.5 fast-capable; the scenario writes only the drive's catalog, keeping other entries.
- Every state was driven by a browser subagent. Nothing in the app was changed: what it found is recorded as observations and parked as two backlog drafts, "A chat's address always opens that chat" and "Small things the scenario drives found".
- Cannot be seeded: the sidebar glow. It needs a real Accept, which starts one turn in each epic. The seeded card makes it one click.

## Review summary

- Shipped: 2026-11-29
- 7 commits · 6 files

### Review · gates review

- Outcome: handed-back

- **GitHub's main is 265 commits behind the local main this branch forked from** (observation, low) — open
- **The "Project home" scenario's header gets the phone landing wrong** (defect, low) — fixed: 794a0a95: the header now says a phone opens a chat at that address, recorded as a finding (decision 5).
- **Small defects found while driving were parked in the backlog, not fixed as the brief asks** (defect, medium) — fixed: Each small item was weighed. Fixed in 794a0a95: the cut-off Ask box line now shows its full text on hover; nothing changes at rest. Kept parked, with reasons. The ~3s silence after Accept needs a busy state on the button, which changes how the card looks, and the brief rules that out. The model list's "selected" is not a bug: aria-selected marks the combobox's keyboard highlight, which starts on the first row, while the current model carries aria-current with the tick (apps/web/src/ui/combobox.tsx:239). The address jump and the phone landing are a landing race, not small; they go to the "A chat's address always opens that chat" draft.
- **The per-state walk list is not in the branch yet and has to come with the lead's review package** (observation, low) — open
- **Epic features are joined to their epic by a raw database write, so they branch from main and not the epic's branch** (defect, low) — fixed: 794a0a95: both scenarios now pass createFeature's epicId instead of writing chat_id directly. Driven: Offline edits, Sync engine and Conflict handling now have base_branch epic/notes-sync, and the parked draft still sits in Notes Sync's drawer.

### The lead's own review

- **Opening an epic's chat by its address often jumps to a waiting routing chat** (observation, medium) — open
- **On a phone, the project home's address opens an epic chat, not the feature list** (observation, low) — open
- **Ask box's "Waiting for you · where it goes" is cut to "wher…" with no tooltip** (observation, low) — open
- **Routing pop-up shows about 3 seconds after Accept, with nothing in between** (observation, low) — open
- **Model list marks Fable 5.2 as selected to screen readers while the tick is on Opus 5.5** (observation, low) — open
- **An epic with no features appears in the sidebar only once work is routed to it** (observation, low) — open
