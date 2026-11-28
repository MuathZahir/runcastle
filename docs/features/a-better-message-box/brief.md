## Purpose

The message box (composer) is the thing the human touches most, and it looks basic. Separately, they cannot tell whether a subagent is working without scrolling up the chat.

## The human's words (notes, 2026-11-28)

- "Subagents should somehow show next to the input box or somewhere below (since right now, I have to scroll up to see if there's any subagent working or not)"
- "I also want to improve the input box throughout the application. I want to try things like liquid glass for example."

## Decided with the human (2026-11-28)

- One feature for both, because both change the same component.
- A thin line by the message box shows the subagents running in this chat, so no scrolling is needed. Where exactly (above or below) is a design question.
- The look is chosen by the human from designs: show three versions side by side on real screens (the home, a feature chat, a phone), liquid glass being one of them. The epic's caution, not a decision: glass needs something behind it to blur; the home's dot field gives it that, a chat's flat dark background gives little, and blur costs scrolling smoothness. Let the human judge by eye.
- Also here: "Needs you" can land the human in a worker's chat whose bar still shows the long reason inline, while the feature's bar was shortened by "A simpler feature top bar". Give the worker's chat bar the same short status.

## Must not swallow

- The sidebar ("A calmer sidebar, again").
- The home screen's dot field ("The home dots move on their own"). The message box sits on that field on the home; keep it readable there.
- What the composer sends or how messages are delivered. This is looks and the strip only.

## Understood

- "Throughout the application" means every place a message box appears: the home, an epic's chat, a feature's chat, a worker's chat, the drive's chats, the phone.
- Read `apps/web/STYLE.md` before styling.
- An agent's in-reply subagents are not workers (CONTEXT.md decision 16); the strip shows subagents, and workers already have their own rows.

Involve me in: Everything

## Decisions

### 1. The look is quiet glass, in the app's own style (2026-11-28)
The first designs showed three looks (a bright glass, a solid box, a lit edge). The human rejected them: "The input box looks like a windows vista type thing. It doesn't look sleek and professional. When I said liquid glass, I want it to be subtle, no need for all these highlights, etc.. Make sure we match the rest of the project's style. It should be minimal and aesthetic."

**Decision:** One look. The box keeps the app's raised surface (its shape, hairline and shadow) and is only lightly see-through, so the chat blurs softly behind it. No highlights, sheen, glow or round Send button. The human on the second design: "Alright, this is fine."

**Open:** how see-through (the quiet version or the clearer one) and whether the corners are the app's or slightly rounder. The human had the clearer glass and rounder corners selected when they said it was fine, but did not say which they want.

### 2. The context number stays while the agent works
The human: "the context indicator disappears when the agent is working which is kind of annoying."

**Decision:** The context number shows beside the working clock for the whole turn.

### 3. Model, effort and fast mode are one control
The human: "sometimes on the phone, the options in the input box are a little cluttered (and there's sometimes some cut off that happens). I think the model chooser, the effort, and the fast mode can all be one selector for both mobile and desktop (but should be layout-ed in a smart way)."

**Decision:** One chip that names the model and its effort, with a flame when fast mode is on. It opens to the model list, with the effort levels and the fast mode switch under it. On a phone while the agent works the chip shrinks to its icon, so the clock, the context number, Attach, Stop and Send all fit; it was hidden there before.

**Decided without you.** Picking a model closes the panel; effort and fast mode apply at once and leave it open. Alternative: everything leaves it open until you click away.

### 4. The subagent line sits on the box's top edge
**Decision:** One line on the top edge of the box, above the plan strip: a spinner, how many subagents run, the newest one's title and how long it has run. With several, a click lists them all. It takes no room when none runs. The human kept this position selected in the design and accepted it with "this is fine".

**Decided without you.** The line stays after the turn ends for as long as a subagent still runs in the background, since that is exactly when the human cannot tell without scrolling. Alternative: only during the turn.

### 5. The worker chat's bar keeps the reason off the bar
**Decided without you**, within what was agreed with the epic: when a worker needs you, its bar reads "Needs you" and the long reason is the hover tip, as on the feature's bar. What failed, why it stalled and why a waiting worker is held stay in words beside the status, as earlier features decided. Alternative: move those to the tip too.

## Parked

The human saw many different colours and styles side by side (the effort selector's black track, the blue popup, the glass box, messages, tool calls) and said it is app-wide. Parked as the draft feature "One consistent look for every component" (`one-consistent-look-for-every-component`), at their request.

## Build notes

The lead builds all of it: it is one component and its wiring.

- The glass is two classes on the composer's box (`GLASS` in `Composer.tsx`): the raised ground at 70% and a backdrop blur. The fade behind the chat's foot (`ChatThread.tsx`) now starts lower, so the thread reaches the box and is gone by its lower edge.
- `ThreadView` gains `agents`: the subagents the latest `tasks` event lists as running (`packages/core/src/thread.ts`). `ThreadColumn` hands it to `SubagentLine` in the composer's `top`, so every chat that uses the column gets it: home, epic, feature, worker, drive, phone.
- `ModelControls` (`ComposerParts.tsx`) is the one chip; it reuses the app's `SegmentedControl` and `Switch`. `compact` is the phone's icon-only form.
- `WorkerStatusLine` takes a `tip` for what the worker needs you for.
- The design page is `apps/web/preview/message-box.html`.

## Review summary

- Shipped: 2026-11-28
- 6 commits · 30 files

### Review · drive review

- Outcome: dropped

- **Effort labels in the new model panel are cut off: "Defa…" on a computer, "X-hi…" on a phone** (defect, medium) — fixed: Fixed in "fix(web): the effort levels fit their row in the model panel": the panel is 22rem wide and the effort segments have no side padding, so seven levels including "Default" fit from 360px-wide screens up (measured 43.7px per segment against 41.2px needed).
- **Glass strength and corners are still open; the build ships the quiet glass and the app's corners, not what the human had selected** (observation, medium) — open
- **No scenario reaches a chat with subagents running** (observation, low) — open
- **Two decided behaviours were not seen live: fast mode in the chip, and the line outlasting the turn** (observation, low) — open
