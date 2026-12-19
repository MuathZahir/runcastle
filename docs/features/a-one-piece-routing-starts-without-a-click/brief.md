## Purpose

In a New chat, the agent's first reply is a routing card: one row per piece of the human's message, each with a home (an open epic, a quick feature, or a new epic). Nothing starts until the human clicks accept. When the message is one piece of work, that click adds nothing: there is nothing to sort. This feature removes it.

## Decided with the human

The human's words (2026-12-18):

> when I'm in a routing chat and I just tell the agent to fix one thing, meaning the agent would just route me to one epic or one feature, then it should just start this epic or feature directly in this chat so that I don't have to click the start epic in the routing card. I think that would make more sense if it's just one task or one type of task.

- **What:** a routing with a single piece starts by itself.
- **Where:** the New chat and its routing card.
- **Who:** every runcastle user.

## Understood (the orchestrator's reading, not yet the human's yes)

The card does three jobs besides the click, and each needs an answer before the click can go:

1. **The branch for new work.** ADR-0026 says runcastle never guesses it silently: when no branch is remembered, or the remembered one is gone, or the two candidates differ, the card cannot be accepted until the human picks. The orchestrator's pick: start by itself only when a branch is already remembered and still exists; otherwise show the card as today.
2. **Changing the home.** The human can move a piece to another home on the card. With no click, a wrong home has already happened: a message sent to another epic, or a quick feature started.
3. **The model and effort of a quick feature**, which the human can change on the card.

The orchestrator's pick on 2 and 3: the routing still shows in the chat as a record of what started and where, with a link to it. What the human can still change after the fact is open.

## Open, for this feature's own grill

- Which homes start by themselves: a new epic (this chat becomes it; cheap to undo), a quick feature (a lead starts and spends tokens), an open epic (the words land in another chat). All three, or only some?
- What the human sees in place of the card, and whether anything on it can be undone or changed.
- Whether a setting turns this off, or it is simply how runcastle works.
- "One type of task": does a message with several pieces that all go to the same home count as one? The orchestrator's reading is yes, but the human has not said so.
- Notes triage (cards built from project notes): the orchestrator's pick is to leave it as it is, since a dismissed note is a decision.

## Must not swallow

- Cards with pieces going to more than one home: unchanged.
- The branch rules of ADR-0026: they hold. This feature never picks a branch for the human.
- Any redesign of the card itself.

## Where to look

The accept step is `routeCard` in `packages/server/src/services/routing.ts`; the agent's tool is in `packages/server/src/mcp/routing-tool.ts`; the card is `apps/web/src/components/chat/thread/RoutingCard.tsx`; the orchestrator's rule 6 is in `packages/skills/packs/runcastle/skills/project/SKILL.md`.

## Ordering

Nothing waits on it and it waits on nothing.

## Decisions

### 1. A one-piece routing starts by itself
**Decision:** When a New chat's message routes to a single home, the work starts with no click on the routing card. What, where and who are as the brief's "Decided with the human" records them: the New chat and its routing card, for every runcastle user.
**Why:** The human's words: "it should just start this epic or feature directly in this chat so that I don't have to click the start epic in the routing card."

### 2. All three homes start by themselves
**Decision:** A new epic, a quick feature and an open epic all start without the click. A quick feature starts on the model and effort the agent picked.
**Why:** Chosen over "new epic only" and "everything but quick features". A wrong start is visible at once and can be stopped.

### 3. The screen takes you where the work went
**Decision:** Same landing as Accept today, without the click: the quick feature's chat or the open epic's chat; a new epic stays in this chat, which becomes it.
**Why:** Chosen over staying in the New chat with a "Started X" link, which would bring a click back.

### 4. No remembered branch: the card shows as today
**Decision:** New work (a new epic or quick feature) starts by itself only when the project's remembered starting branch still exists. With none remembered, or the remembered one gone, the card shows as today, branch picker and all. Sending to an open epic needs no branch, so it always starts by itself.
**Why:** ADR-0026: runcastle never picks a branch for the human silently.

### 5. Several pieces to the same open epic count as one
**Decision:** When every piece goes to the same open epic, the routing starts by itself. Pieces split across two or more homes keep the card, unchanged.
**Why:** The human's "one task or one type of task": nothing is being sorted, so the click adds nothing.

### 6. No setting turns it off
**Decision:** It is simply how runcastle works.
**Why:** One less thing to understand; a wrong start is cheap to stop. A setting can come later if it bites.

### 7. Notes triage keeps its click
**Decision:** A card built from project notes always waits for the click, even with one note.
**Why:** That card is a call on each note the human wrote earlier (set aside dismisses it), so the click is the point.

## Build notes

The agent still calls `propose_routing`; nothing about how it routes changes. At propose time the server decides whether the card starts by itself (not a notes card, every kept piece to one home, and for new work a remembered branch that still exists) and marks the proposal `auto`. It cannot accept inside the tool call: accepting stops or hides the New chat's own agent, so the accept runs when the agent's turn ends, through the same accept path as the click. A turn the human stopped, or an accept that fails, re-proposes the same pieces unmarked, so the ordinary card comes back.

The web shows a marked card as busy ("Starting…") while the turn runs, and when an auto routing it saw open finishes, it lands the human where the click would have. Only a card seen open in that screen lands, so reopening an old New chat by "Where this started" never moves anyone.

The orchestrator skill is unchanged: it sits at its size budget, and `propose_routing`'s own reply tells the agent the card starts by itself.

Tests sit at the routing service (which cards qualify, the turn-end accept, the fall-back) and the card's component test (busy state, landing once).

## Review summary

- Shipped: 2026-12-19
- 12 commits · 11 files

### Review · drive review

- Outcome: dropped

- **While the card says "Starting…", the New chat has no Stop button and no usable input** (defect, medium) — fixed: The "Starting…" card now has a Stop button while the agent's turn runs; it cancels the turn, and the server puts the ordinary card back for a click. Fix commit: "fix(routing): a card starting by itself can be stopped, and says it starts by itself".
- **A "Starting…" card still says "Nothing moves until you accept"** (defect, medium) — fixed: The line under a self-starting card now reads "Starts by itself when the agent finishes". Same fix commit.
- **A project that has never accepted a card still needs the first click, even with only one branch** (observation, low) — open
- **The routing agent picked "Minimal" effort for Sonnet, and the lead's chat shows "High"** (observation, low) — open
- **No scenario reaches a card that starts by itself** (observation, low) — open
