## Purpose

Things that sit above the message box in a chat are see-through, so the chat's text shows through them and the two overlap. The human reported this once before and believed it fixed; it is back in a place the first fix missed.

## Must not swallow

- Any behaviour of the questions box: its keys, typing, state, or which question opens.
- A restyle of the chat or of these bars beyond making them solid and readable.

## Decided with the human

- **What, in their words:** "The things that appear above the input box (probably not just this question component) seem to have a transparent background. So its text overlaps the text of the chat... Find all instances of this issue and fix it". And: "I thought we fixed it before."
- **Where:** the chat in `apps/web`, the area just above the message box.
- **Who sees it:** anyone reading a chat while something sits above the message box.
- Their screenshot shows the collapsed questions bar reading "All 1 answered … Look again Ctrl ↑" with chat lines running straight through it, in a feature lead's chat while the agent is working. The "jump to the newest" chevron button above it looks solid there.

- **The message box's own glass stays as it is** (70% + blur): only the bars above it change. The human chose "Leave it" over making the box more opaque.

## Understood

- The earlier fix is `docs/features/indicators-never-show-the-chat-through-them/brief.md` (shipped 2026-12-08). It gave a solid ground to two things only: the floating "N questions for you" pill and the jump-to-newest button, each by a wrapper with `bg-surface-raised`. It had no review.
- The bar in the screenshot is a different element: the collapsed full-width questions bar in `apps/web/src/components/chat/thread/QuestionsDock.tsx` (around line 113), a button with `BARE_BUTTON` plus `card`. The likely cause is the same as last time, the bare-button background winning over the card's ground, and its hover tint (`hover:bg-fill-strong`) is see-through too. Confirm this in the browser rather than trusting it.
- Read `apps/web/STYLE.md` first and use the theme's surface tokens, not a new colour.
- "All instances" means a real sweep, not the two or three you can think of: list everything that can render above the message box or float over the chat's text (the questions bar in every state, the pill, the jump button, queued or steering messages, attachment chips, usage-limit or status notices, the open questions box, anything in the worker and orchestrator chats too), check each in both themes and at phone width with long chat text scrolled behind it, including hover and pressed states. Fix each one that lets text through, and list in the brief which you changed and which you checked and left.
- Since this is the second time: if one shared cause explains it (a bare button style beating a surface class), fix that cause where it lives or add a check that would fail if it returns, rather than one more wrapper per element. Keep it small.

## Open

- Nothing for the human. If something is see-through on purpose (a blur), keep the intent but make the text behind it unreadable rather than overlapping.

## Ordering

Starts now, from main. Nothing waits on it.

## Build notes

- Shared cause: the message box and everything stacked above it float over the thread (`ChatThread`'s foot), and some things placed there wore grounds made for the page: the `card` style (a 4% tint) or bare text. Fixed where the slots live, not per element: `OVER_THREAD` (`surfaces.ts`, the page's own `bg-surface`) is the ground of the slots above the box in `ThreadColumn` (notice deck, composer strip) and of the questions bar's slot in `QuestionsFooter`. Each slot's ground reaches over the gap below it, so no line of the thread shows between bars.
- Changed: the questions bar (every state, hover); the closed or archived epic line in the orchestrator chat; the phone's "Ready to test…" line above the notices.
- Checked and left (already solid): the phone's questions pill, the jump-to-newest button, the notice cards, the routing card, the question/form/link docks, the open questions sheet, a worker's closed notes. The lines under the box ("Feature worktree · …", "Nothing moves until you accept") sit in the fade's solid bottom.

## Review summary

- Shipped: 2026-12-20
- 6 commits · 4 files

### Review · drive review

- Outcome: dropped

- **No automated check fails if a see-through bar returns above the message box** (observation, low) — open
- **No scenario reaches an archived or closed epic chat, or a notice card above the box** (observation, low) — open
