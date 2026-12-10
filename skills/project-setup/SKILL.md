---
name: project-setup
description: How we set up and document our projects - the files every repo starts with (.gitignore, frontend/ and backend/, AGENTS.md, docs/, ROADMAP.md, .node-version). Use whenever the user starts, creates, scaffolds, bootstraps or initializes a new project, repo, app or system, asks what a project should contain, or wants to add a roadmap, modify project structure, document it, even if they don't say "project setup".
metadata:
  tags: team-specific
---

Set up the parts below that the project is missing; leave what's already there alone unless the user asks. Each part is small on purpose: add only what the project needs today.


## .gitignore

Every project gets one. Create it with the `gitignore` skill (if it isn't available, see its `SKILL.md` in the same package). Run it after the parts below, so it sees the project's technologies.

## Frontend and backend

A system with both a frontend and a backend splits them into two folders in the repo root:

- `frontend/`: a [Vite](https://vite.dev) app.
- `backend/`: Node or C#. For a C# backend, use the `dotnet-api` skill (if it isn't available, see its `SKILL.md` in the same package).

## AGENTS.md

Commands, folder structure, architecture and conventions for agents, in the root. No `CLAUDE.md` as Claude will automatically pick up `AGENTS.md`.
If the agent has /init skill/command or something like it, use it, but put the result in `AGENTS.md` and don't leave a `CLAUDE.md` behind.

`AGENTS.md` always has these lines; add them when they're missing, also to an `AGENTS.md` that already exists. The first tells teammates without the skills where to get them, the second keeps `docs/` current:

```markdown
If the `project-setup` skill is missing, install Team Content's skills: see https://github.com/bwoty-se/content-skills#install

Keep `docs/` in sync with the code: a change to behaviour, integrations, schedules or error handling updates `docs/` in the same change.
```

Claude Code only falls back to `AGENTS.md` when there's no `CLAUDE.md` or `CLAUDE.local.md` in the working directory or above it, so a personal `CLAUDE.local.md` (or a `CLAUDE.md` in a parent folder) silently hides it. Suggest the user add this to `~/.claude/settings.json` so Claude Code reads both:

```json
{
  "pluginConfigs": {
    "agents-md@builtin": {
      "options": { "instructionFiles": "claude-md-and-agents-md" }
    }
  }
}
```

## How we did it before

Copy from these instead of inventing; content-management is the newest, so it wins when they differ.

- Repo layout, commands, `AGENTS.md`: [content-contentmanagement](https://github.com/bwoty-se/content-contentmanagement) `AGENTS.md`
- .NET SDK pin (`global.json`), kept in step with the Dockerfile image tags: content-contentmanagement
- Local dev, frontend proxying `/api` to the backend with a self-signed dev token (`tools/createjwt.sh` → `TOKEN` in `frontend/.env`): content-contentmanagement `frontend/vite.config.ts`
- Local secrets from Key Vault into user secrets (`tools/configure.sh`): Azure DevOps repo Content_ContentData, `src/StarterApp/backend/src/StarterApp/tools/`
- Frontend libraries (base-ui, Sonner, next-themes, Tailwind): content-contentmanagement `AGENTS.md`, "Frontend libraries"
- Container image with API and SPA in one: content-contentmanagement `Dockerfile`
- Auth (Easy Auth deployed, dev JWT locally, app roles): content-contentmanagement `AGENTS.md`, "Auth"
- Azure deploy (Container Apps, ACR, Bicep, pipeline): content-contentmanagement `.azure-pipelines/` and `AGENTS.md`, "Deploy"
- App registrations: content-contentmanagement `.azure-pipelines/app-registrations/`
- Shared Container Apps environment: Azure DevOps repo Content_Azure_Infrastructure, `docs/container-apps-environment.md`
- On-prem IIS deploy: Azure DevOps repo Content_ContentData, `azure-pipelines-viewer-onprem.yml`

## docs/

Document what the system does in `docs/` with the `system-docs` reference below. For diagrams that need an image file or that people will keep editing, use the `excalidraw` skill (if it isn't available, see its `SKILL.md` in the same package).

## Writing docs

Write and review the prose this skill creates (`docs/`, `AGENTS.md`, `README.md`, `ROADMAP.md`) with the `technical-writing` skill ([../load/references/pstack/technical-writing/REFERENCE.md](../load/references/pstack/technical-writing/REFERENCE.md)), which applies the `unslop` skill ([../load/references/pstack/unslop/REFERENCE.md](../load/references/pstack/unslop/REFERENCE.md)) to cut AI tells. Read both before writing. They come with the `load` skill from [pstack](https://github.com/backnotprop/pstack).

## Node

Pin the Node version with [nodenv](https://github.com/nodenv/nodenv), so everyone and every tool use the same one. In the repo root:

`nodenv local` writes `.node-version` to the root. Commit it. Other version managers (fnm, nvm with a fallback, asdf, GitHub Actions' `setup-node` with `node-version-file`) read the same file. If nodenv isn't installed, tell the user (`brew install nodenv` on macOS) instead of writing the file by hand.

## ROADMAP.md

The project's to-do list, in the root. Use this template, then one bullet per item:

```markdown
# Roadmap

What is still to do. Add anything discovered along the way; remove an item in the branch
that implements it.

The order is not a hard rule. Numbers are identifiers to refer to an item, as in
"implement roadmap R5". They never change and are never reused: a new item takes the
next unused number, and a removed item's number stays gone.

- R1: <short description>
- R2: <short description>
```

Start simple: plain unordered list, no sections, statuses, owners or dates.

- **Adding**: take the next unused number. Removed numbers are gone, so it's one higher than the highest ever used, not the highest in the list. Check git history if unsure: `git log -p -- ROADMAP.md | grep -oE '^[-+]- R[0-9]+' | grep -oE '[0-9]+' | sort -n | tail -1`.
- **Implementing** ("implement roadmap R5"): remove the item in the same branch as the change, so it disappears when the work is merged.
- **Never renumber**: people refer to items by number in branches, commits and conversations.

When the project is new, ask the user what's planned and turn it into the first items; an empty list is fine too.

<references>
Read the matching reference when the task fits its description (Note: references/SKILL.md has been renamed to references/REFERENCE.md):
- [system-docs](references/bwoty-se-knowledge/system-docs/REFERENCE.md) (https://github.com/bwoty-se/knowledge): Creates and updates a repo's docs/ folder - functional, agent-readable knowledge about the system (what it does, integrations, jobs, troubleshooting) that the shared knowledge base imports. Use when asked to document a system for the knowledge base, create or bootstrap docs/, or update docs/ after a code change, a PR or a resolved ticket. Also use before finishing a PR that changes behaviour, integrations, schedules or error handling.
</references>
