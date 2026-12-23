## Purpose

The human has 14 projects on the left strip, and two letters no longer tell them apart (two tiles read "S"). In their words: "I have so many projects on the left sidebar. I feel like it's not very easy to tell what each is. Do you think it would make sense if we allow the agent to add an icon, svg, or something so it's not just letters."

## Decided with the human

- **Icons:** each project shows its own real logo, in its own colours. A project with no logo keeps its letters, until the human chooses an image or asks an agent to make one. Chosen over an agent giving every project without a logo an icon automatically.
- **Working:** a small, quiet spinner in the tile's corner while something is working in that project. When the project needs the human, the dot shows there instead. Their words: "Maybe also if something is working in it a loader shows."
- **Order:** tiles stay in place. The human first suggested moving projects that need them to the top, then chose "Stay in place". The order set by dragging, and Alt+1 to 9 following it, do not change.
- **Dots:** the yellow and green dots stay exactly as they are ("no change to the mark"). A stronger mark, such as a ring around the tile, was offered and turned down.
- **Where:** the left strip, the phone's project row and the All projects page.
- **Who:** every runcastle user, so it must work for any repo, not only this human's projects.
- **Level:** Designs and result. They were told they would see the strip with their real logos before it is built.

## Must not swallow

- When a dot shows, clears or turns green, and how it looks.
- The strip's order, dragging and shortcuts.
- The sidebar beside the strip, and epic icons.
- "No icons on squarish tiles", a backlog draft about the rest of the app. It matters here all the same: the human said "I despise the icons with a squarish background. This is a big indicator of \"AI slop\"". A real logo should fill the tile like an app icon, not sit small on a grey square. Never fall back to a generic icon.

## Understood (the epic's reading; check it on your branch)

- The strip and the phone row are `apps/web/src/components/ProjectRail.tsx`, with the pure half in `apps/web/src/lib/project-rail.ts`. The All projects tile is `ProjectTile` in `apps/web/src/components/ProjectCard.tsx`. Projects are the `projects` table in `packages/core/src/db-schema.ts`, which has no icon field.
- This replaces parts of earlier decisions, with the human's agreement. `a-better-way-to-move-between-projects` decision 2 (monochrome letters, no colour) and decision 3 (running work not shown on the strip), and `epics-that-look-alive` decision 7 (tiles stay neutral), no longer hold for logos and the spinner. Letter tiles stay neutral.
- Logo files tracked in the human's open projects, from a filename search on 2026-12-23:
  - runcastle `apps/web/public/icon-192.png` and `favicon.svg`
  - JanaLearn_Updated `apps/web/public/logo.png` and `logo.svg` (a tree with no background of its own)
  - terminal-wait-game `assets/logo.png`
  - gutclue, secdrill, sitecue and peelpop `apps/mobile/assets/icon.png`
  - life-os `src/web/public/icon-192.png`
  - pocket-secretary has only Android vector XML (`android/app/src/main/res/drawable/ic_launcher_*.xml`), which a browser cannot show as it is
  - clawflow, jewellery-system, jev-browser-extension, reel-studio and runcastle-demo: none found
- The same search also matched test screenshots with "marker" in the name in pocket-secretary, so loose name matching picks wrong files.
- Logos vary: some fill their square, some are transparent, some are dark on dark. Check both themes at 36px and 40px, and with a dot or spinner on the corner.
- An SVG or image from a repo is untrusted content. Serve and show it so that it cannot run script.

## Open, for this feature

- How runcastle finds the logo: a fixed list of usual places, an agent's pick, or both. CONTEXT.md rules out per-language parsers and prefers little machinery.
- How the human chooses or changes an image, and how an agent sets one when asked.
- When a changed logo in the repo is picked up.
- What pocket-secretary shows. The human was told its logo "needs converting", not that this feature would convert it.
- What counts as "working" for the spinner. Reuse the rule the sidebar already uses.

## Ordering

Starts now, cut from `epic/project-strip`. It is the epic's only feature; nothing waits on it and it waits on nothing.

Involve me in: Designs and result

## Decisions

Check first: 7, 8

### 1. A simple one-colour icon, drawn from the logo
**Decision:** Each project shows a small icon an agent draws from its logo, in the letters' colour on the letters' tile. A project with no logo keeps its letters. Never a generic icon.
**Why:** The human found full-colour logos "a little cluttered", with "so many colors, shapes", and asked for an icon the agent setting up the project draws: "This way everything is uniform and simple." They approved it on the strip, the phone row and All projects. It replaces the full-colour logos.

### 2. A spinner in the corner while something works
**Decision:** A small, quiet spinner sits in the tile's corner while something is working in that project. When the project needs the human, the dot shows there instead.
**Why:** The human's words: "Maybe also if something is working in it a loader shows."

### 3. Tiles stay in place, dots stay as they are
**Decision:** The order set by dragging, Alt+1 to 9, and the yellow and green dots do not change.
**Why:** The human chose "Stay in place" over moving waiting projects up, and turned down a stronger mark.

### 4. Where and who
**Decision:** The left strip, the phone's project row and the All projects page, for every runcastle user and any repo.
**Why:** The human's choice.

### 5. The agent finds the logo while setting up the project
**Decision:** The agent looks for the logo itself and draws the icon once. Runcastle has no file-name search of its own.
**Why:** Follows from the human's choice of an agent-drawn icon. An agent can also read files a browser cannot show.
**Decided without you.**

### 6. The icon stays until someone asks for a new one
**Decision:** A changed logo in the repo does not change the icon. Runcastle keeps its own copy on this machine and shows the letters if the file is broken.
**Why:** Redrawing by itself would spend usage on a change that may not show at this size.
**Decided without you.**

### 7. Changing the icon lives in the project's settings, or in a request to an agent
**Decision:** Settings → This project gets an Icon row: use letters, use the icon, or open a project chat with the request to draw it written and ready to send. The human first approved a Logo row with "Choose image…"; a full-colour image does not fit one-colour icons, so the row was redrawn and they approved it.
**Why:** One place to look, over a second menu on every tile.
**Decided without you.**
**Worth knowing:** The icon is kept by runcastle on this machine and is never written into the repo, so a teammate does not see it.

### 8. The project in front shows its spinner too
**Decision:** The spinner shows on every project where an agent is working, including the open one. The dot still never shows on the open one, as today.
**Why:** The human asked for it on any working project. The alternative was hiding it on the open project, whose sidebar already says so.
**Decided without you.**

### 9. "Working" is the sidebar's rule
**Decision:** The spinner shows when any feature or project chat there would show as working in the sidebar.
**Why:** The strip and the sidebar can then never disagree.
**Decided without you.**

### 10. pocket-secretary gets an icon too
**Decision:** The agent draws it from the Android drawing file.
**Why:** No converter is needed when an agent reads the file.
**Decided without you.**

### 11. No see-through logo rule
**Decision:** Dropped. Every icon is the same colour on the same tile, so none can vanish.
**Why:** Follows from the human's choice of simple icons.

### 12. Projects already set up
**Decision:** Automatically. The project's agent draws the icon the next time the human messages it in a project chat, without asking.
**Why:** The human's answer: "Automatically." The alternative was asking for each one.
**Worth knowing:** If the agent does not get to it, it is asked again a day later at the soonest.

## Build notes

**Drawing.** A page of the project skill (`references/icon.md`) says how to find the logo and draw one shape on a 24 by 24 square. The new project-chat tool `set_project_icon` saves it, or notes that there is no logo. The agent learns to do it from one note behind the human's message (the `UserPromptSubmit` hook), sent while the project has no icon record; this covers new projects too, so the setup page needs no step.

**Checking.** The server parses the SVG, and refuses one that is broken, empty, too big, or holds script, links or outside files, telling the agent why. (Two hand-drawn samples went wrong this way: a repeated attribute left an empty tile.)

**Showing.** `ProjectIcon` uses the icon only as a mask over the letters' colour, so it cannot run script. The designed pieces are `ProjectIcon`, `WorkingFace`, the strip and phone tile, `ProjectTile` and the settings row; the design pages are `apps/web/preview/project-logos.html` and `project-logo-setting.html`. The build feeds them real data and does not restyle them. `feature.overview` gains `chatsWorking`; the browser joins it with the features' own `working`, because it swaps those rows in one at a time. A project chat's turn now refetches the overview, so the spinner does not wait for the 30s poll. DESIGN.md's rule that a spinner only sits beside a word gains this one exception; here it carries the label "Working".

**Tests.** The SVG check, the tool, the overview flag, and the tile's icon, letters and dot-before-spinner rules. The `many-projects` scenario gets a few icons and a working project; `logo-not-drawn-yet` opens a project whose agent has yet to draw one.

**Left out.** The small letter square in the questions list (`QuestionQueue.tsx`), which is outside the places the human named. The human's own logos and the icons drawn from them, used by the design pages from ignored folders, are never committed, since this repo is public.

## Review summary

- Shipped: 2026-12-23
- 12 commits · 53 files

### Review · drive review

- Outcome: dropped

- **No scenario reaches a project with a logo and no icon yet** (observation, low) — open
