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

## Decisions

Check first: 5, 6, 7, 8

### 1. One lasting orchestrator chat per project
**Decision:** Each project has exactly one orchestrator chat. It replaces New chats, there are no side chats, and it opens from the box at the top of the sidebar, on the phone too. The box says when it is working or waiting. The New screen shows only while the conversation is empty.
**Why:** The human's words in this brief, under "Decided with the human".

### 2. It creates only what the work needs, with no card
**Decision:** It answers questions and does small jobs that change no code. Every code change is a quick feature that starts at once. Big work becomes an epic with its own chat, which it hands over and does not follow. Clear work starts straight away and the reply links it; when unsure, it asks. It can send work to an open epic in the human's own words, open an epic, start or park a quick feature, and sort notes.
**Why:** The human's words in this brief.

### 3. Nothing messages it by itself
**Decision:** No news of merges or stuck features reaches it. It looks progress up when asked, and features and epics ask the human directly.
**Why:** The human's words in this brief.

### 4. The human picks the branch when none is settled
**Decision:** With no settled branch for new work, nothing starts until the human picks one.
**Why:** ADR-0026, kept by the human in this brief.

### 5. The branch lives in the orchestrator's top bar, and is asked for in the chat
**Decision:** The top bar names the branch new work starts from, with a menu to change it, as an epic's bar names its target. When work is about to start and no branch is settled, the orchestrator asks with a normal question card whose choices are the likely branches; the top bar shows "Pick a branch" meanwhile. Either way of picking saves it as the project's branch and lets the waiting work start.
**Why:** With the card gone the branch needs a place that is always in sight, and the question reaches the human wherever they answer questions. Chosen over keeping it only in Settings, which ADR-0026 calls out of sight.
**Decided without you.**

### 6. What the home showed moves to the side panel once you have written
**Decision:** Opening a project on a computer lands on the orchestrator. While its conversation is empty it is today's home. After the first message, "While you were away" and "Waiting on you" move to an Overview view in the panel beside the chat, next to Notes; on the phone, a line in the chat's "…".
**Why:** Those two exist only on the empty screen today, and a lasting chat is empty once. Chosen over dropping them.
**Decided without you.**
**Worth knowing:** The home with its dots is seen once per project; after that, opening a project shows the conversation with an Overview beside it.

### 7. At the upgrade, a New chat left open ends and its words become a note
**Decision:** The orchestrator starts as a new, empty conversation. Each New chat that never went anywhere ends: it stays readable but takes no more messages. What the human wrote in it is saved as an open note, which the orchestrator can sort. Words typed but not sent show in the orchestrator's message box. Epics, and New chats the human named, stay as they are.
**Why:** Nothing typed may be lost, and leaving those chats writable would make them side chats. Chosen over turning the newest New chat into the orchestrator, which would start its lasting memory with one unrelated request.
**Decided without you.**
**Worth knowing:** Requests waiting on a card at the upgrade turn into open notes instead of starting; sort them from Notes. Old chats whose text Claude Code has already deleted end too, even one you may have named, since nobody can read them or tell who named them; they keep their title.

### 8. Work merges itself only when you say so
**Decision:** The orchestrator sets a quick feature to merge itself only when the human says so, for that piece or as a standing rule. It may offer it for a tiny one. Otherwise the project's own "Involve me in" setting applies.
**Why:** Merging without a look is the human's to give away. Chosen over letting the orchestrator judge what is tiny.
**Decided without you.**

### 9. The human's words reach an epic only if the human wrote them
**Decision:** What the orchestrator sends to an epic as the human's message must be text the human wrote in this chat or in a note; runcastle checks it and refuses anything else. Anything the orchestrator adds goes separately, marked as its own.
**Why:** An epic treats the human's message as their approval, and there is no card to check it on any more. Chosen over trusting the orchestrator to copy faithfully.
**Decided without you.**

### 10. Setup, drives, notes and the icon all happen in the one chat
**Decision:** "Start the project", "Set up drives", "Triage" and "Draw icon" ask the orchestrator in its one chat instead of opening another. While it is working, the request waits its turn. Its messages have no "Branch from here", since that would make a second chat.
**Why:** Exactly one per project. Chosen over keeping separate chats for setup.
**Decided without you.**

## Build notes

- **Approach:** a session row carries an orchestrator mark, with a database rule allowing one per project. Asking for a new chat returns that one. Epic code asks "is this the orchestrator?" from the mark, never from the chat's name or features.
- **Who builds:** worker "Orchestrator server" (on its own) builds the data mark, the single chat, its agent tools, the branch rule, the upgrade step, its briefing and its skill. The lead designs the screens (`SidebarOrchestrator`, `NewWorkBranch`, `OrchestratorOverview`, page `apps/web/preview/orchestrator-chat.html`), and after the human's yes wires them, deletes the routing card's screens, updates the web tests and the scenarios.
- **Tested at:** the services and the agent tools (one chat per project, human's words checked, start refused with no branch, upgrade keeps words); the rendered sidebar box and top bar; scenarios for the empty chat, a branch owed, and an upgraded project.
- **Order:** the routing card's server code stays until the web stops calling it, then goes in the lead's wiring.
- **Shared component changed:** the phone's branch sheet moves out of the epic's bar (`EpicMainBar.tsx`) so both use it.
- **Left out:** the site (`site/index.html:581`) and README (`:91`, `:176-180`) still describe the first chat the old way; `CONTEXT.md` and the ADRs are the epic's to update.
- **Server built and tried live:** with a real agent on a scratch project it answered a question and created nothing, asked for the branch, started a quick feature after a pick in the top bar, opened an epic on the human's exact words, and looked the epic up. The try found one bug, fixed: a top-bar pick was ignored when the orchestrator had asked before trying to start.
- **Refused now:** starting a feature from the app with no base branch, while the project has no settled branch. It used the checkout's branch before. The screens must show that refusal.
- **Design approved and wired:** the human approved the box, the top bar's branch and the Overview with the Approve button. Every screen now opens the one chat, and the routing card is gone from the server and the web; the old routing event types stay readable.
- **Ended chats** sit on the Epics page's Archived shelf, read "Ended", and can only be exported. Under Completed they would have looked like finished epics.
- **Command palette:** its "Epics" action opened a New chat; it is "Orchestrator" now.
- **Scenarios:** `orchestrator/` replaces `routing/`: a chat under way, a branch not picked, gone, or only on origin, a project after the upgrade, and a quick feature that could not start.
- **The notes demo clip** (`scripts/social-studio/clips/notes.mjs`, filming the `clip-notes` preview) still shows the routing card. Left as it is: it is a finished film, to be remade when wanted.
- **Tried in a browser** on a hand-started server, desktop and phone, with a real agent woken once by a pick in the top bar. Fixed from it: the palette's "Orchestrator" row reopened the epic you were on; a phone could not reach its notes once the conversation had begun, so its Overview lists them; and the phone's Epics heading ran into "Select" (older than this feature).
- **The orchestrator without its memory:** Claude Code deletes old transcripts, and this chat is meant to outlive them. An agent that starts it without its conversation is now told how the talk ended, with the last messages, questions and answers (`threads/recent-talk.ts`). The review found it: in a seeded chat, a branch picked in the top bar woke an agent that did not know what was waiting.
- **Left as it was:** "Branch into a new chat from here" on an epic's message still makes a second chat, listed under Epics. Epics' chats are not this feature's.

## Review summary

- Shipped: 2026-12-31
- 25 commits · 180 files

### Review · drive review

- Outcome: handed-back

- **Picking a branch in the branch-owed scenario does not start the waiting fix: the agent says nothing was waiting** (defect, medium) — fixed: 066854b8: an orchestrator that starts without its conversation is told how the talk ended, so it knows what waited. 3655ce1a: the scenarios ask for a change the demo app can take. Tried with a real agent on branch-not-picked: a top-bar pick started the waiting fix from main.
- **An epic chat's "Branch into a new chat from here" still creates a second writable chat outside the orchestrator** (observation, low) — open
