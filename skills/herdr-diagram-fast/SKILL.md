---
name: herdr-diagram-fast
description: Show, display, or view a diagram in a Herdr pane using the fast diagram script. Use when the user combines "diagram" with "show", "display", or "view", including "create a diagram and show it", "display this diagram", and "view the diagram". The user does not need to mention Herdr, Mermaid, or this skill. Requires running inside Herdr.
---

When a request pairs a diagram with showing, displaying, or viewing it, use this
skill automatically inside Herdr. Treat equivalent phrasing and word order the same.
Use this helper as the first display action for those requests; it handles the pane
lookup and existing diagram plugin. Requests only for diagram source or an explanation
of diagrams do not require opening a viewer.

Choose pane reuse from the user's requested presentation:

- For one diagram, edits, replacements, or successive diagrams, reuse the viewer
  bound to this conversation. Calling the helper normally does this automatically.
  Multiple diagrams alone do not require multiple panes; the viewer can retain them.
- For "two panes", "separate panes", "beside each other", "side by side", or a
  request to compare diagrams simultaneously, keep each diagram visible in its own
  viewer. Updating one diagram should reuse its assigned viewer and leave the other
  displayed diagram in place. Do not send both to the same source binding.
- Reuse suitable viewers already created for this conversation before opening more.
  Preserve the user's focus and any unrelated panes. Honor a requested layout;
  otherwise split a wide viewer right and a narrow viewer down.

Run the bundled helper directly, without rediscovering the Herdr CLI or running doctor first:

```bash
python3 /Users/glenng/.codex/skills/herdr-diagram-fast/scripts/show.py --title "Simple workflow" - <<'EOF'
flowchart TD
    A[Start] --> B[Work] --> C[Done]
EOF
```

The helper verifies that it is inside Herdr, resolves the caller using a saved terminal identity or process ancestry,
and invokes the installed `herdr-diagram show` command with a live pane ID. The plugin
opens or reuses its viewer and preserves focus. It requires `herdr`, `herdr-diagram`,
Python 3, and the installed diagram plugin. File input and `--format` are also supported.

For separate viewers, the plugin keeps one viewer per source-pane binding. Show the
first diagram with the helper, then identify its live viewer pane in the same tab.
Show the second with the native CLI using that viewer as its source binding:

```bash
herdr-diagram show --pane <first-viewer-pane-id> --title "Second diagram" second.mmd
```

This opens or reuses a second viewer while retaining the first diagram. Record which
source binding belongs to each displayed diagram and reuse it for later edits. Resolve
IDs from live state; never copy IDs from earlier examples. Use the native CLI for this
secondary binding: the helper's explicit `--pane` option records the conversation's
caller identity and should not be used to select a secondary viewer. For an explicit
side-by-side layout, inspect the live layout and use Herdr pane layout controls to
place the viewers beside each other. Verify both viewers exist before reporting
success; queued output alone does not confirm that a pane opened.

Use a short title and omit custom themes so the diagram follows the terminal theme.
For successful display, include `[diagram: Simple workflow]` on its own line in the
answer, using the exact title. Do not also paste source unless requested.

If the helper fails, inspect the reported error before retrying. A queued diagram is
not confirmation that a pane opened. If process ancestry cannot identify the caller,
use `--pane` only with a verified live pane ID; do not choose a pane from focus alone.
Codex app-server commands may run outside the pane's process tree. In that case, supply
`--pane` once after identifying the caller from the live pane list and conversation.
The helper remembers its stable terminal ID for this Codex thread and follows pane ID
changes on later calls. It never uses a saved mapping for another thread or socket.
