## Purpose
On the models page, the human picked a model in the new row's dropdown and typed its note, then thought it was added. It was not: the small + at the row's end has to be clicked. Nothing said so.

A screenshot of the problem is at ~/.runcastle/project-notes/pnote_A8cC4pS6S7tH.png.

## The human's words (note)
"I thought that the model was added, didn't notice that I had to click the small + icon. Very confusing"

## Must not swallow
- The rest of the models page layout ("A models page you can scan").

## Decisions
- The add row saves on its own, like every other row on the page: once it has a model and a note, it saves on leaving the note, on Enter, or on picking the model after the note is written. The + button is gone. A picked model with no note says "Add a note to offer it". (Human, 2026-12-04: "Alright, save on its own" — after weighing a check mark instead of the +.)

## Build notes
- All in `AddRow` (`apps/web/src/components/settings/OfferedModels.tsx`); it serves both the global Models page and "This project". An empty cell keeps the grid's last column.
- The save fires when focus leaves the whole row (note, picker, or the picker's open list), so changing the model after typing the note saves only the final pick (review observation finding_kefkRabvOdRr).

## Review summary

- Shipped: 2026-12-05
- 3 commits · 3 files

### Review · drive review

- Outcome: dropped

- **Changing the model after typing the note saves the first model before the picker opens** (observation, low) — open
