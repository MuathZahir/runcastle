## Purpose

Work comes up in an epic's chat that does not belong to that epic. Today the epic's agent can only create features of its own epic, so such work lands in the wrong place. In the App Speed epic (2026-12-02) the agent promised the human a feature "outside this epic", then found it could not make one: "An epic always knows its parked features" sits in App Speed though it is not speed work, and it holds up closing the epic.

## Decided with the human (2026-12-02)

- What: an epic's agent can create a quick feature, meaning a standalone feature with no epic. The human's words: "Create another feature that allows epic agents to create quick features (that are standalone features without epics)".
- Where: the tool an epic's agent creates features with, and whatever follows from a feature having no epic.
- Who: every epic's agent, for every runcastle user.
- Nothing else is decided. This changes what agents may do, so the human settles the open points in this feature's chat before anything is built.

## Understood (read from the code — verify)

- Quick features already exist. A New chat's routing card can send a piece of work to `{ kind: "quick" }`: a feature created with no epic, cut from the base branch (`packages/server/src/services/routing.ts:140-260`, `packages/server/src/mcp/routing-tool.ts`). A quick piece carries a model and effort.
- An epic agent's `create_feature` always makes the feature the epic's and cuts it from the epic's branch; its description says "It is your epic's feature." (`packages/server/src/mcp/server.ts`, around lines 1813-1972 and 3074-3099). `propose_routing` is the only path to a quick feature.
- `services/features.ts:204` notes which features have no holder: "New feature, a quick feature and a draft a feature's agent parks".
- Charter decision 18: an epic's agent creates, starts, reads and messages its own features, and never takes another epic's. A feature with no epic is cut from the base branch (decision 6).

## Open (for the human, in this feature's chat)

- Whether the quick feature starts at once or can also be parked.
- Whether the epic that created it hears anything afterwards (its merge, trouble), or lets go of it completely. With no epic it has nobody following it but the human.
- Whether the agent must have the human's yes for each one, as it does for starting any feature, or may park one on its own judgement.
- Whether a feature's lead should get the same choice when it parks a follow-up. Today a lead's parked draft either joins its epic or has none.
- A new option on `create_feature`, or reuse of the routing card the human already knows.

## Must not swallow

- "An epic always knows its parked features": telling an epic about drafts parked in it.
- Moving an existing feature out of an epic ("Move to an epic" is the human's).
- Any change to the routing card or to how a New chat routes work.

## Ordering

Independent. Created by the App Speed epic's agent, so it belongs to that epic until this very feature exists.

Involve me in: Everything

## Decisions

### 1. What, where and who
**Decision:** An epic's agent can create a quick feature: a standalone feature with no epic. It lives in the tool the epic's agent creates features with, and in whatever follows from a feature having no epic. Every epic's agent gets it, for every runcastle user.
**Why:** The human's words: "Create another feature that allows epic agents to create quick features (that are standalone features without epics)".

### 2. Same rules as the epic's own features, minus the epic
**Decision:** A quick feature follows the rules the epic's own features do. The agent may park one as a draft on its own judgement, and needs the human's yes to start one. It is one new option, "standalone, no epic", on the epic's existing create-feature tool. A started one is cut from the project's base branch, not the epic's.
**Why:** The human knows these rules already, so the agent gains no new power, and the routing card stays untouched. Chosen over quick features that can only be parked, which costs a click every time even after the human said start it.

### 3. The epic lets go of a quick feature completely
**Decision:** Once made, a quick feature is not the epic's in any way. The epic's chat keeps the one "created" line every created feature gets. After that the epic never hears its merge or its trouble, never waits on it to close, and never lists it with its parked drafts (merge news, the Complete offer, the parked-in-your-epic note). Only the human follows it.
**Why:** The work is not the epic's, so tracking it would undo the point, as "An epic always knows its parked features" holding up App Speed showed. Chosen over a "created by" link that sends merge news back.

### 4. A feature's lead can park a quick feature too
**Decision:** A feature's lead, when it parks a follow-up, gets the same "standalone, no epic" option. It still only parks; the human clicks Start.
**Why:** A lead that finds work outside its epic otherwise parks it in the epic, where it holds up closing it. Chosen over keeping this to epic agents only, as the human's first words named.

## Build notes

One optional `quick` flag on `create_feature`, in both shapes: the epic's full tool and the park-only tool a lead (and a build worker) sees. A quick feature is created as the New chat's quick features are: no epic, cut from the project's checkout branch, so a `baseBranch` alongside it is refused. From an epic it still gets the chat's "created" line, and its facts record the epic's chat as where it started (display only); nothing else ties it back, so the epic's parked list, merge news, Complete offer and parked-in-your-epic note never see it. The skills stay as they are (both at their size budget); the tool descriptions say when to use it.

Guards: only an epic or a feature's agent may pass `quick` (a New chat keeps its routing card), and a quick feature may not wait on an epic's feature, whose code reaches the base branch only when the epic completes. An epic asked to start or edit a quick feature it made is refused with a pointer to the feature's own page, not to `take_feature`.

Tested at the tool seam (`routing.test.ts`, next to the lead's parked-draft tests). One screen shows something new: the feature's details list the existing "Where this started" row, opening the epic's chat, for an epic-made quick feature. It is the row the New chat's quick features already show; check it on the test drive. The review reads the diff.

## Review summary

- Shipped: 2026-12-02
- 8 commits · 4 files

### Review · gates review

- Outcome: dropped

- **An epic cannot start a quick draft it parked; the refusal tells it to take the draft into the epic, which undoes decision 3** (defect, medium) — fixed: d68734e0: an epic asked to act on a quick feature it made is refused with a pointer to the feature's page (Start for a draft), not to take_feature, keeping decision 3. Letting the epic start it would undo "lets go completely".
- **A quick draft can wait on an epic's feature, then is cut from the base branch without that feature's code** (defect, low) — fixed: d68734e0: a quick feature may not depend on a feature in an epic; refused, telling the agent to park it in the epic instead. Tested.
- **A screen changes and was not driven: an epic's quick feature now shows "Where this started", which opens the epic's chat** (defect, low) — fixed: d68734e0: build notes corrected. It is the existing "Where this started" row New-chat quick features already show, now set for epic-made ones; deliberate, and named to the human to check on the test drive.
- **The doc comment on the create-feature tool still says a started create is always cut from the epic's branch** (defect, low) — fixed: d68734e0: toolCreateFeature's doc comment now describes the quick path.
- **New chats get `quick` on create_feature too: a second way to make a quick feature, outside the routing card** (observation, low) — open
