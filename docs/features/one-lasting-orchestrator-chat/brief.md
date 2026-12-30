## Purpose

Today every new request opens a New chat whose first reply must be a routing card, and then the chat goes away or becomes an epic. Even a plain question gets a card. Replace that with one lasting orchestrator chat per project: the human talks to it, it answers, and it creates work only when the work needs it. ADR-0027 (`docs/adr/0027-one-lasting-orchestrator-per-project.md`) records the decision; read it first.

## The human's words (2026-12-30)

- "The reason we removed the project-scoped orchestrator was because we don't want to overload the context. Now that autocompact is much better, do you think we can just turn the routing to an actual orchestrator that creates the tasks, I can ask questions, etc.."
- "Obviously keep epic chats... The orchestrator will do the work of the router without it being very restricted. It doesn't have to create epics, features, etc.. for a question or something small."
- "Drop the card. Make sure that the orchestrator has all the tools needed (to talk to the epic and tell it of new work, or create a new epic, create a feature, etc.. The same functions that the router did)."

## Decided with the human

- **What:** one lasting orchestrator chat that answers questions, does small jobs that change no code (check a log, run a command, save a note), and starts work.
- **Exactly one per project.** It replaces New chats. No side chats.
- **Where:** the same spot as today's "What are we building?" box at the top of the sidebar, on the phone too. The box opens the orchestrator's conversation. The New screen shows only while that conversation is empty. The box shows when the orchestrator is working or waiting for the human. The human settled the place, not the look: the look comes to them as a design before it is built.
- **Who:** every runcastle user.
- **Every code change is a quick feature**, even a one-line fix. It starts at once with no card. A tiny one can be set to merge itself once checks and review pass.
- **Big work is an epic with its own chat.** The orchestrator hands it over and does not follow it.
- **No routing card.** Clear work starts straight away, and the reply links each thing started or sent. Unsure where it belongs, or whether to start it: it asks. The human stays in the orchestrator chat instead of being moved.
- **No automatic messages to it.** It looks progress up when asked. Features and epics keep asking the human directly.
- **The branch rule of ADR-0026 stays:** when the project has no settled branch for new work, the human picks before the work starts.

The human also said yes to these, as part of starting this feature:

- It can send new work to an open epic in the human's own words, open a new epic with those words as its first message, start or park a quick feature, and sort the saved notes.
- It can read how any epic or feature is going.
- An epic's link for work that does not fit it (`new:`) opens the orchestrator with the text filled in.
- Existing epics stay as they are.

## Understood (from reading the code, not the human's decisions)

- Accepting a card is `routeCard` in `packages/server/src/services/routing.ts`. It holds the behaviour to keep: the human's words delivered to an epic as their message, a new epic named, cut and seeded, quick features saved first and started in the background with a failure said on the feature, notes marked with where they went.
- `create_feature` with `quick: true`, the draft tools and the note tools already exist. Missing as agent tools: send work to an open epic, open a new epic, and read an epic's chat or state.
- `create_feature`'s `quick: true` is described as letting an epic go of the feature; check it does the right thing from a chat that is no epic.
- The New chat works in a shared folder, `__new`, detached on the project's branch. A lasting chat stays there for weeks, so the folder must follow the branch as it moves, or its answers about the code go stale.
- The code tells a New chat from an epic by its name and features (`epicIsOpen`, `isEpic`). The orchestrator must never count as an epic, and creating a feature must not turn it into one.
- News about features with no epic must not wake it, including the "nothing is running" notice.
- The orchestrator's skill (`packages/skills/packs/runcastle/skills/project/SKILL.md`) serves both kinds of chat, and its rule 6 is the routing card. It sits at a size budget.
- Preparing a new project, and "Where this started" on quick features made by old New chats, both lean on New chats today.
- The site and README may describe the routing card. Report what you find; changing them is not this feature.

## Must not swallow

- Epics: their chats, branches, pages and merge flow.
- How quick features and leads work once started.
- The compaction settings.
- `CONTEXT.md` and `docs/adr/`: the epic updates the charter when this merges.

## Open, for this feature's own work

- The look of the sidebar box and the orchestrator's screen, including the empty state: a design for the human's own yes.
- How the human picks the branch when none is settled, now that the card is gone, and where they can see and change it. Include it in the designs.
- What happens at the upgrade to a New chat left open or waiting on a card: nothing the human typed may be lost.
- How the orchestrator's chat is marked in the data so there can only be one per project.

## Testing

Drives of runcastle start from the installed version. Try this by hand-starting this branch's server on a scratch data folder.

## Ordering

Waits on nothing, and nothing waits on it.

Involve me in: Designs and result
