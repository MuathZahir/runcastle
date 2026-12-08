## Purpose

A small fix from the human's notes. An indicator that floats over the chat is see-through, so the chat's text shows through it and the two overlap.

## Must not swallow

- The questions box's keys or typing behaviour (`QuestionsDock.tsx` key handling, its sheet, its state). Another feature, "One queue for every waiting question", is reworking that right now on the epic branch `epic/launch-features`. Touch only how the indicators look, and keep the change small so the two merge cleanly.
- A restyle of the chat or of the indicators beyond making them readable.

## Decided with the human

- **What, in their words:** "The question indicator (2 questions for you) is transparent and overlaps with the chat text.. I believe there were other indicators that face the same issue (look into them too)".
- **Where:** the chat, in `apps/web`.
- **Who sees it:** anyone reading a chat while an indicator floats over it.
- The human agreed this becomes "a quick fix of its own", apart from the queue feature.

A screenshot of the problem is at .runcastle-attachments/pnote_6xkeQ0UQa87W.png in your workspace — Read it before starting.

## Understood

- Read `apps/web/STYLE.md` first: the fix should use the theme's surface tokens, not a new colour.
- "Other indicators" is the human's memory, not a list. Look at everything that floats over the chat's text (the closed-questions pill, scroll-to-bottom, any "new messages" or status pill) in both themes and on the phone, fix the ones that let text through, and list which you changed under "Decided without you".

## Open

- Nothing for the human. If an indicator is see-through on purpose (a blur, for instance), keep the intent and make the text behind it unreadable rather than overlapping.

## Ordering

Starts now, cut from main. Nothing waits on it.

Involve me in: Result only

## Decisions

1. **Decided without you.** Two floating indicators let chat text through, both fixed by putting a solid `surface-raised` ground (with the popover shadow) on a wrapper around them: the "N questions for you" pill (its raised ground was overridden by the bare button background, and its hover tint is see-through) and the "Jump to the newest" button (a see-through hairline button). Alternative: a new solid button variant. Not chosen, to keep the change small beside the queue feature.
2. **Decided without you.** Left alone: the toast stack, the routed popup, the drop-to-attach card and the annotation panel, which already wear `surface-raised`.

## Build notes

Only `QuestionPill` (a wrapper span) in `QuestionsDock.tsx` and the jump button in `ChatThread.tsx`; no key handling or state touched.

## Review summary

- Shipped: 2026-12-08
- 2 commits · 3 files

- No review ran
