---
name: spec
description: Generate executable tests from STORIES.md via the tdd-specs skill. Stories-first, idempotent, pending by default.
argument-hint: "[scope or story id, optional]"
model: sonnet
---

# spec

Use the host’s invocation syntax in handoffs: `$skill-name` in Codex and `/skill-name` in Claude Code.

Turn `STORIES.md` into executable tests using the **`tdd-specs`** skill.
This command is the bridge between agreed stories and red checks that
`/build-loop` will turn green.

## Scope

- IN: generating spec files from finalized stories; helping author stories
  when none exist yet; reporting on existing specs.
- OUT: writing implementation code (`/build-loop`); changing requirements
  (`/explore`, `/design`); ordering tasks (`/planout`).

## Preflight (refuse early)

From the consuming project root, resolve its private catalog:

```sh
python3 "<installed toolkit-init skill directory>/scripts/catalog.py"
```

Use the printed directory for the planning files below. An existing project
`docs/` file can seed a missing private copy. Preserve the original and any
existing private edits.

1. **Require project info.** If `PROJECT.md` is missing or still a stub
   (mostly `TODO`s), **refuse** and tell the user:
   `No PROJECT.md — run /explore first to define what we're building.`
2. **Require a spec.** If `SPEC.md` is missing or a stub, **refuse**:
   `No SPEC.md — run /design first so there's something to spec against.`
3. **Stories check.** If `STORIES.md` is missing or empty, do NOT refuse —
   instead, **help create them**: invoke the `user-stories` skill to author
   `STORIES.md` from SPEC.md before continuing.

## Behavior

1. Read `PROJECT.md`, `SPEC.md`, `STORIES.md`,
   `ARCHITECTURE.md` (for context), and the repository's existing test
   files so you can follow its current conventions.
2. **If specs already exist for a story, LEAVE THEM ALONE.** Do not
   overwrite, edit, rename, or reorganize. Report what was found and tell the
   user you can overwrite on explicit request.
3. For stories with **no corresponding tests**, delegate to the `tdd-specs`
   skill and generate ordinary failing tests in the project's existing
   framework.
4. **Every newly generated test is red or pending by default** using the
  repository's existing framework conventions. They must never read as green
  completed coverage before implementation exists.
5. Specs must align to stories, but **names should read naturally**:
  - **File name:** a readable name from the story title that matches the
    repository's existing test naming style.
  - **Outer construct:** the human-readable behavior grouping, no id.
   - Record story-to-test paths in the private backlog when traceability is needed.
6. Never invent acceptance criteria. If a story is underspecified, stop and
   send the user back to refine it via the `user-stories` skill.

## Produce

- **New test files** for stories without existing coverage, all in a red or
  pending state, using the project's existing layout.
- **No edits** to specs that already exist. Period.
- **MEMORY.md**: append a single dated entry summarizing what was
  generated this run (story ids covered) and what was skipped (story ids
  already had specs).

## Hand off

Report:
- Stories with **specs created** (count + ids).
- Stories **skipped** because specs already exist (count + ids + file paths).
- Stories **not specced** because they were underspecified (count + ids).
- One line: `Existing specs were not modified. Ask explicitly if you want
  them overwritten.`

Then:
`Suggested next: /build-loop — specs are pending and ready to turn green.`
