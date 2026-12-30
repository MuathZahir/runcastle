# apps/web design language

The visual and interaction contract for runcastle's UI. `STYLE.md` says *how* the
app is styled (Tailwind, primitives, tests, migration); this file says *what it
should look and feel like*. When the two disagree about a look, this file wins.

Reference implementation: the **Runcastle Design System** artifact
(https://claude.ai/artifact/JK4Nbts5BetjWU6bJsWPkn) — tokens, 17 component
cards, and two full-page showcases (FeaturePage, ProjectHome) that show the
target for a shipped feature and the project home.

## The feeling

A tool you keep open all day: a quiet workbench in the vein of Linear and Cursor.
Cool slate chrome, generous space, one obvious next step, colour only where it
tells you something — and the pipeline is where it tells you most. If a screen looks busy, it is wrong — remove, collapse or demote
before adding.

## Principles

1. **One sidebar at a time.** The frame is `canvas` + one left sidebar + one
   content panel. A right-hand *aside* (chat, details, notes) is opened on demand,
   there is only ever **one** aside, and opening one closes another. Views of the
   same object switch with **Tabs**, not by adding columns.
2. **Facts are text, not boxes.** State is a `PropertyList` (label → glyph + words)
   or a `MetaLine` (a few inline facts). No outlined pills, no rows of chips, no
   bordered callout boxes, no tinted pill backgrounds.
3. **Shape before hue.** A phase is told by its `PhaseIcon` shape; a status by a
   word beside a `StatusDot`. Colour confirms; it never carries meaning alone.
4. **One primary per view.** The `primary` button (inverted neutral: light on dark,
   dark on light) appears at most once. Everything else is `secondary` (hairline) or,
   most often, `ghost`.
5. **Say it once.** Title, status, stepper and next step each appear once per page.
   If the stepper says Shipped, nothing else repeats "Shipped to main".
6. **Collapse what is read once.** Drive instructions, digests, raw logs, config
   tables live in a `Disclosure`, closed by default.
7. **Icons with words.** Every nav item, tab, menu item and primary/secondary button
   has a leading icon. Chrome actions (search, settings, toggles, "…") are
   `IconButton`s with a tooltip label. No emoji, no unicode glyphs (✓ ⎇ ⚙ · soup).
   The side panel's tabs are the exception: words only.

## Frame

```
┌ canvas ───────────────────────────────────────────────────────────────┐
│ Sidebar (248, resizable, closable)     ┌ content panel (surface) ─────┐ │
│  [mark] project ▾      [⌕] [new] [◫]   │ topbar 44: crumbs · tabs · ⋯ │ │
│  ╭ ✎ Orchestrator               ● ╮    │──────────────────────────────│ │
│  ╰   Waiting for you · Pick a…     ╯    │                              │ │
│   feature row                    ●     │   page column (760 / 1040)   │ │
│   ◔ Waiting on you              7m     │   title-lg                   │ │
│  ∿ Working  (2)                  ⌄     │   meta line                  │ │
│  ╭ feature row ─ shimmering words ╮    │   stepper · next step        │ │
│  ╰────────────────── light ───────╯    │   sections, separated by air │ │
│  ☰ Backlog (3)                   ›     │                              │ │
│  ⑂ Shipped (104)                 ›     │                              │ │
│  ╭ ▶ Test drive                 ● ╮    │                              │ │
│  ⚙ ☀ 🔔                       ⬡ ●     └──────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────┘
```

- **Canvas** holds the sidebar and the content panel. The content panel is
  `bg-surface`, `border border-border`, `rounded-lg`, inset 8px from the window's
  top/right/bottom. There is no global title bar and no bottom status bar: the
  project switcher + search live at the top of the sidebar; settings, theme,
  notifications and the server / sandbox reading live in its foot.
- **The project sidebar** (`components/SidebarParts.tsx`; preview
  `preview/sidebar.html`). Head: switcher, then Search (icon, ⌘/Ctrl K), Create,
  Close. Under it the **Orchestrator** box, the project's own door. Then, with no
  heading, what needs you: Preparation while owed, features waiting on you (amber
  dot; red for a failed run), then stopped ones (grey dot, "Stopped · 4/6").
  Then the **Working** shelf, open, its rows in the bay. Then the folded shelves
  Backlog, Shipped (five, then "Show N more"), Archived, hairlines between them.
  The foot: live drives as cards, then one line of icons.
  - **Rows are two lines**: a 14px title with at most one trailing dot, then a
    12px line of the 12px phase glyph, the state in words, and the age. Every
    lane draws the same row; there are no lane headings over the moving work.
  - **The card** (§Space, size, shape — the app's one material, first drawn
    here): the selected row, the Working bay and a live drive wear it; rows
    inside a card take `rounded-md` so the corners nest. Hover is
    `fill`, as everywhere.
  - **The Orchestrator box** (`SidebarOrchestrator`; preview
    `preview/orchestrator-chat.html`) opens the project's one lasting chat: an
    epic card's grey, a fine grid fading out leftward that drifts on hover, the
    pen nib, the name, and under it one state at a time: what it waits on you for, then
    working, then words you left unsent, then "What are we building?". Typing
    or pasting on it opens the chat with that in the message box. It has no
    list, no "+" and no "…": there is one chat.
  - **Live work moves, waiting work is still**: the Working bay's edge carries
    one travelling accent light (`orbit-light`) and its rows' words shimmer
    (`text-shimmer`); rows that need you only wear their dot.
  - **Shelf counts sit in a small round well** (`ShelfCount`) — a sidebar-only
    exception to "no pills"; nowhere else.
  - **Threads live in the sidebar** (threads-in-the-sidebar; preview
    `preview/sidebar-threads.html`), never in a header menu. The open feature
    and its threads share one card. A thread row is one 32px line in
    three columns (`SidebarThreadRow`): a 16px glyph (spinner working, amber
    dot waiting, chat bubble at rest), the title at the row step (`text-md`,
    14px), the age; a hairline from the title column divides one row from the
    next. The thread in front is the card (`rounded-md`, nested in its
    feature's card); hover is `fill`, as on every row. Five rows, then "Show N
    more". The
    open row carries a fold chevron, and "+" and "…" on hover. A row's hover
    controls and the marks under them show and hide on the same conditions
    (hover or keyboard focus), so they never overlap.
  - Behind the head, a static halftone (`SidebarBackdrop`): a dot every 8px,
    shrinking from 1.1px away from the top centre until gone, in the text
    colour at 6% so it reads in both themes. No grain, no noise.
- **The sidebar has two states: open or closed** (design-mode decision 12).
  Closed is zero width — no icon rail, nothing of it left on the canvas — and
  the content panel takes the whole window. Ctrl/⌘+B toggles it, the sidebar's
  own head button closes it, a drag of its edge under half its minimum width
  closes it, and while it is closed every topbar leads with a small
  open-sidebar `IconButton`. The choice is remembered per browser.
- **Content topbar** (44px, `border-b border-border`): left = the
  closed sidebar's way back, then glyph + breadcrumb (current item in `text`,
  parents in `text-tertiary`) and a quiet status line; right = view `Tabs`,
  then secondary actions, then `IconButton`s (more, panel toggle). It is the
  page's **one** header row: no second band under it.
- **Page column**: centred, `max-w-(--content-max)` (760) for document-like pages,
  `max-w-(--content-wide)` (1040) for data-heavy ones (run lanes, review evidence).
  Padding 48 top / 32 sides / 64 bottom. Sections are separated by 32–40px of
  space and a `title` heading — not by cards. A view in the feature page's
  panel is not a page: it is a 24px panel column (§The feature page).
- **Aside** (320–400px): slides in from the right inside the content panel, with
  its own 44px header (title + close). One at a time. The feature page's
  panel is its own thing — a resizable split with views as tabs — not an
  aside.

## Page anatomy (every page)

1. Topbar (above).
2. `title-lg` (22/28, 600) — once.
3. `MetaLine` — branch, age, counts. 2–4 facts.
4. For a parked draft: the **next step** row: one sentence in
   `text-secondary` on the left, the primary action (and at most two
   secondaries) on the right; a disabled action shows its reason as a
   `caption` beneath. No band, no background. A started feature says its
   status and carries its actions in the one header row instead (below).
5. Body sections: `title` heading (16/24, 600) + content. Facts as
   `PropertyList`, collections as `ListRow` lists, long text as prose (`body` 14/22)
   or collapsed in `Disclosure`.
6. Empty areas are an `EmptyState` (icon, title, hint, ≤1 action) — never a box.

### The feature page: chat-first

A started feature is its chat (design-mode decisions 4, 5, 12), not a
document, under **one header row**:

```
┌ 44: ◔ title · ● Planning with you ···· [Feature chat ▾] [Merge & ship] ⋯ ◧ ┐
├─────────────────────────────────────┬┬────────────────────────────────────┤
│ the chat (fills the page)           ││ ▤ Plan  ☰ Tickets  ⓘ Details   › ✕ │
│                                     ││ 40: [Preview][Decisions 12][Spec]  │
│                                     ││  the view, a 24px panel column     │
└─────────────────────────────────────┴┴────────────────────────────────────┘
```

- **The header row** is the topbar and nothing else: the phase glyph and the
  title, the thread in front in quieter type, then the status line as quiet text (a dot, "Planning with you",
  "Working · Round 3", "Ready for you · Test drive ▸ …") — it replaces the
  stepper and the next-step sentence on this page. On the right: at most
  **one** action button, "…", and the panel toggle. The one button is the status's primary (Start test drive, Stop
  drive, Stop) or, with none, Merge & ship when the next step offers it;
  every other action waits in "…", a disabled one with its reason as its
  title. No feature strip, no stepper row, no button per panel view, no tabs
  (the views' tabs are the panel's own header, below).
- **The chat** fills the content panel below the header, and stays the same
  element whatever the panel does. It has no header row of its own: the page
  header names the thread in front, quieter than the feature's title, and the
  sidebar lists the threads. An errand's open brings its chat to the front;
  picking the feature chat or closing the errand goes back. Alerts about the
  page (a failed resume, a drive's missing prerequisites) sit atop the chat,
  never as another bar.
- **The drive is the one exception to chat-first**: while the human is on a
  drive it replaces the header, the chat and the panel, on a feature and on
  the Orchestrator alike (`DrivePage`; preview `preview/drive.html`). The app
  runs flush, its column headed by one row (back, what is driven, the scenario,
  the tools, Stop, the rail toggle) above the app and a thin status line under
  it. Beside it the Notes aside, and no chat: New scenario and Fix it, and Send
  to the agent, go back to the chat page. The drive stays mounted behind that
  page, so the app is as it was left; the sidebar's drive card and the
  header's Back to the drive return to it.
- **Inside a thread** (`components/chat/thread/`; preview `preview/chat.html`).
  Every container is one of three materials (`thread/surfaces.ts`), by what it
  is, never styled by hand: **raised** floats over the thread (the composer, a
  message being edited, an ask, the notice strip); the **well** sits in the
  thread (your message, a turn's changed files, a subagent); **inset** is
  code-shaped and sits inside those two (a command, output, a diff, an attached
  image). Well and inset are the one `fill` and a hairline — nested, the inset
  reads a shade deeper by itself. Only raised casts a shadow and catches the
  1px highlight on its top edge, as every floating layer does. Space
  follows the conversation: 12px inside a turn, 40px before a new one. Thread,
  composer and asks share one 760 column edge.
  - **Work reads quietly**: settled, a turn folds to "Worked for 3m 43s". Calls
    of one family in a row are one line ("Edited 5 files +40 −12", "Read 3
    files, searched for 1 pattern", "Ran 3 commands") that opens to each call;
    while one is in flight the line names it. A subagent is a well card.
  - **One spinner at a time**: the call in flight. The composer says "Working
    1m 18s" beside Stop, and its edge carries the travelling light.
  - **The composer is one box**: the task list and background commands are its
    top section, the context meter (a short bar and a percentage) sits in its
    footer, and the working caption sits under it.
  - **Files an agent showed** (`ShownFiles`, preview `preview/shown-files.html`)
    stay in view after the turn's work folds, above its final words: pictures at
    the column's width, 420px tall at most, then a caption; any other file a
    well row whose trailing glyph says what a click does (open, new tab,
    download). A group shows four, then "Show N more". A click opens
    `FileViewer`, the full-window dialog. That is a shown file's one exception to
    "docs are never read in a dialog": it belongs to the chat, and a phone has no
    side panel.
  - **Notices** (a round finished, a ticket failed, the plan is ready) are a
    strip on the top edge of the composer or an ask, one line each, older ones
    behind "+N more". They never cover a message. Above them stand the
    warnings that hold while their condition does (a merge conflict, a
    refused review drive, a review that verified nothing, another drive
    holding the slot): the same one-line row, never folded, an action only
    where the warning has one, a ✕ only where it can be waved away, and what
    one line cannot hold (a file list, a raw message) in its tooltip.
- **One panel** on the right, one view at a time (the-feature-s-right-panel
  decisions 2–9, 14, 17–19): **Plan**, **Tickets** and **Details**, plus
  **Design** while it runs. The drive is not a view: it is the page. Its 44px header holds
  only the views, as small `Tabs` by name: no icons, no line under it, no
  fold and no close (an-epic-s-page-lists-its-features decisions 13, 14). A
  tab may carry a count. With one view it says that view's name as a heading.
  The topbar's panel toggle is the one way to open and close it. No
  menu-shaped switcher.
  - **A view is a panel column, not a page**: 24px sides, no centred page
    column, and no repeated title — the header row already names the
    feature, so a view starts with its own content. Sections inside keep the
    16px `title` heading, separated by space.
  - A view with parts of its own puts them on one 40px **`PanelViewBar`**
    at its top: small `Tabs` (or a way back) on the left, its facts and
    actions on the right. Plan's bar is Preview, Decisions (with its count)
    and Spec; the preview fills the rest edge to edge with one scrollbar,
    its own, and decisions and spec read as prose.
  - **Docs are read in place, never in a dialog**: a doc opened in a view
    (Details' docs list, the Tickets "…" menu) takes that view's body —
    `DocReader`, its bar "← Details" (the view's name) › title, then the
    path and age as one quiet line and the prose at the reading width. Open
    full window, on the reader's bar, is the one dialog a doc gets. A view
    switch or close drops the doc; the chat stays beside it.
  - **Tickets is one list**: earlier rounds folded to one line each at the
    top, the current round's tickets below, each **the sidebar's two-line
    row** — `#seq` and the title at 14px, then a 12px line of a status glyph,
    the state in words ("Running · 4m", "Landed · a1b2c3d") and the model,
    the running words shimmering. A row opens in place into a card with its
    actions as small quiet buttons. The list's own controls sit in "…".
  - **Details is one column**: the feature's facts (`PropertyList`: the
    branch, started or merged, what it waits on and what waits on it), its
    docs by title and age, then Activity, closed.

  The divider drags
  either side down to nothing; double-click toggles an even split and the
  panel full; the size is remembered per browser. Under ~1100px of content
  width the panel floats over the chat (`shadow-dialog`).
- The panel opens from the header's toggle (at the view it last showed), from
  the agent (`panel.show`), and from runcastle only as the result of the
  human's own click (Go opens the run, Test drive the drive). Nothing else
  opens a feature's; an epic's page rests with it open (below). A pinned earlier phase says so atop its body, with the way back.
- A **draft** has no chat: its body is the page, the next step in its header.

The **Orchestrator** takes the same pieces and the same one-header rule: it is
its chat, as a feature is, and each project has exactly one
(one-lasting-orchestrator-chat). Opening a project on a computer lands on it.
The header reads "Orchestrator", then "New work starts from main" as the menu
that changes it (`NewWorkBranch`), where an epic's bar names its target. With none settled
it reads "Pick a branch" in the warning colour. Then the drive controls and the
panel toggle, which counts the open notes while the panel is closed. The panel
holds Overview (what merged while you were away and what waits on you, once the
conversation has begun) and Notes. On a phone the Overview and the branch are
lines of the chat's "…". The drive is the page here too. An old chat that ended
at the upgrade opens the same way, with a line to the orchestrator in the
message box's place.

**An epic's page lists its features** in that panel, beside Notes
(an-epic-s-page-lists-its-features; preview `preview/epic-features.html`). It
rests open at about a third of the page, at its own remembered width, from 960px
of content up; narrower, it starts closed. Closing it beside the chat is
remembered for every epic. The list says most of it without words:

- First how far the epic is, on the epic's own wash: "18 of 27 shipped" and one
  small mark per feature.
- What is in progress is a card, always in full. **Parked** and **Shipped** are
  one line each with a count until opened; with nothing in progress, the first
  that has features starts open. Shipped shows five, then ten more at a time,
  hung on a rail under "This week", "Last week" or the month.
- A row is a mark and a title. Only one that needs you, or that cannot start,
  gets a second line; every other state is on its hover. No "…" menu.
- From eight features, a find field looks through all three groups.
- On a phone it is the Features line of the chat's "…", full screen.

While nothing has been said to it, the Orchestrator's chat is the project's home:
"What are we building?" alone in display type over the dot field, and under the
composer what the Overview holds, notes included.

**The all-projects home** (`PortfolioHome`; preview `preview/rest.html`) sits in
the same frame, its sidebar on the project sidebar's head height and halftone,
so moving between the two moves nothing. Projects with something running or
waiting on you sit on top in the Working bay's card, waiting before running,
its edge lit while something runs; the rest follow as divided rows. With
nothing live there is no card.

**First-run setup** (`components/first-run/`) hangs from a fixed height, so its
rail stays put between steps; a long step scrolls in the panel. The current step
wears the card. The intro's mark sits in the accent tile the Orchestrator's empty
chat opens on: the same first moment.

**Conversations** is a page of its own, opened by "All N conversations": every
chat of the project, as a ledger. From 1000px of content the dates hang in a
sticky rail left of the column, with a hairline across each group; narrower,
they sit over their rows. Active chats sit on top in the Working bay's material,
waiting before working. Rows are the sidebar thread row's three columns at 40px.

## Colour

Tokens live in `src/theme.css` (both themes). Use them by utility:
`bg-canvas`, `bg-surface`, `bg-surface-raised`, `bg-fill`,
`bg-fill-strong`, `border-border`, `border-border-strong`, `text-text`, `text-text-secondary`, `text-text-tertiary`,
`text-text-disabled`, `text-icon`, `bg-primary` / `text-on-primary`, `text-accent`,
`text-accent-text`, `bg-accent-subtle`, `text-success`, `text-warning`,
`text-danger`, `bg-danger-subtle`, `text-phase-*`, and the word peers
`text-success-text`, `text-warning-text`, `text-danger-text`,
`text-phase-*-text` (every phase but `draft`).

- Neutrals are a cool slate (OKLCH hue 264, low chroma), not pure zinc: the
  chrome reads as a material, never as flat grey. Keep new greys on that ramp.
  **Few greys, clearly apart**: three solid grounds, two see-through strengths,
  two quiet text greys. Do not add a shade between two that exist.
- **One family, shaded by depth** (one-consistent-look-across-the-app).
  Grounds: `canvas` frame + sidebar; `surface` content; `surface-raised` only
  for what floats (menus, popovers, dialogs, toasts, palette, the message box).
  Dark keeps them deep (`#04060b`, `#080c13`, `#0e131e`), an equal step of
  perceived lightness apart. Everything placed inside one of them — inputs,
  segmented tracks, code, terminal strips, your message, a tool call, a card —
  wears **`fill`**, a see-through 4% of `text`, so it is a shade of whatever is
  behind: an input in a menu is a shade of the menu, never a dark hole.
- **Hover and selection are see-through too**, never a solid lighter block:
  hover is `fill`. A selected row, list row or tab is **the card** (`card`:
  `fill` with a hairline edge drawn inside); selected, pressed, an open trigger
  or a chosen segment is `fill-strong` (7.5% of `text`). Hover never changes a
  selected row: the edge and full-strength text tell it from hover, in both
  themes.
- Text: `text` primary, then two quiet greys clearly apart: `text-secondary`
  for descriptions, quieter rows and labels; `text-tertiary` — the *muted* grey —
  for metadata, status lines and tool-call lines. `icon` is the muted grey too.
  Both hold 4.5:1 on every ground in both themes (`theme-contrast.test.ts`).
  `text-disabled` is decorative only.
- Lines: **one edge**, `border`, a translucent hairline that reads on every
  ground — the panel edge, section rules, rows, inputs, dividers in floating
  layers. `border-strong` is the same line stronger, only for a control's own
  outline (a checkbox, a hovered field, a Kbd).
- `accent` (blue) is spent only on focus, selection, links, *live* and the review
  phase. Never a button fill, never a gradient, never a glow. Violet is retired.
- `success` / `warning` / `danger` appear as 6px dots, 16px glyphs or short words.
- **Marks wear the hue, words wear its `-text` peer.** Every coloured hue
  (`accent`, `success`, `warning`, `danger`, each phase) has a word peer
  (`accent-text`, `success-text`, …, `phase-review-text`). A dot, glyph, icon,
  ring, border or wash takes the hue, which only has to hold 3:1; a word, count,
  link or label painted in a colour takes the peer, which holds 4.5:1. Where one
  element colours both, split it: the peer on the element, the hue on the glyph
  (`text-danger-text [&_svg]:text-danger`). A solid hue fill that carries words
  or numbers (the walkthrough's numbered marker) wears `accent-fill`, the peer in
  light. In dark each peer equals its hue — `phase-review-text` and
  `accent-fill` included, which equal `accent` there, not `accent-text`.
- Phases each wear a hue, in pipeline order: ideation pink, spec/planning teal,
  tickets amber (`warning`), implementation/building orange, review blue
  (`accent`), shipped green (`success`); draft stays `text-disabled`. The hue is
  on the glyph, and — only for the stepper's current step — a 14% wash of it
  behind the step. Never on rows or selection: selection stays
  `fill-strong`. A word that must name a phase in its colour (a notice
  eyebrow, "being fixed by") wears the phase's `-text` peer.
- Dark is the default theme; light is a full peer (`<html data-theme="light">`).

## Type

Geist (UI) and Geist Mono (code), self-hosted via Fontsource.

| Utility | Size/line | Use |
|---|---|---|
| `text-xl font-semibold tracking-tight` | 22/28 | page title, once |
| `text-lg font-semibold` | 16/24 | section heading, dialog title |
| `text-base` | 14/22 | prose: specs, chat, markdown |
| `text-md` | 14/20 | **every row**: list rows, nav rows, menu items, options — as the sidebar's titles |
| `text-sm` | 13/20 | controls: inputs, buttons, labels, tabs |
| `text-xs` | 12/16 | metadata, captions, group labels (`font-medium`) |
| `font-mono text-xs` | 12/18 | branches, paths, commands, SHAs — only code-shaped strings |

Weights 400/500 in the interface; 600 for titles only. **Sentence case
everywhere** — no uppercase-tracked labels. Numbers that change use
`tabular-nums`.

## Space, size, shape

- 4px grid (Tailwind default spacing). Row gaps 8, row padding 12, section gap 32.
- Comfortable sizes, the sidebar's rhythm: controls `h-(--control-sm)` 24 ·
  `h-(--control-h)` 32 · `h-(--control-lg)` 36; nav rows `--row-h` 36; list rows
  `--list-row-h` 44; menu rows `--menu-item-h` 32. Dense places — a toolbar, a
  table cell, a row's actions — take the 24px small size.
- A floating list stops at `--menu-max-h` (360px, about ten rows) or the room
  below its trigger, whichever is less, and scrolls inside with a thin
  scrollbar.
- Radii: `rounded-sm` 4 (kbd, checkbox) · `rounded-md` 6 (controls, items in a
  menu, rows inside a card) · `rounded-lg` 10 (cards, rows on their own, panel,
  menus, dialogs) · `rounded-full` dots only. No pill buttons.
- **The card**: `card` + a radius — a faint fill and a hairline edge. The
  selected row or tab, a bay of rows, a live drive. Never a box around a
  section.
- Content is flat. `shadow-popover` / `shadow-dialog` for floating layers only.

## Components (in `src/ui.tsx`, `src/ui/`, `src/icons.tsx`)

| Primitive | Contract |
|---|---|
| `Button` | `variant` primary · secondary (default) · ghost · danger · danger-ghost (Stop / Cancel / End in a row of ghosts); `size` sm 24 · md 32 · lg 36; `icon` (leading), `kbd` hint. Icon-only ⇒ use `IconButton`. |
| `IconButton` | Square ghost button, one icon, required `label` (tooltip + aria-label). `href` makes it a link ("Open app"); `badge` a small neutral count. |
| Link (`LINK`) | `accent-text`, no underline at rest, underline on hover — one look for every link in text. |
| `Kbd` | One key; `text-tertiary`, hairline. Only in menus, search, beside the primary. |
| `Icon*` / `PhaseIcon` | 16px, 1.5 stroke, `currentColor`, default `text-icon`; `text-text` on hover/selected. PhaseIcon: draft dashed ring · ideation ring · spec ¼ · tickets ½ · implementation ¾ · review ring+dot · shipped filled check. |
| `StatusDot` | 6px dot; tone success · warning · danger · accent · live (breathing) · neutral. |
| `StatusLabel` | dot/glyph + word in `text-secondary` — what every former "chip" becomes. |
| `SectionLabel` | 12px medium sentence-case group heading + count + one trailing action. |
| `NavItem` | 36px one-line row at `text-md`: icon/PhaseIcon, one-line truncated label, trailing meta; selected = the card + `text`, nothing else. Row menu on hover "…" / right-click. The project sidebar's feature rows are two-line (`SidebarFeatureRow`, §Frame). |
| `ListRow` | 44px list row at `text-md`, the card when active: glyph, one-line title (or wrapping prose), optional second line, trailing meta; hover actions float over the meta; a control (a model picker) sits beside the row's button, never inside it. |
| `PropertyList` | Two quiet columns: `text-tertiary` keys, `text` values with a leading glyph. |
| `MetaLine` | One line of small inline facts separated by space. |
| `PhaseStepper` | Inline: done = check glyph, current = its glyph in its phase hue over a 14% wash of that hue, future = dashed ring; past step being viewed = `fill-strong`. |
| `Tabs` | Text tabs; selected = the card. No underline. |
| `TextField` / `Input` | `fill`, hairline, focus → accent border + ring. |
| `Disclosure` | Chevron + title + aside; closed by default; animated open. `sm`: a compact 12px line for detail under something else. |
| `SegmentedControl` | `fill` track with a hairline, a `fill-strong` thumb with a hairline (no shadow) that slides; for 2–4 values that should all be visible (Theme). |
| `Checkbox` / `Switch` | `border-strong` box / track on `fill`; on = `primary` fill. Focus ring outside. |
| `EmptyState` | Tertiary icon, title, hint, ≤1 action; no frame. |
| `Menu` / `DropdownMenu` / `Select` / `Combobox` / `Popover` | `surface-raised`, `rounded-lg`, `shadow-popover`, 32px `text-md` items with icons + kbd. The lists (menu, select, combobox) stop at `--menu-max-h`, then scroll; a `Popover` holds prose and stops only at the screen's edge. |
| `Dialog` | `surface-raised`, `rounded-lg`, `shadow-dialog`; title `text-lg`, footer right-aligned with one primary, a hairline over it only when the body above scrolls. |
| `Tooltip` | Small `surface-raised` label after 400ms hover; for every IconButton. |
| `PageTopbar`, `Page`, `PageHeader`, `Section`, `Aside`, `AsideLayout` | The frame pieces above, so every surface lays out identically. `AsideLayout` floats the aside over the page when the panel is too narrow to share. |

## Motion

Motion is garnish that makes the app feel responsive and calm — never a
delay. Transform and opacity only, bar the two height animations below;
everything honours `prefers-reduced-motion`, bar the progress pulse below.

| Token | Value | Use |
|---|---|---|
| `--dur-1` | 120ms | hover, colour, press |
| `--dur-2` | 180ms | menus, popovers, tooltips, row enter, disclosure |
| `--dur-3` | 240ms | page body enter, dialog, aside slide |
| `--ease-out-app` | `cubic-bezier(0.16, 1, 0.3, 1)` | everything entering |
| `--ease-app` | `cubic-bezier(0.22, 0.61, 0.24, 1)` | state changes |

- Hover/selection: background and colour transitions at `--dur-1`. Buttons press
  to `translate-y-px`; no scaling, no glow.
- Menus/popovers/selects: `animate-pop-in` — opacity 0→1, scale .97→1 from the
  Radix transform-origin, 180ms. Tooltips fade in.
- Dialog: backdrop fades (`animate-backdrop-in`); panel `animate-dialog-in`
  (opacity + translateY 8px + scale .98), 240ms.
- Page change: the page column fades and rises 4px (`animate-rise-in`, 240ms),
  keyed on the route so it runs once per navigation — never on data refetch.
- Lists: newly arriving rows `animate-rise-in`; initial render may stagger the
  first ≤8 rows by 20ms (`[animation-delay:calc(var(--i)*20ms)]`). Never re-run on
  polling updates.
- Aside: slides 12px + fades from the right (`animate-slide-in-right`).
- Disclosure: height animates (`interpolate-size: allow-keywords` +
  `::details-content` transition), chevron rotates 90°.
- Note field: the jot-a-note field's height animates as it grows to fit its
  text (`NoteCapture`: a pixel height from `scrollHeight`, `--dur-2`), capped
  at 160px, then it scrolls.
- Progress under reduced motion: a progress indicator marked `data-progress`
  (the `Spinner`, a `Skeleton`'s bars) swaps its motion for a slow 2s opacity pulse instead of
  freezing into a still frame — it must still say "working".
- Live state: `StatusDot tone="live"` breathes (`animate-breathe`, 2s); spinners
  only beside a word that says the state. One exception: a project's tile
  (the rail, the phone row, All projects) has no room for a word, so its corner
  spinner stands alone, labelled "Working" for a screen reader.
- The sidebar's live garnish (§Frame): `text-shimmer` on a working row's words
  (2.4s), `orbit-light` on the Working bay's edge (4s), `orchestrator-beat` on
  an epic's card, on hover only. Under reduced motion the words go plain and the edge evenly lit.
- Phase advance: the PhaseIcon fill sweeps to its new fraction (240ms).
- Toasts slide in from the bottom-right, 240ms.

## Retired (remove when you meet it)

Uppercase tracked labels · the violet accent and violet selection glow ·
outlined status pills in rows · two-line sidebar rows with progress bars and
per-row check buttons · always-visible "…" · the global title bar and bottom
status bar · second header bands that restate the phase ("SHIPPED / Shipped to
main") · centred hero blocks that repeat the title · empty permanent right rails ·
"READ-ONLY" badges (the stepper shows what you view) · bordered cards around
every section · the two-tone mono wordmark · Inter / JetBrains Mono.
