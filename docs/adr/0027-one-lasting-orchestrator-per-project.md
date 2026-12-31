# ADR-0027: Each project has one lasting orchestrator chat, and routing cards go

- **Status:** accepted (2026-12-30); in force since
  `one-lasting-orchestrator-chat` merged into the epic on 2026-12-31.
- **Deciders:** Muath + the orchestrator, in the epic "Standing Orchestrator"
- **Amends:** ADR-0026 (where it speaks of the routing card); CONTEXT.md decisions 6 and 18
- **Replaces:** decisions 1, 5, 6, 11, 13 and 15 of
  `docs/features/new-work-finds-its-own-home/brief.md`, and all of
  `docs/features/a-one-piece-routing-starts-without-a-click/brief.md`

## Context

Since November 2026 every new request opens a New chat whose first reply must be a
routing card, after which the chat goes away or becomes an epic. A lasting orchestrator
was turned down twice then (2026-11-09 and 2026-11-23): it would fill one conversation
with unrelated work, it would add a level above epics, and routing needs no memory.

Chats now compact at the size the human sets, and an agent compacts its own chat between
pieces of work, so a full conversation is no longer the blocker. And the human wants more
than routing: "do you think we can just turn the routing to an actual orchestrator that
creates the tasks, I can ask questions, etc..". A New chat answers even a plain question
with a card.

## Decision

1. **Each project has exactly one orchestrator chat, and it lasts.** It replaces New
   chats. It opens from the box at the top of the sidebar.
2. **It creates only what the work needs.** It answers questions and does small jobs that
   change no code itself. Every code change, however small, is a quick feature. Big work
   is an epic. The human: "It doesn't have to create epics, features, etc.. for a question
   or something small."
3. **Epics keep their own chats.** The orchestrator hands big work over and does not
   follow it, so it is not a level above epics.
4. **There is no routing card.** Clear work starts at once and the reply links it; when
   the orchestrator is unsure where something belongs or whether to start it, it asks. It
   can do all the card did: send work to an open epic, open an epic, start or park a quick
   feature, and sort notes.
5. **It gets no automatic messages.** It looks progress up when the human asks. Features
   and epics keep asking the human directly.

ADR-0026's rule stands: runcastle never picks the branch for new work silently. With none
settled, the orchestrator has the human pick before the work starts. The branch shows in the
orchestrator's top bar, where the human can change it.

## Consequences

- One chat takes one turn at a time: a message sent while it works waits its turn.
- Its older talk is summarized over time. What was decided lives in briefs, ADRs and
  runcastle's records, not in its memory.
- It owns no branch, so it writes no charter or ADR; an epic does.
