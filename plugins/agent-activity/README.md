# Agent Checklist for Herdr

The Codex hooks open or update one pane in the agent's tab when a prompt is
submitted or a model request begins. The pane leaves terminal focus where it
is, shows exploration checks starting and finishing, and refreshes
public progress notes as Codex records them. When the agent publishes a
checklist, it appears in the same pane and updates as work progresses.
The pane uses the latest Markdown checkbox list in Codex commentary when
the agent has not published a structured plan. Publish the updated list
to change the displayed steps or their status.
In `/plan` mode, the published proposal starts with all steps pending.
When the turn ends, the final reply appears under **Answer** in the same pane.
Use the arrow keys or Page Up and Page Down to read longer replies.

Use `prefix+a` to hide or reopen the checklist. Closing it keeps it hidden for
the current turn. A new multi-step plan can open it again.

## Setup

Use Herdr 0.9.5 or later with Python 3.

1. Link the plugin with `herdr plugin link /absolute/path/to/plugins/agent-activity`.
2. In [the Codex hook template](hooks/codex.example.json), replace `@PLUGIN_ROOT@`
   with that same absolute path. Merge its event entries into the `hooks` object
   in your Codex home's `hooks.json`, keeping any unrelated entries. If you
   already use Agent Checklist, update the existing registrations in place.
3. Review the hooks in Codex with `/hooks` if prompted.

For exact pane matching, install the Herdr Codex integration with
`herdr integration install codex`. The hook can also match a single Codex pane
in the plan's working directory when no session ID is available.

Add this binding to your Herdr configuration to toggle the pane with `prefix+a`.

```toml
[[keys.command]]
key = "prefix+a"
type = "plugin_action"
command = "local.agent-activity.toggle"
description = "Toggle Agent Checklist"
```
