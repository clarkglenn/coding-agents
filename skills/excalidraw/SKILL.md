---
name: excalidraw
description: Draw diagrams with the Excalidraw CLI (the repo's own install, or npx) — turn Mermaid into editable Excalidraw scenes, and render .excalidraw or Mermaid files to PNG or SVG, locally and without an account. Use whenever the user wants a diagram, drawing, sketch, flowchart, sequence/ER/state diagram or architecture picture for docs/, a PR or a README, wants an .excalidraw or .mmd file rendered or exported to an image, or mentions Excalidraw, even if they don't name the CLI.
---

# Excalidraw CLI

**First decide whether you need it.** A plain ` ```mermaid ` block in Markdown renders on GitHub
and Azure DevOps without any of this; for a diagram in a README, PR description or doc that
renders Mermaid, write that and stop. Reach for the CLI when the target doesn't render Mermaid
(e.g. `docs/` is imported into knowledge bases), when an image file is needed, when the layout
needs more care than Mermaid gives, or when people should be able to keep editing the picture in
Excalidraw.

Run the CLI through [`excalidraw.sh`](scripts/excalidraw.sh) in this skill's `scripts/` folder, never `yarn excalidraw`,
`npx` or a global install directly. The script picks the right one, so the skill works in any repo:

- The repo has `@excalidraw/cli` installed (`node_modules/.bin/excalidraw` at the git root): it
  runs that, so everyone gets the version the repo pins. Yarn Plug'n'Play repos have no
  `node_modules`; there it runs `yarn run excalidraw` when `.pnp.cjs` shows they are installed.
- The repo's `package.json` lists it but it isn't installed (e.g. a fresh worktree): it stops
  and says so. Run the repo's install (`yarn install`, `npm install`, …), then retry.
- Otherwise: it runs the version pinned in the script with `npx -y @excalidraw/cli@<version>`, so nobody runs a release that came out minutes ago. That needs network access
  to the npm registry.

In the commands below, `$SKILL` stands for this skill's folder (the base directory shown when the
skill loads). Shell variables don't carry over between commands, so write the real path, or set
`SKILL=…` at the start of each command. Every CLI command has `--help`; the package's own guides
are in its `docs/` folder (`node_modules/@excalidraw/cli/docs/` when the repo has it installed).

Some steps name Claude Code tools: `AskUserQuestion` to ask the user, `show_image` to show a
picture, and the scratchpad directory (`$SCRATCHPAD`) for previews. If your agent doesn't have
them, ask in plain text, give the user the PNG's path, and use a temporary directory
(`mktemp -d`) as `$SCRATCHPAD`.

## Local only: no login, no Excalidraw+

Use only the local commands: `mermaid` and `render`. Don't run `login`, `scenes …`, `collections …`,
`mcp` or anything else that needs `EXCALIDRAW_API_KEY`. Those upload drawings to the Excalidraw+
cloud.
If the user wants a scene shared in Excalidraw+, hand them the `.excalidraw` file to import themselves.

## Always save as `<name>.excalidraw.svg`: clean style, drawing embedded

Our diagrams are `<name>.excalidraw.svg`: an SVG that renders anywhere and also carries the
editable drawing, so opening it in excalidraw.com or the VS Code Excalidraw extension lets you
keep editing it. They use a clean style, not Excalidraw's hand-drawn default: straight lines,
crisp shapes and a sans-serif font, because they go into specs and docs where a sketchy look
reads as unfinished.

The CLI has no flag for either. Both come from the scene JSON, so every render goes through
[`clean.jq`](scripts/clean.jq) in this skill's `scripts/` folder, which sets:

- `appState.exportEmbedScene: true`: embeds the drawing. Without it the SVG has an empty
  `<metadata/>` and can't be edited again.
- `roughness: 0` on every element: no wobbly lines or shapes.
- `fontFamily: 6` (Nunito) on text: Excalidraw embeds it in the SVG, so it looks the same
  everywhere. `5` is the hand-drawn Excalifont that `mermaid` uses.
- `roundness: null` on arrows and lines: straight segments, not curves.
- Filled arrowheads (`triangle`) instead of the open `arrow` heads `mermaid` draws. Other heads,
  such as the crow's feet in `erDiagram`, are kept.
- A light grey solid fill (`#f1f3f5`) on rectangles, ellipses and diamonds that have no
  colour (transparent, or the white `mermaid` uses). A shape without a fill can only be
  selected by clicking its border in the editor; with a fill, clicking anywhere inside it
  works, and the shapes stand out from the page. Other fills are kept, so to colour
  shapes by meaning (e.g. one colour per bounded context), set `backgroundColor` before
  `clean.jq` and keep it light so the text stays readable.

**`erDiagram`: colour each entity's header.** For Mermaid ER diagrams, also run
[`er-headers.jq`](scripts/er-headers.jq) before `clean.jq`. It gives the name row of each entity (above
its first divider line) its own light colour from a fixed palette, so entities are easy to tell
apart. It adds a coloured header rectangle to each entity's group and moves the entity name onto
it (Excalidraw draws bound text with its container, so the name would otherwise be hidden). It is
idempotent, so it is safe on a scene extracted from an SVG that already has headers. Don't use it
for other diagram types: it treats every grouped rectangle as an entity.

**`sequenceDiagram`: warn the user first.** Excalidraw has no sequence diagrams. The converter
draws one as loose boxes, lines and arrows: the arrows aren't bound to the participants or
lifelines, so moving a participant in the editor leaves its messages behind. Before you draw one,
tell the user this and ask (AskUserQuestion) whether they want it in Excalidraw anyway or as a
Mermaid diagram. Mermaid is often the better fit: the `.mmd` stays the source, GitHub and Azure
DevOps render a ```` ```mermaid ```` block in markdown, and changing a message is a one-line edit.
If they want Mermaid rendered to an SVG or PNG file, it can be done with the mermaid-cli Docker
image: read https://raw.githubusercontent.com/mermaid-js/mermaid-cli/refs/heads/master/README.md
for the current command before running it, rather than going from memory.

**`sequenceDiagram` in Excalidraw: one-line labels, coloured participants.** If the user still
wants Excalidraw, also run [`sequence.jq`](scripts/sequence.jq) before `clean.jq`. It does two things:

- **Spacing.** `mermaid` wraps message labels to fit a fixed gap between participants, often
  pushing a single word onto a second line. Where a label fits on one line in a gap of at most
  450px (`MAX_GAP`), the participants are moved apart as far as needed and the label is put on
  one line. Longer labels stay wrapped. A message that skips participants is only unwrapped if
  it already fits across the gaps it spans.
- **Colour.** Each participant gets its own border and light fill colour from a fixed palette,
  in lifeline order from left to right; its top and bottom boxes and its activation bars share
  that colour. Notes and other boxes are left alone.

Safe to run again. Don't use it for other diagram types: it treats vertical lines as lifelines.

```bash
# erDiagram: Mermaid → coloured headers → clean, embedded SVG
"$SKILL"/scripts/excalidraw.sh mermaid model.mmd --out - \
  | jq -f "$SKILL"/scripts/er-headers.jq \
  | jq -f "$SKILL"/scripts/clean.jq \
  | "$SKILL"/scripts/excalidraw.sh render - --out model.excalidraw.svg

# sequenceDiagram: Mermaid → one-line labels + coloured participants → clean, embedded SVG
"$SKILL"/scripts/excalidraw.sh mermaid seq.mmd --out - \
  | jq -f "$SKILL"/scripts/sequence.jq \
  | jq -f "$SKILL"/scripts/clean.jq \
  | "$SKILL"/scripts/excalidraw.sh render - --out seq.excalidraw.svg

# Mermaid → clean, embedded SVG (the usual way to make a diagram)
"$SKILL"/scripts/excalidraw.sh mermaid flow.mmd --out - \
  | jq -f "$SKILL"/scripts/clean.jq \
  | "$SKILL"/scripts/excalidraw.sh render - --out flow.excalidraw.svg

# Existing .excalidraw scene → clean, embedded SVG
jq -f "$SKILL"/scripts/clean.jq flow.excalidraw \
  | "$SKILL"/scripts/excalidraw.sh render - --out flow.excalidraw.svg

# Check it embedded (prints 1; 0 means not editable)
grep -c 'payload-start' flow.excalidraw.svg
```

Don't run `mermaid … --out x.svg` or `render x.excalidraw --out x.svg` directly: they skip
`clean.jq`, so the drawing comes out hand-drawn and isn't embedded. `mermaid` sizes boxes for
Excalifont; Nunito has fit them so far, but check the preview for clipped labels.

## Other commands

```bash
# Mermaid → Excalidraw scene JSON (to hand-edit before rendering)
"$SKILL"/scripts/excalidraw.sh mermaid flow.mmd --out flow.excalidraw
# --elbow gives right-angled arrows
"$SKILL"/scripts/excalidraw.sh mermaid flow.mmd --out flow.excalidraw --elbow

# Scene → PNG (where SVG isn't accepted)
"$SKILL"/scripts/excalidraw.sh render flow.excalidraw --out flow.png --scale 2
"$SKILL"/scripts/excalidraw.sh render flow.excalidraw --out flow.png --theme dark --transparent

# One image per frame (slides), numbered in presentation order
"$SKILL"/scripts/excalidraw.sh render deck.excalidraw --all-frames --out slides/
```

- Output format follows the `--out` extension (`.excalidraw`, `.svg`, `.png`). `-` means stdin/stdout.
- Commands print JSON (path, size, element count) and exit 1 on error. A Mermaid syntax error
  names the line and column.
- Mermaid flowcharts, sequence, class, ER and state diagrams, Gantt, quadrant charts and
  timelines become editable shapes; other types (e.g. pie) become a single image.
- `--out` overwrites an existing file without asking.

Other options worth knowing (`render` and `mermaid` share the image ones):

| Option | Use |
| --- | --- |
| `--font-size <px>` | Mermaid label size (default 20); raise it for dense diagrams shown small. |
| `--padding <px>` | Margin around the drawing (default 20); ignored for frames. |
| `--max-width` / `--max-height <px>` | Cap PNG size, e.g. for a PR attachment; aspect ratio is kept. |
| `--frame-id <id>` | Render one frame, clipped to it (ids: see below). |
| `--timeout <ms>` | Browser start + render deadline (default 30000); raise it with Firefox or a huge scene. |

List a scene's frames (id and name) to pick one for `--frame-id`:

```bash
jq -r '.elements[] | select(.type=="frame") | "\(.id) \(.name)"' deck.excalidraw
```

## Upgrading

Without a repo install, the version comes from the pin in `excalidraw.sh`, which the package maintainers update. With one,
`excalidraw update` won't upgrade a project dependency; it only says what to run. Use the repo's
package manager instead (`yarn up @excalidraw/cli`, `npm install -D @excalidraw/cli@latest`, …),
then re-render one diagram to check nothing changed.

## Browser and the Bash sandbox

Rendering and Mermaid conversion drive a locally installed Chrome/Edge/Chromium (Firefox as a
fallback). Inside the Claude Code Bash sandbox Chrome can't start and fails with
`Failed to create a ProcessSingleton for your profile directory`. That's the sandbox, not a
broken install: rerun the same command with the sandbox disabled and say so to the user. If no
browser is found, pass `--browser-path` or set `EXCALIDRAW_BROWSER_PATH`.

## Workflow

1. **Write the diagram as Mermaid** (`.mmd`) — it's the quickest way to get a correct layout,
   and it diffs well in review.
2. **Render to `<name>.excalidraw.svg` with the drawing embedded** (pipeline above) and run the
   `grep -c payload-start` check. The SVG is the editable source, so no separate `.excalidraw`
   file is needed. Commit the `.mmd` beside it too, since regenerating from Mermaid is the
   easiest way to change the layout.
3. **Look at it, then show it.** `show_image` and Read take PNG, not SVG, so render a preview
   PNG into the scratchpad (not next to the source; it isn't committed):
   `"$SKILL"/scripts/excalidraw.sh mermaid flow.mmd --out - | jq -f "$SKILL"/scripts/clean.jq | "$SKILL"/scripts/excalidraw.sh render - --out "$SCRATCHPAD/flow.png" --scale 2`,
   with `$SCRATCHPAD` standing for your scratchpad directory (same `clean.jq`, so the preview
   matches the SVG). Read it to catch clipped labels, a wrong relationship or a wrong flow,
   and fix those in the `.mmd`. Then show it with `show_image`.
4. **Ask whether to rework the layout.** Mermaid's auto-layout is a start, not a finish: long
   detours, diagonal kinks, crossing connectors, labels squeezed between markers. Name the
   problems you see in the preview and ask the user (with AskUserQuestion) whether you should
   rework the layout, and tell them the trade-off: afterwards the `.mmd` no longer matches and
   the SVG becomes the only source. Don't rework unasked; for a quick sketch the auto-layout
   is fine. If they say yes, follow "Reworking a drawing" below.
5. **Once the SVG has been reworked or hand-edited, it is the source.** Regenerating from the
   `.mmd` would throw that work away, so from then on edit the SVG (in Excalidraw with
   "Embed scene" on, or with "Reworking a drawing"), keeping the `.excalidraw.svg` name.
   Offer to delete the `.mmd` so nobody regenerates from it by mistake.
6. **PNG only where SVG isn't accepted**, e.g. PR attachments
   (`gh … --attach flow.png#alt text`), with `--scale 2` for readability.

## Reworking a drawing

Use this when the user asked for a better layout (workflow step 4), or wants an existing
`.excalidraw.svg` changed and has no Mermaid source for it. You don't need Mermaid: the SVG
carries the whole drawing, so pull it out, edit the JSON with a small Python script in the
scratchpad, and render it back. Only start once the user has said yes.

1. **Extract the drawing** from the SVG:
   ```bash
   python3 -I "$SKILL"/scripts/extract-scene.py flow.excalidraw.svg > "$SCRATCHPAD/flow.excalidraw"
   ```
2. **Take inventory**: which group is which shape, and what each connector joins.
   ```bash
   # shapes: rectangle id, group id, title (the text bound to the rectangle), position and size
   jq -r '.elements as $e | $e[] | select(.type=="rectangle") | . as $r
     | ($e[] | select(.containerId==$r.id) | .text) as $t
     | "\($t)\t\($r.id)\tgroup=\($r.groupIds[0])\t\($r.x),\($r.y) \($r.width)x\($r.height)"' "$SCRATCHPAD/flow.excalidraw"
   # connectors: id, start shape -> end shape, markers, label
   jq -r '.elements as $e
     | ($e | map(select(.containerId) | {(.containerId): .text}) | add) as $text
     | $e[] | select(.type=="arrow")
     | "\(.id)\t\($text[.startBinding.elementId]) -> \($text[.endBinding.elementId])\t\(.startArrowhead)/\(.endArrowhead)\t\($text[.id] // "")"' "$SCRATCHPAD/flow.excalidraw"
   ```
3. **Plan the layout on paper first**: rows and columns so related shapes are neighbours, and
   an arrangement where no connectors cross. For an ER diagram there usually is one: shapes
   that link to almost everything go in the middle, ones with few links go on the edge. Leave
   ~150 px wherever a connector has to fit a label and two markers.
4. **Write a script** (`$SCRATCHPAD/relayout.py`) with a target position per shape and a route
   (list of absolute points, start shape → end shape) per connector, applying the rules below.
   A script, not hand edits, so you can tweak a number and rerun.
5. **Preview, look, repeat**: render a PNG through `clean.jq`, Read it, and adjust until
   nothing crosses, every connector is straight or right-angled and every label is readable.
6. **Write the SVG** and check it is still editable:
   ```bash
   jq -f "$SKILL"/scripts/clean.jq "$SCRATCHPAD/flow.excalidraw" \
     | "$SKILL"/scripts/excalidraw.sh render - --out flow.excalidraw.svg
   grep -c 'payload-start' flow.excalidraw.svg
   ```
   Show before and after with `show_image` (`compare` = the old preview).

### Rules for the scene JSON

What `mermaid` produces and what you have to keep consistent:

- **A shape is a group.** An ER entity or flowchart node is a `rectangle` plus its divider
  `line`s and `text`s, all sharing one id in `groupIds`. Move a shape by adding the same dx/dy
  to `x`/`y` of every element in its group.
- **Connectors are `arrow`s**: `x`/`y` is the first point, `points` are relative to it, and
  `width`/`height` is the points' bounding box. Each end is bound to a shape via
  `startBinding`/`endBinding` `{elementId, fixedPoint: [fx, fy]}`, where `fixedPoint` is the
  attach point as a 0–1 fraction of that shape's box. Update it whenever you move an end, or
  Excalidraw snaps the arrow back when someone edits the drawing. Leave a 6 px gap between the
  arrow's end and the box, as `mermaid` does. Never swap start and end: cardinality and
  arrowheads (`startArrowhead`/`endArrowhead`, e.g. `cardinality_zero_or_many`) belong to them.
- **Route orthogonally**: horizontal and vertical segments only, each end segment
  perpendicular to the side it leaves or enters, with at least ~30 px of straight run so the
  marker has room. Set `roundness: null`.
- **Connector labels** are `text` elements with `containerId` = the arrow. The renderer ignores
  their `x`/`y` and places them at `labelPosition`, a 0–1 fraction along the arrow's path
  length. Set it to the centre of the longest segment
  (`(length before that segment + half its length) / total length`), and set `x`/`y` there too
  for editors that use them.
For small tweaks (rename a label, recolour a box), edit `text` / `strokeColor` /
`backgroundColor` the same way. Images in a scene must be embedded in the file; image URLs
aren't loaded.
