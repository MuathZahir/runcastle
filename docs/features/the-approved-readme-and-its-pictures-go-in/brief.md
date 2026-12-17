## Purpose

"The README sells today's runcastle" (read its brief at `docs/features/the-readme-sells-today-s-runcastle/brief.md`: the purpose, the human's decisions, the agent's six decisions and its build notes all still hold) wrote a new README and captured six pictures, then held them uncommitted until the human approved the pictures. The human merged on 2026-12-06, and the merge removed the feature's folder with that work still in it. Only the brief reached the epic's branch, so the README there is still the old one.

The human has now said the merge meant yes to the draft and the pictures: "Yes, restore and rebuild the capture code".

## What survives

Runcastle kept a copy of every file the agent showed in its chat. They are on this machine at `/home/muath/.runcastle/sessions/sess_cFpCMaknb1NI/shown/`:

- `file_X5Uvj0gcCOKF.md` → `README.md` (the full draft, 411 lines)
- `file_HFmEQOpluFDD.png` → `site/assets/readme-banner.png`
- `file_s1fdsV1y3pfY.png` → `site/assets/screens/questions.png`
- `file_zjehjDbvlfDa.png` → `site/assets/screens/involve.png`
- `file_0GTDhUBN_yEB.png` → `site/assets/screens/review.png`
- `file_0M4G-pWsh37a.png` → `site/assets/screens/design.png`
- `file_wbsUN0ly0ABp.png` → `site/assets/screens/note.png`

Check each picture against the path the draft README references before you place it.

What is lost: every change that agent made under `apps/web/preview/` (new states on the README shots page for the question sheet, the "Involve me in" menu, the review package with scenarios and the Design tab; the banner page without its stage row; the capture script), and the recaptured `site/assets/posts/review.webp`. The agent's own conversation may still hold those edits as tool calls: `/home/muath/.claude/projects/-home-muath--runcastle-worktrees-proj-u3T1Bff2-S2D-the-readme-sells-today-s-runcastle/867fc741-967c-4867-a413-3835e12a5a49.jsonl`, with its capture subagent's transcript beside it if one was kept. Recover from there what you can before rewriting.

## Decided with the human

- **What they get:** the README and the six pictures exactly as they were shown and approved, committed; and the capture code rebuilt, so the pictures can be redone later with one command.
- **Where it lives:** `README.md`, `site/assets/readme-banner.png`, `site/assets/screens/`, `site/assets/posts/review.webp`, `apps/web/preview/readme-shots*` and `apps/web/preview/readme-banner*`.
- **Who sees it:** first-time developers arriving on the GitHub page.

## Must not swallow

- Changes to the approved README text or to which screen each picture shows. The human approved what they saw. One exception below.
- Everything the first feature's brief ruled out: the website's pages, `CONTEXT.md`, `.runcastle/design.json`, Discord.
- Renaming or deleting a picture a site page uses.

## Understood

- **Commit the approved files first, as your first commit**, before any other work, so they cannot be lost again. Never hold finished work uncommitted while waiting for anyone.
- **The one exception to "exactly as shown":** the draft was written before "Runcastle opens the browser on start" merged, and it kept the old three lines about what `runcastle` does when started. The epic's branch now has the new wording of those lines ("Then run `runcastle`: it opens the app in your browser…", the comment beside `runcastle` under "Install by hand", and step 1 of the first-run list). Keep the branch's wording for those three places. `packages/server/test/readme.test.ts` checks some README lines; run it.
- The rebuilt capture code is proven when running it produces pictures that match the approved ones closely. If a rebuilt picture differs in a way a reader would notice, keep the approved file and say so in your last message; do not swap in a different picture.
- Regenerate `site/assets/posts/review.webp` from the approved `review.png`, at the size the other posts' pictures have (1840 wide), since the compare pages use it.
- The `apps/web/preview/readme-shots*` files on the branch are as "The site's and README's pictures show today's app" left them on 2026-11-29; its brief says how capture works (1440x900, twice the pixels, Playwright under node, not bun).

## Ordering

Waits on nothing. Nothing waits on it.

Involve me in: Result only

## Build notes

The README and the six pictures went in first, byte for byte from the copies runcastle kept of what the earlier chat showed; each picture was checked against the path the draft gives it. The only text change is the one the brief allows: the three lines about what `runcastle` does on start keep the branch's newer wording ("opens the app in your browser").

The capture code was not rewritten: the earlier capture agent made every edit through shell scripts, and those scripts are still in its saved conversation. They were replayed in order against the same files (unchanged on the branch since 2026-11-29), each replacement checked to have matched. One doc comment had not matched in the first run either and was fixed by hand. `node apps/web/preview/readme-shots-capture.mjs questions involve design review note banner`, against the web dev server, redoes the six pictures.

Proof: a full capture with the rebuilt code differs from the approved pictures in at most 0.08% of pixels, all of it in things that move (spinners, the message box's shimmer, the "Working 6m 5s" clock). The approved files stay as committed. `site/assets/posts/review.webp` was regenerated from the approved `review.png` at 1840×1150 by the script's own `post-review` step.

The README content test pinned two retired things the approved text no longer says: the four stages (Planning, Build, Review, Shipped) and "before your first round". Those two checks now pin the four "Involve me in" levels and "before the first build". The grep for retired words finds only the idiom "the other way round".

No scenarios: nothing in the app changed, and the README is read on GitHub. The review reads the diff.

Running the capture writes over the committed pictures (and, with `review`, over `posts/review.webp`), as it always has: that is how pictures get redone. To compare instead, copy the fresh ones aside and `git checkout` the approved files. The README test now also checks that every picture the README links exists.

## Review summary

- Shipped: 2026-12-07
- 8 commits · 15 files

### Review · gates review

- Outcome: dropped

- **The README shots page types two of the app's storage keys by hand instead of importing them** (defect, low) — fixed: ee1f62b5 imports PREVIEW_WIDTH_KEY and PANEL_SHARE.key; a fresh Design capture still matches the approved picture (0.002% of pixels differ).
- **Small leftovers in the rebuilt capture code: a stale comment, a dead state check, an unneeded cast** (defect, low) — fixed: ee1f62b5: stage comment names the design moment, the dead 'typing' check is gone, the `as Need` cast is dropped (preview typecheck clean).
- **Nothing checks that the README's picture links point at real files** (observation, low) — open
- **Re-running the capture command overwrites the approved pictures and review.webp; I did not rerun it to confirm the 0.08% match** (observation, low) — open
