## Purpose

When the human leaves the question queue (the card above the message box that shows an agent's pushed questions one at a time) and comes back, it shows the last question they answered instead of the first one still waiting. They read it and think "Didn't I answer this before".

## Decided with the human

- In their words: "when I leave the question queue card then come back it puts me on the last answered question not the first unanswered which gets confusing".
- What they get: opening the queue always lands on the first unanswered question when one exists.
- Where: the question queue in every chat, desktop and phone (both use the same component).
- Who sees it: the human answering questions.

## Understood (the orchestrator's reading of the code, not settled)

- The logic is the hook `useQuestionSheet` in `apps/web/src/components/chat/thread/QuestionsDock.tsx`.
- Reopening (`open()`) keeps the remembered question whenever it is still in the list, even if it is answered. After the last answer the sheet closes on that question; when a new question arrives while the message box has focus, the pill reopens on the old answered one.
- A second path: when the newest question changes, the sheet jumps to the last question in the list, answered or not.
- When every question is answered, there is no unanswered one to land on; keep today's behaviour there unless the lead sees a better one.
- No tests cover this logic today; add them.

## Must not swallow

The look of the queue, how questions are pushed or answered, and the server side. Stepping back by hand to an answered question must still work.

## Ordering

Nothing waits on it and it waits on nothing.

## Decisions

### 1. Opening lands on the first unanswered question
**Decision:** Opening the queue always lands on the first unanswered question when one exists.
**Why:** In the human's words, landing on the last answered one "gets confusing".

## Build notes

Every way of opening (the pill, the shortcut, the queue opening itself for a new question) goes through the one `open()` in `useQuestionSheet`, so they cannot drift apart. Answers sent but not yet logged by the server count as answered. If the question in view is removed by the agent, the first unanswered one takes its place. With every question answered it opens where it was left. A new question never moves the human while the queue is open.

Tested at the hook, in `apps/web/test/question-sheet.test.tsx`. The existing scenario `chat/questions-waiting` reaches the state.

Known on main, not from this feature: two tests in `apps/web/test/thread-every-word.test.tsx` fail, stale since 96ca37a8.

## Review summary

- Shipped: 2026-12-14
- 2 commits · 3 files

### Review · drive review

- Outcome: dropped

- No findings
