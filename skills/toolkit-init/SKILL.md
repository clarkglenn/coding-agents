---
name: toolkit-init
description: Scaffold project instructions and the project’s private planning catalog.
argument-hint: "[project name]"
model: sonnet
---

# Toolkit initialization

Use the host’s invocation syntax in handoffs: `$skill-name` in Codex and `/skill-name` in Claude Code.

Stand up the working files for a project so the later phase commands have
something to fill. You **create structure, not content** — stubs with headings
and TODOs, never invented decisions.

In Codex, use `AGENTS.md` for the project instructions described below. In Claude Code, use `CLAUDE.md`. When the other host already has instructions, reuse them and preserve local guidance.

## Project instructions template

Use this when creating the host’s project instructions.

```md
# [Fill in]

[Project summary, ask if there isn't one]

## Rules

- DO NOT REPORT SOMETHING IS FIXED IF YOU HAVEN'T COMPILED THE APP
- DO NOT SEARCH node_modules for answers. GO ONLINE.
- Use emoji for markdown documents for readability.
- Get to the point, be terse, do not over explain. Tokens are water, we're in the desert. Use emoji instead of prose if you can.
- Never install a package by editing the manifest, always use a package install tool, such as `dotnet add package`.

```

## Scope

- IN: create project instructions, the private catalog skeleton, a README stub, `.gitignore`.
- OUT: deciding what the project *is* (that is `/explore`), architecture
  (`/design`), tasks (`/planout`). This command does not interview the problem.

## Preflight

From the consuming project root, resolve its private catalog:

```sh
python3 "<this skill directory>/scripts/catalog.py"
```

Use the printed directory for the planning files below. An existing project
`docs/` file can seed a missing private copy. Preserve the original and any
existing private edits.

1. Re-entrant: if a file already exists, **leave it alone**. Report what was
   already there vs. what you created. Never clobber.
2. Detect the ground:
   - Code already present → seed the instructions from what's actually there
     (language, test command, run command, layout). Be factual, no guessing.
   - Empty dir → create a stub with those headings and `TODO`.

## Produce

- **Project instructions** (root, owned here) — the **how**: stack, conventions, test &
  run commands, the phase commands available (`/explore`, `/design`, `/planout`,
  `/document`), and applicable project conventions. Keep private catalog paths and notes out of shared instructions.
- **PROJECT.md** — stub, owned by `/explore`. Headings: Problem, Who it's
  for, Goals, Scope (in/out), Open questions.
- **ARCHITECTURE.md** — stub, owned by `/design`.
- **SPEC.md** — stub, owned by `/design`.
- **STORIES.md** — stub, owned by `/planout`.
- **PLAN.md** — stub, owned by `/planout`. Empty checklist.
- **MEMORY.md** — the project decision log: decisions made with AI,
  shared between hosts. Header + an empty dated-entry list. Curated by
  `/document`; appended to by every phase command. Distinct from the
  `~/.claude` memory system.
- **README.md** — one-line stub, owned by `/document`.

Each stub names its owner command at the top so nobody writes the wrong file.

## Interview

Almost none. Ask at most: project name (if not in the invocation), and — only if
code exists and it's ambiguous — the test and run commands. Otherwise stay
silent and scaffold.

## Hand off

End with the file list (created vs. skipped) and:
`Suggested next: /explore — to define what this project is and why.`
