## Purpose

The human keeps missing important decisions agents make while building, most of all at the Nothing level, where a feature merges itself. A finished feature reads as a wall of text in all three places they could look: the chat, the brief file and the review page. So decisions pass them unseen. Their example, from another project: the assistant chat there starts a new session for every message and sends a summary of the earlier ones. They found out long after it shipped.

This feature gives a finished feature one short summary the human can trust as the only thing they need to read.

## Decided with the human

- **The wall of text is everywhere.** Asked which of the chat, the brief file and the review page is the wall, they answered: "All of them."
- **One summary, in both places.** When a feature finishes, its agent writes one summary in a fixed shape that fits on a screen: what you got in a line or two, the decisions you would want to know, and anything left undone. The same text is the agent's last message in the chat and the top of the review page, and the catch-up list on the project home shows it for features that merged themselves. The chat and the brief file stay as the long record. They accepted this as recommended.
- **Split the decisions.** The agent marks a decision as one the human would want to know when it changes how the app behaves for its users, is expensive to change later, or departs from the normal way of doing the thing. Those few show in full, each as one plain line: what it chose, what it turned down, and what that costs the human. The rest fold away. The agent judges which are which; there is no machinery for it. Their answer: "Split them."
- **No review hunt for unlisted decisions.** Asked whether the review should also look for big decisions the building agent never wrote down, they answered: "No need for that."
- **Who sees it:** the human, for every finished feature at every level.

## Understood

- Today a decision made without the human is recorded in `brief.md` under `## Decisions` with the line `**Decided without you.**`. The function that reads them (`decidedWithoutYou` in `packages/core/src/involvement.ts`) keeps only the number and title, so the review page (`ReviewPackagePage.tsx`) and the catch-up (`CatchUp.tsx`) show titles with no reason and no alternative. A big choice looks the same as a trivial one. One recent feature had 14.
- No rule today sets a shape or length for what the agent says when it declares a feature ready.
- At Nothing, the only chat message at merge is runcastle's one-line merge notice.
- The decided list also travels on the merge event to the epic's chat and the catch-up.

## Open

- The exact shape of the summary and how it looks on the review page, in the chat and in the catch-up. The human approves the design.
- How the agent marks a decision as one the human would want to know, in the brief file, so the screens can show it.
- What the folded rest looks like, and whether the review page's existing parts (verdict, findings, full account) move below the summary.
- What the epic's chat receives at merge: the summary, or only the marked decisions.

## Must not swallow

- Rewording the general rules for how agents write in ordinary replies. That is the sibling feature "Agents write shorter".
- Any hard length cap on agent replies. The human chose soft rules.
- A review step that hunts for decisions the lead did not list.
- Shortening the brief file or the chat themselves. They stay as the long record.

## Ordering

Nothing must merge before it. "Agents write shorter" runs beside it and edits the same skill pack in other sections: the general writing rules. This feature owns the rules about decisions and the finished-feature summary.

Involve me in: Designs and result

## Decisions

Check first: 5, 7, 6, 11

### 1. One summary, in every place they look
**Decision:** When a feature finishes, its lead writes one summary in a fixed shape that fits on a screen: what you got in a line or two, the decisions you would want to know, and anything left undone. The same text is the lead's last word in the chat and the top of the review page, and the project home's catch-up shows it for features that merged themselves. The chat and the brief file stay as the long record.
**Why:** The human finds a wall of text in all three places today ("All of them"), so decisions pass them unseen.

### 2. Split the decisions
**Decision:** A decision is one the human would want to know when it changes how the app behaves for its users, is expensive to change later, or departs from the normal way of doing the thing. Those few show in full, each as one plain line: what it chose, what it turned down, and what that costs the human. The rest fold away. The lead judges which are which; there is no machinery for it.
**Why:** The human's answer: "Split them."

### 3. No review hunt for unlisted decisions
**Decision:** The review does not look for big decisions the lead never wrote down.
**Why:** The human's answer: "No need for that."

### 4. Who sees it
**Decision:** The human, for every finished feature, at every level of "Involve me in".
**Why:** From the brief.

### 5. Runcastle shows the summary as a card, from the ready call
**Decision:** The lead hands "what you got" and "left undone" to runcastle when it declares the feature ready. Runcastle adds the decisions from the brief file and posts the summary in the chat as a card in the lead's name, the last thing it says; the lead writes nothing after it that repeats it. The same card component draws it on the review page and in the catch-up.
**Why:** One source of text and one component, so the three places can never differ and the decisions fold the same way everywhere. Chosen over the lead typing it as a normal chat message that runcastle copies, which can drift and cannot fold.
**Decided without you.**
**Worth knowing:** Runcastle posts the summary as a card from the ready call, not as the lead's own message, so every lead must now say what you got when it marks a feature ready.

### 6. A decision is marked "worth knowing" with one line in the brief file
**Decision:** Under a decision in `## Decisions`, the lead adds `**Worth knowing:** <what it chose, what it turned down, what that costs you>`. The screens show that line for each marked decision. Every other decision the lead made without the human folds away under "N more decisions", by title.
**Why:** It keeps the brief file the one record, and the line is already written in the shape the human asked for. Chosen over a separate list passed with the ready call, which would repeat the brief.
**Decided without you.**

### 7. Build choices that meet the bar are recorded as decisions too
**Decision:** A choice about how something is built goes under `## Decisions`, marked worth knowing, whenever it meets the bar in decision 2, even though the lead may make it freely. Today such choices go to the build notes, where the human never looks.
**Why:** The human's own example, a chat that starts a new session for every message, was a build choice; under today's rules it would never reach the summary. Chosen over keeping the summary to decisions about what the human gets.
**Decided without you.**
**Worth knowing:** Big build choices now go under Decisions too, not only the build notes, so briefs get a few more entries in exchange for none slipping past you.

### 8. The human's own decisions stay out of the summary
**Decision:** The summary lists only decisions the lead made without the human. Ones the human made are already theirs and stay in the brief file.
**Why:** Repeating what they decided adds length and hides the new ones. Chosen over listing all decisions, the human's folded.
**Decided without you.**

### 9. The review page puts the summary first
**Decision:** The review page opens with the summary. The review's own parts (its verdict, the scenarios to drive, the pictures, the findings and the full account) follow below it, unchanged.
**Why:** The human asked for the summary at the top; the rest is still needed to test the feature. Chosen over a separate tab for the summary.
**Decided without you.**

### 10. The epic's chat receives the summary at merge
**Decision:** When a feature merges, its epic's chat receives the summary (what you got, the worth-knowing lines, how many other decisions, what was left undone) in place of today's bare list of decision titles.
**Why:** The epic's agent passes news on to the human, and it should pass on the same few lines. Chosen over sending only the worth-knowing decisions.
**Decided without you.**

### 11. A catch-up line shows what you got (replaced by 13)
**Decision:** On the project home, each line for a feature that merged itself shows its "what you got" line under its title. Opening the line shows the worth-knowing decisions, the folded rest and what was left undone, above the undo command.
**Why:** The catch-up is where the human meets self-merged features first; the title alone does not say what changed. Chosen over keeping the line to its title and showing everything only when opened.

### 12. Older features keep today's look
**Decision:** A feature declared ready before this change has no summary; its review page and catch-up line show the decision titles as today.
**Why:** No old text can be rewritten into the new shape honestly. Chosen over hiding their decisions.
**Decided without you.**

### 13. The home page only points at the summary (replaces 11)
**Decision:** On the project home, a catch-up line stays one line: the title, an amber dot when the merge made a decision worth knowing, and when it merged. Opening it shows what you got in one sentence, a link to the feature's summary ("2 decisions worth knowing" when there are some), and a button that copies the undo command. The decisions and what was left undone stay on the summary itself.
**Why:** The human, on the catch-up with the whole summary in it: "So much text, so cluttered. Clean it and distill. We don't have to see everything in the home page."

## Build notes

**The shape.** One value, the feature summary: what you got, the worth-knowing decisions (number, title, one line), the other decisions the lead made without the human (number, title), and what was left undone. Its type lives in core beside the review package. One web component draws it, as a card in the chat, at the top of the review page, and split across a catch-up line (what you got under the title, the rest when opened). After the human's first look ("so text heavy, I don't know where to look first"), the look is: what you got as the headline, the worth-knowing lines under it, and the other decisions and what was left undone folded to two counts. In the chat the summary and the review's package are one card: the summary on top, the package as its lower half (what it found, one row of pictures, each scenario as a small Drive button with its check line as the tooltip). So the `feature_summary` thread item carries the pass's ticket id, and the fold hides the earlier package item for that pass. A package no summary closes keeps its own card in the same cleaner shape. Those components and the two design pages (`finished-summary`, `catch-up-summary`) are the design; the build only connects real data and never restyles.

**Where it comes from.** The ready call gains a required summary input: what you got, and what was left undone. Runcastle reads the branch's brief file for the decisions: every entry marked "Decided without you" that also carries a `**Worth knowing:**` line is shown in full, the rest by title. The parser grows beside today's decided-without-you reader in core. Runcastle stores the composed summary with the ready declaration (a new JSON column, so one migration) and posts it to the chat as a new thread event, below the review package, or alone when no review ran; at "Nothing" it comes before the merge line. The review package takes the newest ready declaration's summary. The merge event carries it, so the catch-up and the epic's chat read it from there; the epic's merge message sends the summary's lines in place of the bare decision titles.

**The rules.** The lead's skill pack says when a decision is worth knowing (the human's three tests), that a build choice meeting them is recorded as a decision too, how to write the one line, and that the ready call carries the summary and the lead writes nothing after it that repeats it. These go in the decision and ready rules and the feature-file page; the sibling feature "Agents write shorter" owns the general writing rules, so this feature leaves those lines alone. Those rules now end every session's briefing as "How to write" (in the launcher's artifacts file) and include "don't recap a change unless asked". The summary rule says it is the one stated exception: the finished-feature summary is the one recap, asked for by the human.

**Tests.** Core: the parser on briefs with and without the mark, old `decisions.md` files included. Server: the ready call stores the summary and posts the card; the merge event, the catch-up and the epic's message carry it. Web: render tests of the summary, the catch-up line and the review page, with and without a summary. Scenarios: extend the existing "Feature ready with scenarios" and "Merged while away" scenarios to seed summaries, and add one for a feature that merged itself at "Nothing".

**Left out.** Any length limit on the summary (the human chose soft rules); a review step that hunts for unlisted decisions; rewording the general writing rules; shortening the chat or the brief file.

**Who builds what.** After the designs are approved: one "on its own" worker, "Summary plumbing", builds the server, core and skill-pack parts with their tests. I prove the scenarios and run one driven review at the end.

## Review summary

- Shipped: 2026-12-18
- 18 commits · 53 files

### Review · drive review

- Outcome: dropped

- **Merged while away scenario: the catch-up's summary link lands on an empty "New chat"** (defect, low) — fixed: 548d46f1: each feature with a summary in "Merged while away" now has a lead chat that ends with its summary card. Checked by running the scenario.
- **A "Worth knowing" line wrapped onto two lines is cut off in the summary, with no warning** (defect, medium) — fixed: 548d46f1: the reader now joins the wrapped lines until a blank line, the next mark or a heading. A core test covers it.
- **A replaced decision is still counted in the summary (this feature's own decision 11 would show)** (observation, low) — open
