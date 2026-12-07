## Purpose

Part of the "Launch Features" epic: features that must ship in the published npm package before the public launch. Someone running several features at once gets questions in several chats. Today each chat has its own questions box, so clearing six questions across four features means clicking between chats. This feature gives one queue that answers them all in one flow.

## Must not swallow

- Rebuilding the per-chat questions box (`QuestionsDock.tsx`), how agents ask (`push_question`), or how an answer is sent (`thread.answerQuestion`). The human listed these as already built: "must NOT rebuild from scratch".
- The "while you were away" digest. That is a later feature of this epic; it only needs a way to open this queue.

## Decided with the human

Their words, from the brief they brought:

- **Who sees it:** "Any user running 2+ parallel features or epics that have open pushed questions (`push_question`). Works on desktop and phone."
- **What:** "A single keyboard-driven Global Grill Queue that collects all currently open pushed questions across every feature and epic in the current project (and when opened from Portfolio Home, across all open projects)."
- **Entry points:** "A compact top-of-sidebar entry when `openQuestionsCount > 0` (e.g., "5 questions waiting" with the dot)"; "Keyboard shortcut `G` anywhere outside text inputs, plus an entry in `Ctrl+K` Command Palette"; "Works cleanly on mobile view too."
- **The flow:** "One question in view at a time, with a clear header showing which feature / epic it belongs to (as a clickable link to jump into that chat if needed) and a segmented progress bar across the queue."
- **Keys:** "Same effortless controls as `QuestionsDock`: `Enter` accepts the agent's pick (shown as placeholder), typing + `Enter` sends your own words, digit picks a numbered choice, `←` / `→` moves between questions, `Ctrl/⌘+Backspace` skips, `Esc` closes."
- **Answering:** "Answering or skipping immediately sends the response to that thread's existing `answerQuestion` mutation (waking/steering its agent at once) and smoothly advances to the next open question — so a user can clear 6 questions across 4 features in 30 seconds without clicking between chats."
- **Live:** "Live-updates over SSE: if an agent pushes a new question or removes a moot one while the queue is open, the bar updates gracefully without stealing cursor focus."
- **Where it lives:** "New query/projection in `packages/server` (tRPC endpoint listing open pushed questions across a project / all projects), UI sheet + sidebar/shortcut wiring in `apps/web`, tests."
- **Level:** Everything. "design the cross-feature focus sheet in Design Mode first so it stays calm and matches `apps/web/DESIGN.md`".
- **Packaging:** everything "must work in the published npm package … on macOS, Windows, and Linux — not just in a monorepo dev checkout."

## Understood

What the epic found in the code on 2026-12-06. Check it on your branch; it settles nothing.

- Questions are not in a table. They are events in each thread's log (`question_pushed`, `question_answered`, `question_removed`); "open" means no answer yet (`openQuestions` in `packages/core/src/thread.ts`). The server reads one thread's with `threadQuestions(threadId)` in `packages/server/src/threads/read.ts`.
- Nothing lists questions across threads, and `openQuestionsCount` does not exist. The nearest thing is a per-feature "N questions" reason string (`questionsNeed`, rolled up by `needOf` from the lead's chat only). The cross-thread query is new, and it must also cover epic chats and workers' chats if they can ask.
- Portfolio Home has no cross-project query: it fires one overview query per project. The live stream (`GET /api/stream`) is one feed for all projects, hints only.
- The dock's key handling is inline in `QuestionSheet`'s textarea `onKeyDown`, not a reusable piece. The queue and the dock should share one implementation, so pull it out rather than copy it.
- How the dock's keys really behave, which differs a little from the list above: a digit is typed then Enter picks it (not an instant hotkey); arrows and skip work only while the box is empty; on a phone Enter does nothing; Ctrl/Cmd+Up reopens a closed sheet.
- The bare `G` key is free. There is no shortcut registry: each shortcut is its own window listener (see `F` in `lib/stage-expand.ts` for the guard against typing). Palette actions are built in `CommandPalette.tsx`.
- The sidebar is `Sidebar.tsx`; the phone uses the same component with a `phone` prop.

## Decisions

- **Two of their notes on the questions box join this feature** (2026-12-07, relayed by the epic). Their answer: "1 and 2 into the queue". The notes:
  1. "ctrl+backspace skips all questions in queue (which is very easy to do accidentally if I was deleting text in the box)"
  2. "Closing the question panel removes any test I already wrote there" (text).
  Their third note, about the see-through "2 questions for you" pill overlapping chat text, is not this feature's: it is its own quick fix from main.
- **A digit picks a choice by digit then Enter**, as the questions box does today (2026-12-07). Their answer: "Digit then Enter". Their brief's "digit picks a numbered choice" means this, not an instant key.
- **The queue from Portfolio Home is in this first build** (2026-12-07). Asked whether to include it now or let it follow; their answer: "Include it now".
- **The queue is a full page, not an overlay** (2026-12-07). Their words: "I would like it to be a full page. Not an overlay..". In a project it fills the main area with the sidebar beside it; from Portfolio Home it takes the place of the project cards.
- **A chat's questions stay over the message box, shorter** (2026-12-07). A side panel like the Design tab was tried first and set aside. Their words: "I'm already hating the questions on the sidebar... Do you think it's possible if we put it back where it was just reduce the maximum height? Let's try that for now (we might still go back to the sidebar)". The side panel is out of the code; it is in the branch's history if they go back to it.
- **A question stands on its own** (2026-12-07). Their words: "I feel like sometimes in the question, the agent references something in the chat. For example "I gave the reasons in the chat" which could be annoying." The agents' guidance for asking changes so a question never points back at the chat.
- **A question can carry pictures and files, in this feature** (2026-12-07). Their words: "I feel like this body text in the question should be like the chat exactly, so anything can be embedded (images, etc..)". Asked whether it comes here or as its own feature; their answer: "You can do it yourself, I don't think it's that big of a deal, is it?". The asking step takes files the way the chat shows them, and each shows as the chat's own card in the question.

- **The look, redone and kept simple** (2026-12-07; approved in the Design tab the same day). Their words on the first build: "I hate the button with the questions.. It looks so basic and ugly. I don't even like its position. The page itself is fine but I want a better indicator to show the epic/feature the question came from ... revamp the whole thing". On the second showing: "Remove all the clutter I crossed out. Don't add random components for the sake of it. Keep things simple and clean."
- **The questions page: no title, the question and its answer box together at the top, roomier** (2026-12-07; approved in the Design tab). Their words: "It feels weird. The "Questions waiting" is awkward." and, on seeing the box at the page's foot: "At the bottom like this makes no sense.. Put them back at the top but add a little more spacing, make things more comfortable".
- **The sidebar's questions card sits in the sidebar's foot** (2026-12-07; approved in the Design tab with that choice).

## Build notes

- The look: the entry is a one-line card (count in an amber tile, "Questions waiting", G) in the sidebar's foot, so it never pushes the list down. The line over a question wears its epic's colour and icon, as the epic does in the sidebar, and says when it was asked. In a chat the questions box is docked over the message box as before this feature, at most 400px or 48% of the window tall; folded, it is one full-width line resting on the message box (a pill on a phone).

- Both notes were reproduced in a test before the fix (`apps/web/test/question-sheet-keys.test.tsx`). A held Ctrl+Backspace's repeats skipped every question once the box emptied; now only a fresh press skips (`e.repeat`), and not one within 0.6 s of you emptying the box by deleting (the review found one tap too many still skipped). Typed text lived in the sheet's own state and died when it closed; now it is kept per question outside the sheet until sent or the page reloads, keyed by chat and question, so the chat's box and the queue share one draft.

- On Portfolio Home the queue opens from a line under the page header (same as the sidebar's) or G; there is no Ctrl+K palette on that page. Opening an epic's question there enters its project and opens that chat through a short-lived in-memory handoff (`setPendingThread`), the way the working list's foot already hands over a worker's chat.

- The page has its own address: `/p/<project>/questions` in a project, `/questions` on Portfolio Home, so Back and a reload both work. Esc, the page's close button and "Back" on the caught-up screen go back in history when the entry is the app's own, and otherwise to the project's home (or the projects page). The sidebar's line shows as the current page while it is open. On a phone it is a page with a Back bar.

- A question's pictures and files: `push_question` takes up to six paths, checked exactly as `show_file` checks them (inside the project, its worktrees, review evidence or the temp folder; at most 100 MB). Any refused file refuses the whole question and copies nothing. Each is copied beside the chat's log when asked, so the question keeps it if the original changes, and shows as the chat's own file card under the question's context.

## Ordering

Starts now. "A catch-up after time away" waits on this one, because its "Answer all N questions" button opens this queue. Before the epic closes, `bun run typecheck`, `bun run test` and `bun run --filter @runcastle/server build:pkg` must pass.

Involve me in: Everything

## Review summary

- Shipped: 2026-12-07
- 23 commits · 43 files

### Review · drive review

- Outcome: dropped

- **The Portfolio Home queue's header reads "1 projects"** (defect, low) — fixed: 64d5d972: the header says "1 project" / "N projects".
- **Opening /questions fresh lands in the last project's chat, not the all-projects queue** (defect, low) — fixed: 64d5d972: the launch rule treats /questions as the home, so a fresh load opens the all-projects queue (unit test in projects.test.ts; checked live on a scratch server seeded by the new scenario).
- **One Ctrl+Backspace tap too many while clearing text still skips the question, and the skip is sent at once** (defect, low) — fixed: 64d5d972: a Ctrl/⌘+Backspace within 0.6 s of emptying the box by deleting no longer skips; a deliberate press after a pause still does. Test in question-sheet-keys.test.tsx.
- **No scenario reaches epic-chat questions, questions in two projects, or a question with pictures/files** (observation, medium) — open
