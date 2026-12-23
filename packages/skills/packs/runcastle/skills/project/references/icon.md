# The project's icon

One small shape in one colour, drawn from the project's logo. Runcastle paints it on the project's tile in the colour its letters had, so every project looks alike and still reads at a glance. You draw it yourself, here: no feature, no routing card, no question first.

## Find the logo

Look for the picture the project's own users know it by: an app icon, a favicon, the logo in the README or on the site. Search tracked files only (`git ls-files`), and open what you find; a file named "marker" or "icon" is often a test screenshot or a button. A drawing in a format a browser cannot show, such as Android's vector XML, works too, since you read its shapes.

**No logo in the repo? Call `set_project_icon` with nothing.** The tile keeps its letters. Never invent a mark, and never use a general one such as a folder, a gear or a code bracket.

## Draw it

- **One idea.** Keep the part people would recognise and drop the rest: words, shading, small detail, the background square. A logo that is a letter in a shape is that letter in that shape.
- **Size.** `viewBox="0 0 24 24"`, the mark filling about 2 to 22 each way. It shows at about 20 pixels, so lines are 2 thick or near it, and gaps at least 1.5.
- **One colour.** `fill` and `stroke` take only `currentColor` or `none`. Only the shape counts, so white does not cut a hole: put the hole in the same path, with `fill-rule="evenodd"`.
- **Plain shapes.** `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, grouped with `g`. No text, styles, gradients, masks, links or comments.
- Do not trace. A few points placed by eye read better than a hundred copied ones.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M12 2 22 9v13H2V9z M9 14h6v8H9z"/></svg>
```

## Check and save

If this machine already has something that turns an SVG into a picture, look at yours at 20 and at 200 pixels beside the logo, working in the system's temp folder. Do not install anything for it, and leave no file in the repo.

Then call `set_project_icon` with the SVG text and `drawnFrom`, the logo's path in the repo. A refusal says what is wrong; fix that and call again. After a third refusal, stop and say so in one line.

Asked to change an icon, draw it again the way the human describes and save over it. They can go back to letters under Settings, This project.
