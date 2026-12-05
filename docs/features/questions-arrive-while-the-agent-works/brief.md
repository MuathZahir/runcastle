## Purpose

Grilling is slow for the human. Their words: "usually during a grilling session, I answer one question from the agent, then have to wait till it asks the next (I go doomscrolling). What if we can make this a little more async. The agent just "pushes" questions to the user, the user "pushes" the answers. The agent can ask more questions as he's receiving the answers. So the value of the grilling session isn't gone but the user is constantly working and things move faster."

Today an agent asks one question, ends its turn and sits idle until the answer comes. It cannot post a question and keep working, because text it writes in the middle of a turn folds away. Half the mechanism already exists: the human's typing already reaches a busy agent mid-turn (steering; see `epic-messages-reach-a-busy-agent-at-once` and `test-drive-notes-reach-a-busy-agent-right-away`).

The one real risk: a grill is valuable because later questions build on earlier answers. A pushed question must not hang on a still-open one, and the agent must be able to withdraw a question an answer made moot, so the human never answers a stale question.

## Decided with the human (2026-12-04)

- **What:** a way for the agent to push questions as it has them and keep working; the human pushes answers back, in any order, and each reaches the agent at once. The agent adds questions as answers come in.
- **Not a grilling phase.** The human: "I think it shouldn't be a grilling "phase". Maybe we just give a push question tool or something. We can explore this in the feature." So it is a tool an agent can use whenever it has a question, not a mode the chat enters.
- **Where it shows:** not a vertical board ("which would be overwhelming"). The human: "I want something similar to the question UI we already have that appears in place of the input text box. Maybe we can even reuse it.. But for grilling there might be more context to each question, so maybe it needs some body text or something for each. Not sure.. You can create designs and I'll see what works." So: a dock in place of the message box, one question in view at a time, with room for each question's context.
- **Designs:** make several dock designs in design mode; the human picks.
- **Who:** the human, in feature chats and epic (orchestrator) chats. Workers are out.
- Level Everything; it changes how agents behave and the human picks the design.

## Understood (orchestrator's reading, 2026-12-04 — verify)

- The existing dock is `apps/web/src/components/chat/thread/AskDock.tsx`: it docks where the composer is, shows numbered choices, already pages between questions with arrows, and its last choice takes the human's own words. It has no body text per question, no way for questions to arrive mid-turn, and no withdraw.
- "One question at a time" is only a written rule, in the lead's skill (rule 3) and the orchestrator's skill (rule 3), both in `packages/skills/packs/runcastle/skills/`. Both need rewording to use the new tool.
- `questions-are-written-in-the-reply` decided every question is written in full where the human reads it, and `wait_for_you`'s `why` stays a short label. A pushed question must carry the full question and its recommendation; keep that decision true.
- The human prefers questions with a recommendation in prose over pick-one widgets during grilling.

## Must not swallow

- How runcastle's own notices (handbacks, news, restarts) reach agents.
- Removing or renaming `wait_for_you` or its `why` label, or how "needs you" shows in the sidebar.
- Workers' way of asking.
- A general redesign of the message box.

## Open (for this feature's grill)

- The dock's design: body text, recommendation, how several pending questions show without overwhelming, how the human still sends a free message while questions wait.
- How questions reach the human's attention: does a pushed question raise "needs you" and ping the phone, and when.
- How the agent withdraws or rewrites a question an answer made moot, and what the human sees.
- What the agent does when it runs out of work while questions are open (end its turn; each answer wakes it).
- Whether answers are delivered one by one or can be sent together.
- How it behaves on the phone and on runtimes that cannot steer (Codex).
- Whether to reuse the AskUserQuestion dock or build a sibling beside it.

## Ordering

Nothing before it; nothing waits on it. The only feature of the epic "Async Grilling" so far.

Involve me in: Everything

## Decisions

### 1. A tool, not a phase
**Decision:** An agent pushes a question whenever it has one and keeps working; the human pushes answers back in any order and each reaches the agent at once. The chat never enters a "grilling" mode.
**Why:** The human: "I think it shouldn't be a grilling "phase". Maybe we just give a push question tool or something."

### 2. Questions show in a dock in place of the message box
**Decision:** Pushed questions show where the message box is, one question in view at a time, with room for each question's context. Not a vertical board of questions.
**Why:** The human found a board "overwhelming" and asked for "something similar to the question UI we already have that appears in place of the input text box".

### 3. For the human, in feature chats and epic chats
**Decision:** Feature leads and epic (orchestrator) agents can push questions. Workers cannot.
**Why:** Decided with the human in the brief.

### 4. A pushed question is prose first
**Decision:** Each question carries a short title, a few sentences of context, and the agent's recommendation with its reason. The human answers with one key for "go with your pick", or types their own words. Numbered choices appear only when the question really is one of a few.
**Why:** Most grill questions are "here is my pick, agree or correct me", and the human prefers a recommendation in prose over a pick-one widget. Chosen over today's dock shape, always numbered choices, with a body text added.

### 5. Open questions mark the chat at once; the phone is pinged only when the agent has stopped
**Decision:** The first open question marks the chat in the sidebar as needing the human, with a count of open questions, until none is open. The phone is pinged once, only when the agent has run out of work and stopped with questions still open. Nothing pings while it keeps working.
**Why:** A ping is worth the human's attention only when work has stopped for them; a grill of eight questions must not be eight pings. Chosen over a ping on every question, and over a ping on the first question of a batch.

### 6. No withdrawing; the human can skip a question
**Decision:** The agent cannot take a question back or rewrite it. It pushes only questions that do not hang on an unanswered one. A question that no longer applies, the human skips with a Skip button; the agent is told it was skipped, so it stops waiting on it.
**Why:** The human: "The agent should be asking questions that don't depend on the unanswered ones. If there's a question that's not applicable the user can just choose not to answer the question (maybe we add a button to skip a question or something). Isn't that simpler?" Chosen over a withdraw and rewrite tool for the agent.

### 7. The human can change an answer; the agent is told
**Decision:** Answered and skipped questions stay reachable in the dock. The human can go back to one and answer it again, and the agent gets the new answer as a change, at once.
**Why:** The human (2026-12-05): "we should also add the ability to go to an answered question and change the answer (which would send another notification to the agent that the answer was changed."

### 8. The agent can remove a question, with a reason
**Decision:** The agent can remove an open question that an answer (often a changed one) made pointless. It gives a one-line reason; the question leaves the sheet and the chat shows a line saying it was dropped and why. It cannot rewrite a question; it asks a new one instead. This narrows decision 6: the human still skips, and the agent can now also remove.
**Why:** The human, once answers could change: "Maybe we do have to add a tool so the agent can remove questions now though." Asked again on 2026-12-05: "Yes, add the remove tool".

### 9. Pushing is the one way leads and orchestrators ask
**Decision:** For feature leads and orchestrators, the push-question tool replaces both Claude Code's built-in question tool (blocked in their sessions) and the habit of writing a question in the reply and raising "needs you". The skills' "one question at a time" rule is reworded to push questions. The "needs you" flag stays for waits that are not questions (try a drive, approve a design); the old choice dock stays for permission prompts and other tools' forms.
**Why:** One way to ask, and none of them stops the agent. The human: "Yes" (2026-12-05).

### 10. The focus sheet, in the message box's place
**Decision:** Open questions show as a sheet in the message box's place, one question at a time: a segmented bar on top (click a segment to go to that question; white = here, accent = answered, grey = skipped), the question and its markdown context, numbered choices when it has them, one answer field whose placeholder is the recommendation, and Skip. The field always holds the focus: Enter takes the recommendation (or keeps your answer when you come back), typing then Enter sends your words, a digit then Enter picks a choice, ← → move between questions while the field is empty, Ctrl/⌘+Backspace skips, Esc goes back to the message box. Closed, a pill over the message box counts them, and Ctrl/⌘+↑ or a click reopens it. No blur, no animation, no captions on the keys; the sheet has a height cap and only its body scrolls. Design: `apps/web/preview/pushed-questions.html`.
**Why:** The human picked the focus sheet among four concepts and shaped it over several rounds (2026-12-05), then approved it in the Design tab.

### 11. A finished round clears
**Decision:** Once every question is answered or skipped and the agent's turn ends, the round clears: the sheet and the pill go away, and the next pushed question starts a fresh bar. Until then any answer can still be changed. The answer lines stay in the chat.
**Why:** The lead's pick, so the bar does not grow with every grill; the human: "Alright" (2026-12-05).

## Build notes

- The agent's reason for its pick goes in the question's context. The tool has no separate reason field, since the approved sheet shows no "Recommended" line and a field nobody sees would be wasted words.
- The UI's state lives in `useQuestionSheet` (`apps/web/src/components/chat/thread/QuestionsDock.tsx`); `ThreadColumn` puts the sheet or the pill around the message box, after asks, routing cards and closed chats.
- Scenario: `.runcastle/scenarios/chat/questions-waiting.ts`, a feature whose lead stopped with three questions open.

## Review summary

- Shipped: 2026-12-05
- 21 commits · 39 files

### Review · drive review

- Outcome: dropped

- **The agent's reason for its recommendation is never shown to the human** (defect, medium) — fixed: a16d4542: the human removed the "Recommended: why" line from the approved sheet, so the reason now goes in the question's context. push_question has no separate why field any more, and its context description asks for the pick's reason.
- **The pill says "All 4 answered" when one of the four was skipped** (defect, low) — fixed: a16d4542: the pill reads "3 answered, 1 skipped" (or "All N skipped") when skips are among them.
- **No scenario reaches a listed chat with questions waiting, so the sidebar's "needs you · 3 questions" can't be seen** (observation, low) — open
