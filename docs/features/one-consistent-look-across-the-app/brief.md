## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word, from the draft `one-consistent-look-for-every-component`, which belongs to no epic and was parked by the lead of "A better message box".

## The human's words (2026-11-28, in the chat of "A better message box")

"I want you to tell the orchestrator about an issue I noticed which is the inconsistency in components (colors, styles, etc..). In the attached screenshot alone, I can see so many different colors and styles (black effort selector, popup is a blue color, the glass box, the messages and tool calls style and colors, etc..). This is an issue throughout the app not just here"

Also theirs, from the same chat, about style: "It doesn't look sleek and professional. When I said liquid glass, I want it to be subtle, no need for all these highlights, etc.. Make sure we match the rest of the project's style. It should be minimal and aesthetic."

## What they were looking at (that lead's reading, not the human's)

A feature chat with the model picker open over the message box. In that one view:

- The effort selector (the segmented control, `SegmentedControl` in `apps/web/src/ui/choice.tsx`) sits on a near-black track (`bg-surface-inset`).
- The popup it sits in is a blue-tinted dark (`bg-surface-raised`, the ground of every menu and popover).
- The message box is the new lightly see-through glass.
- The human's own messages and a subagent's block are a third ground (the "well": a faint tint of the text colour with a hairline, `WELL` in `apps/web/src/components/chat/thread/surfaces.ts`).
- Tool call lines and inline code have their own styles again.

So four or five different grounds and edge treatments meet within a few hundred pixels, and the human says the same is true across the whole app.

## Not decided

Nothing beyond the words above. What "consistent" looks like (fewer grounds, one edge treatment, which colours stay) is the human's to settle from designs. Show the same real screens before and after, side by side, starting with the view they complained about, then the sidebar, the home, a review package, settings and the phone.

One question carried over from "A better message box": its review left open how see-through the box's glass is and whether its corners are the app's or slightly rounder. The build shipped the quiet glass and the app's corners; the human had the clearer glass and rounder corners selected when they said the design was fine, but never said which they want. Ask, and settle it here.

## How to keep it from sprawling

- Settle the set of grounds, edges and colours first, on a handful of screens, with the human. Only then sweep the app.
- The sweep is mechanical once the set is agreed; workers can take screens in parallel.
- Read `apps/web/STYLE.md` first. This feature most likely ends by changing it, so that the next component has one obvious ground to use.
- Recent features placed things on purpose (the calmer sidebar, the top bars, the home, the message box). Change their colours and edges, not their layout or wording.

## Must not swallow

- Layout, wording or behaviour changes.
- The landing page.

Involve me in: Everything

## Decisions

### 1. One family of grounds, shaded by depth (to try in a design first)
**Decision:** Three solid grounds stay: the frame, the page, and what floats (menus, popups, dialogs). Anything placed inside one of them (an input, a segmented track, code, your message, a tool call) wears the same see-through tint of the text colour, in two strengths only: resting, and hover/selected. One edge everywhere, the faint see-through hairline; shadows only on what floats. The human: "Let's try your pick, create a design so we see it."
**Why:** It removes the near-black "holes" (inputs, tracks and code painted the frame's colour wherever they sit) and most clashes in one rule, and gives the next component one obvious ground. Chosen over making popups the page colour too (menus blur into the page) and over fixing clashes one by one (the mix grows back). Judged on the design page before the sweep.

### 2. The one-family design is approved
**Decision:** The human approved the design "One consistent look: today vs one family" (`apps/web/preview/one-look.html`): the right side is the look to build across the app.
**Why:** Their Approve, in the Design tab.

### 3. Greys keep their slight blue tint
**Decision:** Greys = "Slightly blue (today)"; the neutral greys were not taken.
**Why:** The human's pick on the approved design.

### 4. The message box stays quiet glass with the app's corners
**Decision:** Glass = quiet, Corners = as the rest of the app — what "A better message box" shipped. This settles the question carried over from that feature.
**Why:** The human's pick on the approved design, over clearer glass and slightly rounder corners.
