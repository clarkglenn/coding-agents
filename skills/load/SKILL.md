---
name: load
description: Loads skills kept as references on demand - prints the front matter (name, description) of one reference, or of every reference in a group, and the file that holds its full instructions. Use whenever the user types /load <name>, asks to load a skill (e.g. "load the tdd skill"), or asks to load, enable or use one of the references or groups listed in this skill.
---

# Load references

This skill carries skills from other repos as references (listed below, by group). They aren't installed as skills, so you don't know about them until one is loaded.

When the user runs `/load <name> [<name> ...]`, first check your tool list for `mcp__cs__load`, the `load` tool of the `cs` MCP server. It may be listed by name only, as a deferred tool; then fetch it first (in Claude Code: ToolSearch with `select:mcp__cs__load`). If you have it, call it with the names, and don't run the script. It returns the same as the script, and also makes each loaded reference a slash command, `/cs:<name>` in Claude Code; mention it when you tell the user what was loaded.

Only without that tool, run this from the folder this `SKILL.md` is in:

```sh
node scripts/load.mjs <name> [<name> ...]
```

Each `<name>` is a reference or a group; a group loads every reference in it, and a reference in a group can also be loaded on its own. Both print each reference's front matter and the file to read for its instructions.

Then:

1. Tell the user what was loaded: each name with a few words from its description.
2. From now on, treat each loaded reference like a skill: when a task fits its description, read the file named for it and follow it. Don't read it before that.
3. A loaded reference may tell you to use another skill (`technical-writing` says to apply `unslop`). If that skill is in the list below and not loaded yet, load it the same way before you follow the reference.

Without a name, or with an unknown one, show the user the list below and ask which to load.

<references>
- pstack (https://github.com/backnotprop/pstack)
  - architect
  - arena
  - automate-me
  - benchmark-checklist
  - blast-radius
  - bro
  - correct
  - create-verification-skill
  - figure-it-out
  - how
  - in-your-own-words
  - interrogate
  - ketchup
  - ketchup-video
  - maintain-verification-skill
  - no-comments
  - poteto-help
  - poteto-mode
  - principle-attack-the-premise
  - principle-boundary-discipline
  - principle-build-the-lever
  - principle-encode-lessons-in-structure
  - principle-exhaust-the-design-space
  - principle-experience-first
  - principle-explain-the-number
  - principle-fix-root-causes
  - principle-foundational-thinking
  - principle-guard-the-context-window
  - principle-laziness-protocol
  - principle-make-operations-idempotent
  - principle-migrate-callers-then-delete-legacy-apis
  - principle-minimize-reader-load
  - principle-model-the-domain
  - principle-never-block-on-the-human
  - principle-outcome-oriented-execution
  - principle-prove-it-works
  - principle-redesign-from-first-principles
  - principle-separate-before-serializing-shared-state
  - principle-sequence-verifiable-units
  - principle-subtract-before-you-add
  - principle-test-behavior-not-implementation
  - principle-type-system-discipline
  - recall
  - reflect
  - reframe
  - setup-pstack
  - sharpen
  - show-me-your-work
  - swarm
  - tdd
  - teach
  - technical-writing
  - typescript-best-practices
  - unslop
  - why
</references>

These skills were excluded and have to be installed from each repository manually.

<excluded_references>
- pstack (https://github.com/backnotprop/pstack)
  - create-formal-verification-skill
  - maintain-formal-verification-skill
  - make-bot-ui
  - statechart
</excluded_references>
