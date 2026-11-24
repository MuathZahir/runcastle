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

## Ideas for later

- **Notes triage through the router** (the human, 2026-11-24): "this would be a very intuitive place to add notes triaging. So instead of forcing all notes to be triaged in one epic, the notes pass through this router and each note gets routed correctly." Today "Triage notes" opens a project chat, which becomes one epic holding every note's work. Lead's view: right idea, as a follow-up feature once this one ships, since it reuses this feature's routing and delivery. It needs its own reply shape: one list of notes, each with its proposed home and a way to change it, sent with one click, not a choice row per note.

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
