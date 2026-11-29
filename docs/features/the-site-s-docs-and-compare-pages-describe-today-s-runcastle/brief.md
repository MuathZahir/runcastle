## Why

The human wants runcastle right before publishing it. The review of "Landing page: a section in place of the sandbox one" (shipped 2026-11-29) left one finding open: other pages of the website still describe tickets, rounds and a single yes. On main at that merge, the word "round" appears 83 times across 7 files under `site/docs`, `site/compare` and `site/index.html`, and "ticket" 12 times in 3. Some of those may be fine (a "review round" still exists); many describe a product that is gone. A new user who reads the docs and then opens the app must find what the docs described.

## What it is

Go through every page under `site/docs/` (index, features, orchestrator, vps) and `site/compare/` (index, claude-code-or-codex, conductor, kiro, t3-code) and make each statement about runcastle true of today's product. The source of truth is CONTEXT.md (the locked decisions, mainly 6, 9, 16, 18) and ADR-0023, ADR-0024 and ADR-0025: no tickets, no rounds or laps, no gates, no plan approval, no sandboxes or Docker; a feature has a lead and workers; an "Involve me in" level (Everything, Designs and result, Result only, Nothing) decides how much the human is asked; one review sized to the change; an epic has its own branch that only the human merges to main.

Rules:
- Fix facts, keep the voice, length and layout of each page. Where a paragraph only makes sense for the old product, cut it or replace it with the shortest true one.
- A claim about a competitor (the compare pages) is not yours to change unless it is about runcastle's side of the comparison. If a comparison row no longer holds because runcastle changed, list it for the human in the review package instead of rewording the pitch yourself.
- Any picture on these pages that shows a screen that no longer exists: list it for the human; do not recapture unasked. "One consistent look across the app" (shipped 2026-11-29) also changed the app's look, so say which pictures show the old look.
- Do not touch `.runcastle/design.json`: the landing page feature's review caught that file being switched to the site's server, which would break every other feature's Design view.

Prove it: in the review package, a list per page of what was untrue and what it says now, and a final grep for the retired words with each remaining hit explained.

## Must not swallow

- `site/index.html`, beyond a retired word the landing page feature missed. Its sections are settled with the human.
- The README (a separate question the human has not answered yet).
- New pages, new sections, or a redesign.

Involve me in: Result only

## Decisions

Check first: 1, 2, 3

### 1. Pictures stay; their captions become true
**Decision:** No picture is removed, re-rendered or recaptured. Every caption under a picture is rewritten to say something true of today's runcastle. Alt text keeps describing what the picture actually shows, so a stale picture is still described honestly. The review package lists each picture: which show a screen that no longer exists (the plan waiting for a yes, the round of tickets, the build screenshot on the compare posts) and which only show the look from before "One consistent look across the app" (all of them: the docs pictures were rendered on 2026-11-06 and the compare screenshots captured on 2026-11-05).
**Why:** The brief says to list pictures and not recapture unasked. Re-rendering the docs pictures also no longer works as is: the script that renders them still imports the ticket list, which the app has dropped. Chosen over removing the stale pictures, which would change each page's layout.
**Decided without you.** Alternative: remove the two docs pictures and the compare build screenshot that show retired screens until they are redone.

### 2. Compare pages: runcastle's side is fixed, the pitch is listed
**Decision:** On the compare pages I change only what they say about runcastle: its row in each flow strip, its column in each table, the paragraphs that describe how runcastle works, and the captions. Claims about the other tool stay word for word. Where a row's contrast is weaker now that runcastle's cell is true (for example a "Plans" row whose point was a plan you approve), the review package lists it instead of me rewording the argument.
**Why:** The brief keeps competitor claims and the pitch with the human.
**Decided without you.** Alternative: leave the comparison tables untouched and only list them.

### 3. "Say yes once" becomes a line about choosing how involved you are
**Decision:** The closing line of every compare post, "Bring your next feature. Say yes once.", and the "One yes, ten tickets" captions go. The closing line becomes "Bring your next feature. Choose how much it asks you." In the flow strips, runcastle's Plan step reads "you decide" in place of "you say yes", and its Build step reads "workers" in place of "rounds".
**Why:** There is no single yes any more: each feature's "Involve me in" level (Everything, Designs and result, Result only, Nothing) decides what it asks. The new line says that in the same short shape.
**Decided without you.** Alternative: drop the second sentence and close on "Bring your next feature."

### 4. The features page keeps its four stages and explains the level inside "Planning"
**Decision:** "How a feature goes" keeps its four stage labels and sections. The Planning section loses tickets and the plan approval and says instead that you settle what the feature should be in its chat, and that its "Involve me in" level decides how much the agent asks you; no plan waits for a yes. The Build section says the agent builds small things itself and hands bigger parts to workers. The Review section says one review, sized to the change, drives the app only when something you see changed.
**Why:** The brief forbids new sections; the level fits in two sentences where the plan approval used to be.
**Decided without you.** Alternative: a short new section on the four levels.

### 5. The orchestrator page says the orchestrator works in epics
**Decision:** "The orchestrator" page keeps its title and sections. Its opening now says the orchestrator works above the features in chats called epics, and "Bring it an idea" gains two sentences: an epic's features merge into the epic's own branch, only you move that work to main with Merge to main, and a small thing can be a quick feature with no epic. Notes triage lists today's destinations: an open epic, a quick feature, a new epic, or nowhere.
**Why:** The app has no single project chat any more: its sidebar shows Epics and Quick features (ADR-0025). Two sentences fit inside the existing section; a section on epics would be new.
**Decided without you.** Alternative: rename the page "Epics".

## Build notes

Copy only, by hand, in the seven pages that had untrue lines; `site/docs/vps/` and `site/compare/index.html` held nothing untrue and are unchanged, as is `site/index.html` (its only hits are "around", "rounded" and the design Approve button, which still exists). Facts were checked against the app on this branch: the header's merge button reads "Merge" (its dialog still says "Merge & ship"); Settings → Models rows are Planning, Running a feature, Building parts, Reviewing and Test drives; the sidebar "?" opens a Help menu holding the Glossary; the review package carries a verdict, the typecheck result, screenshots, a walkthrough recording, findings and the decisions made without you; "New scenario" is an item in the drive's scenario list.

What was untrue, per page, and what it says now:
- **Get started** (`site/docs/`): models for "the chats, building, and reviewing" → the five kinds of work above; "start a chat" → "in an epic's chat"; "the ? opens the Glossary" → "leads to the Glossary".
- **How a feature goes** (`site/docs/features/`): tickets and "Nothing is built until you approve the plan" → the "Involve me in" level, decisions made without you, "No plan waits for your yes"; designs gain "At Result only and Nothing, the agent settles the design itself"; "a round of workers builds the tickets" → the agent builds small things itself, workers take bigger parts, the first in the feature's folder and more each in its own; review "when the tickets are done" and "typecheck and tests" → one review sized to the change, driving the app only when something you see changed, with the typecheck, screenshots, recording and decisions; "+ New scenario" → "New scenario in that list"; "Merge & ship … into your main branch; the decisions and the plan stay" → "Merge … into main, or into its epic's branch; at Nothing it merges itself; its brief and decisions stay". Captions under the plan, round and review pictures rewritten to match. The page description loses "workers build it".
- **The orchestrator** (`site/docs/orchestrator/`): "the project's own chat" → "works above the features, in chats called epics", plus the epic branch and Merge to main; triage's "a batch of small fixes, a feature already being built" → an open epic, a quick feature, a new epic.
- **Compare posts** (Claude Code or Codex, Conductor, Kiro, T3 Code): flow strip "Plan: you say yes" → "you decide", "Build: rounds" → "workers"; "cuts the plan into tickets and waits for one word: yes" → "asking only as much as you chose"; "rounds of workers build the tickets" → the agent builds with workers; "when the round lands" → "when the feature is built"; "a step that always happens" → "a step that happens on its own"; "each ticket gets the model… one round" → "each step… one feature"; "say yes to a plan" on the phone → "answer a feature's questions"; "every plan and decision" → "every brief and decision"; "One yes, ten tickets" and "You said yes once" captions → "Workers build on the feature's branch, each on the model picked for it"; closing "Say yes once." → "Choose how much it asks you."; the strip's screen-reader text on Conductor and Kiro, "asks you twice: yes to the plan, and merge" → "asks you only as much as you choose, then you merge"; "when the feature is built, a review agent boots the branch" → "when a change you can see is built"; runcastle's table cells "Rounds of workers" → "A feature's agent and its workers" or "Workers on your machine, as many as the work needs", "A plan per feature" → "A brief per feature", "A plan, decisions and tickets in your repo" → "A brief with the decisions, in your repo", "Every review round" → "Every review of a change you can see".

Comparison rows that now argue less, for the human: "Runs your app to check it" (Claude Code or Codex, Kiro) is no longer "every round" but only reviews of a visible change; "Plans and reviews" (Conductor) and "Plans" (Kiro) no longer point at a plan you approve; Kiro's heading "runcastle looks at the running app. Twice." holds only for a feature that changes a screen, since a review drives the app only then; the strip's "Merge: you click" is still the default, but at Nothing runcastle merges itself.

Pictures, for the human (decision 1). Showing a screen that no longer exists: the docs "plan" picture (a "Plan to approve" header and "Say yes and I start round 1"), the docs "round" picture (Round 1 with its ticket list), the docs "models" picture (all four of its rows are retired kinds of work, one reading "Works a ticket", while the text above it names today's five), and `assets/posts/build.webp` on the Claude Code or Codex, Conductor and T3 Code posts (a round of tickets; its alt text says so). Every other picture (the wizard, design, review, drive, orchestrator and notes pictures on the docs, and `review.webp` and `drive.webp` on the posts) shows a screen that still exists in the look from before "One consistent look across the app". Re-rendering the docs pictures first needs `apps/web/preview/docs-pages.tsx` mended: it imports the ticket list the app no longer has.

Remaining hits of the retired words in those pages, all explained: the alt text of `build.webp` (three posts) describes the stale picture; the docs "plan", "round" and "models" pictures hold "round", "ticket" and "Plan to approve" in their sample data; "Approve" is the design button, which still exists; "plan" elsewhere is the Claude or ChatGPT plan you pay for, a competitor's plan mode, or "plan" as a step of the process; "--yes" is the installer flag. Every other hit of "round" is "around", "rounded" or "background" in markup.

Checked by the tag balance of every changed page against main (unchanged) and the grep above. No workers: this is one sitting of copy edits. The review reads the diff (`gates`).

## Review summary

- Shipped: 2026-11-29
- 4 commits · 8 files

### Review · gates review

- Outcome: handed-back

- **Typecheck could not run: the feature folder has no installed dependencies (tsc not found)** (observation, low) — open
- **origin/main is 365 commits stale; the review used local main (the real fork point) instead** (observation, low) — open
- **Conductor and Kiro flow strips still tell screen readers "asks you twice: yes to the plan, and merge"** (defect, medium) — fixed: f3c1f8e0: both strips' aria-label now read "asks you only as much as you choose, then you merge".
- **Compare prose still says the review always drives the app; Kiro's "Twice." heading isn't on the list for the human** (defect, low) — fixed: f3c1f8e0: review prose on all four posts now says the review drives the app for a change you can see; Kiro's "Twice." heading is on the list for the human in the build notes (heading left as pitch).
- **The docs models picture shows four retired rows, not one; the picture list for the human understates it** (defect, low) — fixed: f3c1f8e0: build notes now say all four rows of the models picture are retired kinds of work.
