## Purpose

The human keeps creating epics for small features, because an epic is the only obvious way to start work. This feature lets the agent, not the human, decide where new work goes, so a small task is just a feature and related work joins the epic it belongs to.

## Must not swallow

- A single standing orchestrator above the epics. It was considered again and rejected (below).
- The New screen's look, dot field and quick access ("A home screen worth opening").
- Closing and deleting epics ("Close and delete epics"). Only open epics are targets for routed work; if that feature has not merged yet, treat every epic as open.
- The sidebar's nesting and the "All features" page ("Epics hold their own work", which merges first).

## Decided with the human

The human asked (2026-11-22) whether "a single orchestrator that creates the epics would make sense", or "the epic agents themselves to be able to create another epic", and said: "I sometimes notice that I'm creating epics for small features (which is also another thing, does this really make sense? Or should there be some type for smaller tasks)?" Then (2026-11-23): "the orchestrator will just split things into very general cuts or if there's an epic that's related, just take the feature there ... This orchestrator can also decide whether this feature is small enough" and "I don't like having a specific group for all small tasks."

Agreed ("Yes this sounds good"): routing is the first turn of every new chat, with no standing orchestrator. The human types on the New screen, and the agent that answers reads the open epics and does one of three things:

- It fits an open epic: it says so and asks to send it there. One click, and that epic's agent picks it up. It never sends work to another epic silently.
- It is one small feature: it settles the brief with the human, creates the feature, and the chat never becomes an epic.
- It is bigger: the chat becomes an epic, as today.

A standing single orchestrator was rejected because every request would pass through one conversation and fill it, it would add a third level above epics, and routing needs no memory.

Small tasks in the sidebar: there is no "small tasks" group. A lone feature sits in the list as its own row, at the same level as the epics. The human is not fully convinced: "I'm still not fully convinced because I feel like this can be confusing. Maybe good UI can make it work though. We can test it". So show designs of the sidebar with lone rows among epics, and get the human's own yes before building.

Also agreed: an epic's agent that sees a request does not fit gives a one-click link that opens a new chat with the text filled in; it gets no tool to create epics. And a draft parked by a feature's agent joins that feature's epic (today it belongs to none).

## Understood

- A feature with no epic already exists in the data (`chatId` null) and shows under an "Other features" group once started; that group is what the lone rows replace.
- The routing rule belongs in the orchestrator's skill as a short rule (charter: rules, not procedures). The agent needs the list of open epics with their names; check what `get_project_context` already gives it.
- The grill that settled a lone feature's brief happens in a chat that then does not show as an epic; the brief carries what was decided.

## Open

- How the "send it to that epic" click works: a message to that epic's agent, or opening that epic with the text filled in.
- Where the chat that produced a lone feature stays reachable from, if anywhere.
- What a lone row looks like beside an epic row. The human decides from designs.

## Ordering

Waits on "Epics hold their own work" and starts by itself when that merges.

Involve me in: Everything

## Decisions

### 1. Routing is the first turn of every new chat
**Decision:** What the human types on the New screen is answered by an agent that reads the open epics and does one of three things: suggests sending it to an open epic it fits (never silently), settles a small feature's brief and creates it as a lone feature (the chat never becomes an epic), or becomes an epic as today.
**Why:** The human kept making epics for small features. Chosen over a standing single orchestrator, which would fill one conversation with every request and add a level above epics.

### 2. Lone features sit in the list beside epics
**Decision:** No "small tasks" group. A lone feature is its own row at the same level as the epics. Designs of this go to the human for their own yes before it is built.
**Why:** The human dislikes a group for small tasks, but is "not fully convinced" lone rows won't confuse: "We can test it".

### 3. Work that doesn't fit an epic goes out by link
**Decision:** An epic's agent that sees a request does not fit gives a one-click link that opens a new chat with the text filled in. It gets no tool to create epics.
**Why:** Agreed with the brief; keeps epic creation on the New screen.

### 4. A draft parked by a feature's lead joins that feature's epic
**Decision:** Today such a draft belongs to no epic; it will belong to the parking feature's epic.
**Why:** Agreed with the brief.

### 5. "Send it to that epic" delivers
**Decision:** One click on the routing agent's suggestion delivers the human's own words into that epic's chat as their message, opens that epic, and its agent starts on it. The short New chat that only did the routing is thrown away.
**Why:** The human chose "Deliver" (2026-11-23) over opening the epic with the text prefilled for a second click to send.

### 6. A lone feature's New chat is kept, hidden, behind a link
**Decision:** When the New chat settles a small feature and creates it, that chat stays out of the sidebar and the epics list. The feature's Details page links to it ("Where this started").
**Why:** The human took this pick ("Alright this is fine", 2026-11-23) over throwing the chat away, which would lose the conversation for good.

### 7. Quick features get their own section under the epics
**Decision:** Features with no epic are listed in their own section, "Quick features", below the epics, as plain feature rows. Epics get an "Epics" heading over them when that section shows. Every epic is the same card, busy or idle: the one-line idle row is gone.
**Why:** The human rejected mixing lone rows among epics ("I don't think we can mix epics and features in the same section") and the one-line idle row ("messy and inconsistent"). From a design with three layouts (two sections, an Epics | Features switch, no lone features) they took two sections: "This is fine. But call the new section "Quick Features" so the user knows there are also features above but these are the small ones."
**Supersedes:** 2

### 8. "New" replaces "New epic"
**Decision:** The slot at the top of the list says "New", not "New epic", and sits above both sections, since its first reply can make a quick feature, an epic, or send the work to an open epic. Its look is chosen from designs.
**Why:** The human: "maybe we have to change how the "New epic" button looks since it's a router now".

### 9. "New" is the Ask box, a door to the New screen
**Decision:** "New" at the top of the sidebar is a small box asking "What are we building?". Hovered, it types example requests and shows where each would go. Clicking it, or starting to type in it, opens the New screen with its full composer (long text, paste, images), carrying over what was typed. The box never holds a message itself.
**Why:** The human liked the Ask look over "Homes" and "Halftone", but worried it was impractical for long text, images, or overruling a suggestion. A door answers the first two: "Alright this can work".

### 10. The routing reply always offers every choice
**Decision:** When the New chat's agent suggests where the work goes, its reply shows the other choices beside the suggestion (for example "Send to Sidebar Cut", "Make it a new epic", "Quick feature"). The one the human clicks wins; saying so in words works too.
**Why:** The human: "I don't want the action that was recommended (I want to create a new epic instead of route to the existing one)". Agreed with decision 9.

### 11. The routing reply is a card, one row per piece of work
**Decision:** The New chat's agent gets a tool of its own that proposes the routing as a card: one row per piece of work in the message, each with its proposed home (an open epic, a quick feature, or a new epic). A row expands to show what will be sent: the human's words for an epic, the short brief for a quick feature. Each row has a picker to change its home to any open epic, "Quick feature" or "New epic". Accepting the card carries out every routing at once. A new-epic row opens a new epic chat seeded with its piece. The New chat is thrown away when nothing became a quick feature; otherwise it is kept hidden as decision 6 says. Reading and accepting a quick feature's brief settles it; the agent may still ask in chat first.
**Why:** The human proposed it (2026-11-24): "the user can see everything at once (maybe clicking would expand to show the full text instead of just the title). Then if he accepts, the routings happen." One message often holds work for several homes, which a single question cannot route, and accepting does the routing itself rather than relying on the agent's follow-up tool calls. The per-row picker keeps decision 10's "every choice". Agreed: "Agreed. Do it".
**Supersedes:** 10

### 12. Notes triage goes through the router
**Decision:** "Triage notes" opens a New chat with the notes in it, and the routing card gets one row per note. Accepting routes each note to its home and marks it handled. This replaces today's triage, which makes one epic hold every note's work.
**Why:** The human (2026-11-24): "instead of forcing all notes to be triaged in one epic, the notes pass through this router and each note gets routed correctly." First kept as an idea for later; folded into this feature once the card made it the same mechanism ("this would fold the triage thing here too"). Agreed: "Agreed. Do it".

### 13. After the card: you land where the work went
**Decision:** Accepting the routing card closes the New chat. When everything went to one place, you land there: the epic's chat with your words already sent, the quick feature's page, or the new epic. A lone new-epic piece turns the New chat itself into that epic, so the conversation carries on. When the work went to several places (or nowhere, every note dismissed), you land on a fresh New screen with a pop-up, "3 pieces routed" or "6 notes routed", listing each piece and where it went; each row opens its place. The pop-up fades after about 10 seconds unless hovered. The places that received work glow twice in the sidebar. No "routed" record stays in the chat.
**Why:** The human: "I assume it just closes the routing page", then approved the design ("Yes this is good. Go for it", 2026-11-24). Chosen over landing on the first destination, which would be arbitrary.

### 14. A New chat still routing is a thin line, not an epic
**Decision:** Until its routing card is accepted, a New chat stays out of the Epics list. It shows as one thin line under the Ask box, "Routing: CSV export…" (a triage chat: "Routing: 3 open notes"), which opens the chat and disappears once the work is routed. The routing card's pickers leave such chats out too.
**Why:** Built first, a New chat waiting on its card showed as an epic card, which it is not yet. The human took the lead's pick (2026-11-25): "Go with your recommendation".

### 15. The Ask box wears a New chat still routing
**Decision:** No separate "Routing:" line. While a New chat waits to be routed, the Ask box shows its first words in place of "What are we building?", with "Waiting for you · where it goes" under them ("+1 more" when another waits; the older ones stay on the Epics page). A click opens that chat; typing or pasting into the box still opens a fresh New screen, and the Create menu gets a "New" item for a fresh one. Words left unsent on the New screen keep the box's face over a waiting chat. Inside the routing chat the box steps out, as on the New screen.
**Why:** The human: "Why would we need another button? Maybe just show the text instead of "What are we building" or something..", then "Try that" to the lead's details.
**Supersedes:** 14 (only the separate line; such a chat still stays out of the Epics list and the pickers)

## Build notes

- **Contract** (lead, `packages/core/src/thread.ts`): `RouteHome` (epic | quick | new | dismiss), `RoutePiece`, `RoutedPiece`, `RouteLanding`, `RouteInput`/`RouteResult` for `thread.route`; events `routing_proposed` and `routing_done`; `view.routing` holds the open card and makes the thread `waiting` once its turn ends.
- **Routing server** (worker, on its own): the `propose_routing` tool for New chats, `thread.route` carrying out the card, hidden kept chats (decision 6) and "where this started", open epics in `get_project_context`, lead drafts joining their feature's epic (decision 4), notes triage through the router, and the skill's routing rule beside its model/effort rule.
- **Routing UI** (worker, with you): the Ask box in the sidebar and the New screen, "New" replacing "New epic" everywhere, the routing card docked from `view.routing`, the landing, pop-up and sidebar glow (decision 13), the epic agent's `new:` link, and the "Where this started" row. It builds to the two approved designs (`/preview/lone-features.html`, `/preview/routing-reply.html`).
- **Review**: one drive review once both land.

## Review summary

- Shipped: 2026-11-25
- 32 commits · 70 files

### Review · drive review

- Outcome: dropped

- **A New chat already routed to a quick feature is still treated as "still routing": the Ask box steps out in it and wears its "Waiting for you" face** (defect, low) — fixed: 44cbe688: a hidden chat's entry carries `hidden`; isRouting is false for it, and the sidebar leaves it out of epics, routing and the epic count. Tested in epics.test.ts and routing.test.ts.
- **Every New chat opens with "Runcastle · Started this epic", even one that becomes a quick feature or is thrown away** (defect, low) — fixed: 44cbe688: opening line is "Started a New chat"; the column is labelled "New chat" while drafting or while a New chat is in front, "Epic chat" otherwise. Tested in project-drive-workspace.test.tsx.
- **The card's picker and the server disagree on which epics are open: an unnamed epic holding features is offered but would be refused** (observation, low) — open
- **Not driven: the epic agent's new: link, a lead's parked draft joining its epic, a multi-place pop-up with the sidebar glow, and "+1 more"** (observation, low) — open
