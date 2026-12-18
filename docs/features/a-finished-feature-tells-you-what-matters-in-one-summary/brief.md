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
