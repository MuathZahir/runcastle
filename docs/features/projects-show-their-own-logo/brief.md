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

Check first: 7, 8, 11

### 1. Real logos, letters otherwise
**Decision:** Each project shows its own real logo in its own colours. One with no logo keeps its letters until the human chooses an image or asks an agent to make one. Never a generic icon.
**Why:** The human's choice, over an agent giving every project an icon automatically.

### 2. A spinner in the corner while something works
**Decision:** A small, quiet spinner sits in the tile's corner while something is working in that project. When the project needs the human, the dot shows there instead.
**Why:** The human's words: "Maybe also if something is working in it a loader shows."

### 3. Tiles stay in place, dots stay as they are
**Decision:** The order set by dragging, Alt+1 to 9, and the yellow and green dots do not change.
**Why:** The human chose "Stay in place" over moving waiting projects up, and turned down a stronger mark.

### 4. Where and who
**Decision:** The left strip, the phone's project row and the All projects page, for every runcastle user and any repo.
**Why:** The human's choice.

### 5. Runcastle finds the logo by file name, with no agent
**Decision:** Runcastle looks through the files git tracks for the usual logo names (app icon, logo, favicon) in the usual folders, and takes the best match. It skips wide wordmarks, which cannot be read in a small square, and anything in test, docs or example folders. No match means letters.
**Why:** It is instant, free and gives the same answer each time. Asking an agent to pick would cost a run per project.
**Decided without you.**

### 6. A changed logo shows by itself
**Decision:** When the logo file changes in the project's folder, the tile follows within about a minute, with no restart. An image the human or an agent chose is runcastle's own copy, so it stays until it is changed.
**Why:** Chosen over a "refresh" button nobody would remember.
**Decided without you.**

### 7. Changing a logo lives in the project's settings, or in a request to an agent
**Decision:** Settings → This project gets a Logo row: choose an image, use letters, or go back to the repo's logo. A project chat can also set the logo when asked, from a file in the repo or one it drew. An agent never changes it unasked.
**Why:** One place to look, over a second menu on every tile.
**Decided without you.**
**Worth knowing:** A chosen logo is kept by runcastle on this machine and is never written into the repo, so a teammate does not see it.

### 8. The project in front shows its spinner too
**Decision:** The spinner shows on every project where an agent is working, including the open one. The dot still never shows on the open one, as today.
**Why:** The human asked for it on any working project. The alternative was hiding it on the open project, whose sidebar already says so.
**Decided without you.**

### 9. "Working" is the sidebar's rule
**Decision:** The spinner shows when any feature or project chat there would show as working in the sidebar.
**Why:** The strip and the sidebar can then never disagree.
**Decided without you.**

### 10. pocket-secretary keeps its letters
**Decision:** Its only logo is an Android drawing file that a browser cannot show, so runcastle does not convert it. The human can choose an image or ask an agent to make one from it.
**Why:** A converter for one file format is machinery that few projects would use.
**Decided without you.**

### 11. A logo with no background stands on its own
**Decision:** A logo that fills its square fills the tile. A see-through one is drawn at full size straight on the strip, with no square behind it. Only when it would vanish (a dark logo in the dark theme, a white one in the light theme) does it get a solid white or black tile, like an app icon.
**Why:** The human despises "icons with a squarish background". The alternative is a white tile behind every see-through logo.
**Decided without you.**

## Build notes

**Finding.** A server service lists the project's tracked files (`git ls-files`), scores exact file names (`apple-touch-icon`, `icon-<size>`, `icon`, `app-icon`, `logo`, `favicon`, iOS `AppIcon` and Android `ic_launcher` pictures) in the usual asset folders, prefers an app icon over a logo over a favicon, then the shallowest path. It skips test, docs, example and dependency folders, pictures wider than about 5:4, and files over 5 MB. PNG, SVG, WebP, JPEG and ICO only. The pick is cached per project and checked again at most once a minute, against the file's time and size.

**Choosing.** The projects table records the source (repo, chosen by the human or an agent, or letters). A chosen image is copied into runcastle's data folder. The Settings row uploads one; a project chat gets one new tool that takes a file path or SVG text, or goes back to the repo's logo or to letters. Every change emits an event.

**Serving.** One image route per project with a version in the address, so a changed file shows at once. An SVG goes out with `nosniff` and a sandbox policy, and the app only ever draws it in an `<img>`, so it cannot run script. The repo path is resolved and must stay inside the project.

**Showing.** The designed pieces are `ProjectLogo`, `WorkingCorner`, the strip and phone tile, `ProjectTile` and `LogoSetting`; the design pages are `apps/web/preview/project-logos.html` and `project-logo-setting.html`. The build feeds them real data and does not restyle them. `feature.overview` gains one "something works here" flag, from the feature rule plus the project's chats. DESIGN.md's rule that a spinner only sits beside a word gains this one exception; here it carries the label "Working".

**Tests.** The finder over file lists taken from real repos (every logo named in the brief, and pocket-secretary's "marker" screenshots as the trap), the image route (SVG headers, a link out of the repo, a missing file), the overview flag, `logoLook` over small pictures, and the tile's dot-before-spinner rule. The `many-projects` scenario gets a few logos and a working project.

**Left out.** Converting Android drawing files. The small letter square in the questions list (`QuestionQueue.tsx`), which is outside the places the human named. The human's own logo files, used by the design pages from an ignored folder, are never committed, since this repo is public.
