## Purpose

Part of the "Launch Features" epic: features that must ship in the published npm package before the public launch. Someone running several features at once gets questions in several chats. Today each chat has its own questions box, so clearing six questions across four features means clicking between chats. This feature gives one queue that answers them all in one flow.

## Must not swallow

- Rebuilding the per-chat questions box (`QuestionsDock.tsx`), how agents ask (`push_question`), or how an answer is sent (`thread.answerQuestion`). The human listed these as already built: "must NOT rebuild from scratch".
- The "while you were away" digest. That is a later feature of this epic; it only needs a way to open this queue.
- The `runcastle demo` sample project (another feature of this epic). Its seeded questions should simply show up here because they are ordinary questions.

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

## Open

- The human has three open notes about the existing questions box. One says Ctrl+Backspace "skips all questions in queue (which is very easy to do accidentally if I was deleting text in the box)". The code skips one question and only on an empty box, so the likely cause is the held key repeating once the box empties. The queue copies these keys, so it would inherit it. The epic is asking the human whether these notes join this feature; do not fix them until it says.
- What the sheet looks like, and where the sidebar line sits: design it with the human first.
- Whether the queue from Portfolio Home is in this feature's first build or follows: ask.

## Ordering

Starts now. "A catch-up after time away" waits on this one, because its "Answer all N questions" button opens this queue. Before the epic closes, `bun run typecheck`, `bun run test` and `bun run --filter @runcastle/server build:pkg` must pass.

Involve me in: Everything
