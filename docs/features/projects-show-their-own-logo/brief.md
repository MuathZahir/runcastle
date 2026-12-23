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
