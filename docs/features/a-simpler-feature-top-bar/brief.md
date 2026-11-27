## Purpose

The feature chat's top bar can show ten things at once, and the human finds it confusing and annoying to work with. This feature cuts it to five: the title, the status, one main button, Merge, and a menu.

## Must not swallow

- The review package's own content and wording ("Ready hands you what to test" owns it).
- The sidebar and the New screen (siblings own them).
- A wording sweep of the whole app. Only this bar's text is in scope.
- What "Involve me in" levels mean or how they behave; only where the control lives.

## Decided with the human

The human's own words (2026-11-22): "the top bar in features is one of the most confusing things I've ever seen and it's also pretty annoying to work with. The "Involve me in" could probably be done in a better way. For example, when the "Involve me in" is set on an epic, it sets it for all the features but I feel like this isn't very obvious to the user. I really want to simplify things considerably and remove all the extra text that serves no purpose."

They agreed ("Alright all six") to:

1. The chat name after the title goes (the "Yes. When you're done, remove all…" text). It shows only inside a worker's chat or a second chat, where it tells the human something.
2. The status becomes the dot and two or three words ("Needs you", "Ready to test"). The long reason moves to a hover tip. Clicking the status takes the human to what it refers to: the question, or the review package.
3. "Involve me in" moves into the "⋯" menu and shows the current level there.
4. On the epic's bar, "Set all" also moves into its menu, named for what it does: "Set all 4 features to…". It is a bulk edit of the epic's features, not a setting of the epic.
5. Merge stays visible but quiet. The main button stays as it is: Start test drive, with the scenario list in its arrow.
6. A wording pass over this bar: any label or sentence that does not help the human act is cut.

## Understood

- The bar is `PageTopbar` rendered from `apps/web/src/components/Workspace.tsx`; the epic's bar is in `ProjectWorkspace.tsx`; the level controls are in `involvement/Involvement.tsx`.
- The phone uses a separate bar (`PhoneChatBar`); keep it consistent.
- Read `apps/web/STYLE.md` first, and show the human designs before building.

## Open

- Whether the level needs any hint outside the menu (the human was offered a small icon as a middle ground and chose the menu).
- Where the status click lands when the package was reposted at ready by "Ready hands you what to test"; read what exists when this starts.

## Ordering

Nothing technical blocks it. It is parked until the human says go, to keep the number of design conversations at once small.

Involve me in: Designs and result

## Added by the orchestrator, 2026-11-23

"Ready hands you what to test" merged on 2026-11-23 and settles this brief's open point about where the status click lands.

- Runcastle posts the review package again each time the feature waits on the human as ready, and the earlier copy shrinks to the line "Review package · shown again below". So the "Ready to test" status should take the human to the newest full copy in the chat. It is not reposted when no review ran; then the status has no package to open.
- The drive panel now shows the running scenario's one "what to check" line in a strip above the app, and Start test drive opens the first scenario the lead listed at ready. The main button's behaviour stays as that feature left it.
- Its review left one observation open that sits near this bar: the drive toolbar cuts the scenario name to "A …" when the Notes panel is open. It is the drive's toolbar, not the feature top bar; fix it here only if the same truncation rule is involved, and say so.

Other merges since this was parked: the sidebar now lists epics only with an "All features" page ("Epics hold their own work"), and "Involve me in" still lives where it did.
