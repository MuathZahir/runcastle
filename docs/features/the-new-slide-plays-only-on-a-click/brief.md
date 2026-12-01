## Purpose

The message box on the New screen (and possibly other chat pages) slides in from the left far too often: opening a project, opening the chat page, and even after sending a message. The human wants that motion to mean one thing only: you clicked "What are we building?" in the sidebar.

## Decided with the human

In their words: "It was supposed to be that the button goes to the left and the text box comes from the left only when I click the button. Not everytime I open the chat page."

- **Plays:** only on a click of the sidebar's "What are we building?" box. Then the box moves left and the message box comes in from the left, as one paired motion.
- **Never plays:** when you switch to or open a project, when you open the chat page any other way, or when you send a message.
- **The button's half is missing today:** "the animation stopped playing on that thing. So it only happens on the text box." Bring it back.

## Decisions

1. **No slide at all (2026-11-30).** Asked whether to restore the paired slide, the human said: "Or do we just remove this animation. I feel like it's not very professional." Agreed: New opens with no motion, from any door. This replaces the "Plays only on a click" and "bring the button's half back" lines above.
2. **The sidebar's "What are we building?" box gets a better look (2026-11-30).** In their words: "I want to improve the 'What are we building' button in the sidebar. It looks ugly and basic." Designed on a design page; the human approves it before it ships.

3. **The box keeps the epic card's grey and doesn't lighten on hover (2026-11-30).** The human picked the "Grid" look from several options, and wants something more to set it apart from an epic: "Maybe a pen icon with some other effects". On hover: "I don't like how the background color gets lighter on hover. I like the non-hover color. The animations are fine." Approved on the design page (2026-11-30) with a pen nib on the left, a solid edge, and the grid drifting left on hover.
4. **The sidebar head's pencil only jots a note; "Add to backlog" goes (2026-11-30).** In their words: "The 'What are we building' is the way to add features/epics/etc.. Maybe we keep it and just make it open the note popup though.. Because backlogs and features shouldn't be through it." The Create menu is gone: the pencil opens the note popup directly ("Jot a note", Ctrl+J). The human said "Yes" to dropping "Add to backlog" with it, so the backlog is reached through a chat, as on the phone already.

## Build notes

- The box's look is in `SidebarAskNew.tsx`; the design page `apps/web/preview/ask-box.html` shows the real component in every state. The drift is a theme animation (`animate-ask-drift`), hover-only and off under reduced motion. The nib shows only in the plain state, not when the box holds unsent words or a chat waiting to be routed.
- The pencil is now a plain button in the sidebar head (`Sidebar.tsx`). The Add to backlog overlay is deleted with everything only it used: `QuickForm`, `ParkDraftMode`, `FormOverlay`, the workspace's `creating` / `startDraft` / `cancelCreate`, and the `'create'` workspace view. Starting a parked draft from its page (`startDraft` on the next-step bar) is a different thing and stays.
- The composer also faded up 4px on every New mount: it took the dock's frame with its rise-in, and its own `animate-none` lost on CSS order. The frame without the rise is now `DOCK_FRAME` in `AskDock.tsx`; the composer wears that, and the answer docks still rise in.
- The composer's slide was a mount animation in the chat column (`animate-composer-in` in `ThreadColumn.tsx`), so it replayed on every New mount. Removed with the unused door, slot, caret and land-in keyframes in `theme.css`. The focus-on-open stays.

## Understood

- The sidebar box lives in `apps/web/src/components/SidebarAskNew.tsx`. Its own comment says the feature *A calmer sidebar, again* removed the slide on purpose ("no slide when New opens or closes"). The human now wants the button's slide back, but only on a click. That reverses part of that earlier decision; that's the human's call and it stands.
- Where the message box's slide comes from is not found yet. It may be a mount animation that replays whenever the composer remounts (project switch, route change, send).

## Must not swallow

Other motion in the app (dialogs, toasts, list rise-ins) stays as it is. No broader motion rework.

## Open

Nothing.

## Ordering

Nothing waits on it, and it waits on nothing.

## Review summary

- Shipped: 2026-11-30
- 5 commits · 33 files

### Review · drive review

- Outcome: dropped

- **The message box still fades up 4px every time New opens; its "no animation" class loses to the dock's rise-in** (defect, medium) — fixed: dbbfdd56: the composer wears DOCK_FRAME (the dock frame without animate-rise-in), so New opens with no motion; answer docks still rise in.
- **The project-switching design preview now fails to load: it imports the deleted CreateMenu** (defect, low) — fixed: dbbfdd56: project-switching/frame.tsx and the four other previews draw a Jot a note IconButton instead of CreateMenu; project-switching.html loads again (the other four stay broken on main for their unrelated missing file).
- **Hover drift and the send path could not be watched in the drive; a stray indent was left in workspace.ts** (observation, low) — open
