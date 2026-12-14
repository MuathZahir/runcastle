## Purpose

Finding one feature of an epic means reading through the epic's chat. The human's words:

> "If I want to find a specfific feature that was in an epic, I have to go to the epic, then look through the chat for the feature, etc.. I want to organize all this mess so everything is simple to access"

## Decided with the human (2026-12-11 to 2026-12-14, in the epic's chat)

- **What:** a features panel on the epic's page. It is a short list grouped as in progress, parked, then shipped, and each row is a link to that feature.
- **Where:** on every epic's own page, always there, completed epics included.
- **The epic's sidebar card** stays as it is.
- **Shape of the whole effort:** fix things in place, with no new page that merges All features and All epics.

The human was told the panel could start folded if it makes the page too busy. That was offered as a fallback, not decided.

**Who sees it:** every runcastle user.

## Understood (from reading the code; check it)

- An epic's page today is its chat plus a bar about merging to main (`EpicMainBar.tsx`, `project/EpicMerge.tsx`). No list of its features was found there. The cards in the chat (`chat/thread/FeatureCards.tsx`) show only what one turn did.
- The only per-epic list is the sidebar card (`SidebarEpicFeatures.tsx`). It nests features in motion, opens a drawer of up to 5 parked ones, and has an "N shipped" link to the All features page narrowed to that epic. Completed epics have no card.
- A feature belongs to an epic through `features.chatId`.
- `AllFeaturesPage.tsx` already has a one-line feature row with its state and "…" menu.

## Open

- Where the panel sits on the page, whether it starts open or folded, and how it looks on the phone. The look is the human's to approve.
- How a long shipped list is kept short. Some epics have 20 or more features.
- Where up-next, waiting and archived features go. The human named only in progress, parked and shipped.
- Whether follow-ups that only came from this epic, without belonging to it, appear under parked. "A backlog you can see" is deciding how that link is stored, so check what it settles on.

## Must not swallow

- The Backlog row, the grouped backlog and the link between a parked feature and its epic: that is "A backlog you can see".
- Search: that is "Search finds epics, and works on the phone".
- The epic's merge bar, the Complete card, and the sidebar.

## Ordering

Independent. It runs beside the two features named above. Reuse the existing feature row and state words rather than restyling them.

Involve me in: Designs and result
