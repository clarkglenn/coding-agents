---
name: system-docs
description: Creates and updates a repo's docs/ folder - functional, agent-readable knowledge about the system (what it does, integrations, jobs, troubleshooting) that the shared knowledge base imports. Use when asked to document a system for the knowledge base, create or bootstrap docs/, or update docs/ after a code change, a PR or a resolved ticket. Also use before finishing a PR that changes behaviour, integrations, schedules or error handling.
---

# System docs

Every system repo keeps a `docs/` folder. The knowledge base (`knowledge` repo) copies it into `systems/<system>/` and links it with the other systems. So `docs/` must follow the knowledge base's rules, summarised here. Readers are LLM agents helping users, support/ops and developers. Secondary readers: developers and coding agents working in this repo. Write for the primary readers anyway; design, architecture and implementation detail stays out of these pages (see [Developer docs](#developer-docs-optional)).

Two modes:
- **Create:** no `docs/` yet. Read the code, write the pages.
- **Update:** `docs/` exists and something changed (a diff, a PR, a ticket). Change only the affected pages. This is the mode that matters most: stale docs get imported as stale knowledge.

## Layout

```
docs/
  README.md              start page (required): frontmatter, what the system does, role, owner, status, list of files
  functions.md           what it does for the business, no implementation (recommended)
  navigation-map/        if it has a UI
    README.md            graph, screen list, user flows
    <screen>.md          one screen each: search terms, how to reach it, what is on it, actions, side effects, permissions
  integrations.md        every counterpart system: direction, what flows, how (recommended)
  jobs.md                batch jobs, schedules, re-runs, logs (if it has any)
  data.md                key tables/entities, read-only lookup queries, data-fix recipes (if useful)
  operations.md          environments, hosting, Service Catalog id, pipelines, logs, monitoring, alerts, restart, access (optional)
  mcp.md                 the system's MCP servers: what each does, environment, changes data or not, roles (if it has any)
  mcp.jsonc              those servers for agents (with mcp.md; a prod server that changes data only after the user confirms it is non-destructive or idempotent; format in the knowledge base's CONVENTIONS.md, "MCP servers")
  glossary.md            terms specific to this system (optional)
  open-questions.md      what you could not verify (optional)
  troubleshooting/
    README.md            one row per symptom page (recommended)
    <symptom>.md         one problem each, stand-alone
  dev/                   design, architecture, implementation (optional, NOT imported, see below)
    README.md
```

- When a single file grows past ~150 lines or ~3 topics, turn it into a folder: `functions.md` becomes `functions/README.md` (a list) plus one file per function. Same for `integrations`, `jobs`, `data`.
- Every folder has a `README.md` that links every file and subfolder in it, one line each.
- File names: lowercase kebab-case (`order-not-synced.md`).
- Another start file than `docs/README.md`? The knowledge base's `repos.json` has a `docsEntry` for that. Prefer the default.

Templates for each page: [templates.md](templates.md).

## Developer docs (optional)

Design, architecture, implementation notes, ADRs and code walkthroughs are never required, and you never write them unprompted. They go in `docs/dev/` only when:
- they already exist in the repo (under `docs/` or elsewhere), or
- the user asks for them, now or later.

Keep them separate, so the import and agents can skip them without reading:
- All of it lives under `docs/dev/`, with its own `README.md` listing the files. Existing design docs elsewhere in `docs/`: suggest moving them there; do not move them without the user's OK.
- The rest of `docs/` links to it **once**, from a last section in `docs/README.md` titled `## Developer docs`. No other page links into `docs/dev/`.
- `docs/dev/` pages may link to the other pages; the other pages never depend on `docs/dev/` to make sense.
- The rules above (frontmatter, tags, 150 lines, who-can-do) do not apply there. Grounding and no-secrets rules still do.

## Rules

**Frontmatter.** Every page starts with YAML frontmatter with `systems` and `tags`. `docs/README.md` also has:

| Field | Value |
|---|---|
| `system` | The system's slug: its folder name under `systems/` in the knowledge base. See "System slugs and tags" below |
| `description` | One line, max 160 chars, no `: ` inside. What the system is and does |
| `owner` | Owning team, by its team name. Never a person |
| `status` | `active`, `decommissioning` or `replaced` |
| `repos` | Optional. Other repos of this same system that have no `docs/` of their own (database, ETL packages, ...), each with `name` and a one-line `role`. These docs cover them. Other systems go in `integrations.md`, not here |

**Systems and tags.** Lowercase. `systems:` lists the system slug first, then the slug of each other system the page is about. `tags:` has exactly one **kind** tag (`index`, `overview`, `playbook`, `symptom`, `function`, `integration`, `job`, `data-flow`, `data-fix`, `reference`) plus topic tags, never a system slug. A topic may share a name with a system (`geography` the subject vs. the `geography` system); the field says which is meant, so never rename a topic to avoid a clash. Reuse existing values (see "System slugs and tags" below); a new tag only when none fits.

**Writing.**
- Functional first. Say what the system does and what goes wrong, not how the code is built. Implementation detail only where a developer needs it to fix data or find the cause.
- English. Short sentences. Tables and lists over prose. Top-down: the start page is short and links to the detail.
- Every check or fix says who can do it: **user** (the system's UI or admin pages), **support** (read-only SQL, job status, monitoring), **dev** (code, data fixes, re-triggers).
- Keep every page under 150 lines.

**Links.**
- Inside `docs/`: relative links only (`[jobs](jobs.md)`).
- External tools (pipelines, log searches, dashboards, Service Catalog): full `https://` URLs. Never a URL that carries a token, key or password.
- Code: repo-relative path in backticks, e.g. `` `src/Sync/OrderJob.cs` ``, database objects by name, e.g. `` `dbo.Order_Load` ``. The import turns these into `<RepoName>: <path>` pointers. Code in a repo listed under `repos`: write the full form yourself, e.g. `` `Orders_Database: dbo.Order_Load` ``. Do not link outside `docs/` with relative links: they break once copied.
- Other systems: name them by slug in backticks, e.g. `` `order-api` ``. The import links them.
- **Direct counterparts only.** `integrations.md` covers what this system itself sends, receives, calls or is called by. Not what a counterpart does next (where `doc-api` sends the data on, where `content-data` gets its own data): the knowledge base joins the systems. Do not research or ask about such transitive flows. If a symptom shows up further downstream, name the system where it is seen, nothing more.
- **System or infrastructure?** A system has its own business purpose and data, and this system exchanges data with it: it gets a slug and a row in `integrations.md`. Shared platform services are infrastructure: identity (Entra ID), logging (Elasticsearch, App Insights), API gateways (APIM), hosting, key vaults, queues as transport. They go in `operations.md`, never in `integrations.md`, and get no slug. A system reached through infrastructure: the row names the system and puts the infrastructure in the How column (`` `doc-api` `` | out | ... | REST via APIM, Entra token).

**Grounding.**
- Every claim comes from code, config, a documented query or an owner statement. If you cannot verify it, write *unverified* next to it and add it to `open-questions.md`. Never guess.
- Never write secrets, connection strings, hostnames with credentials, production data extracts or personal data (names, e-mail addresses). Refer to people by role or team.
- Production queries are run by a human: give read-only SQL.

## Create

1. Find the system slug and owner. The repo's root `catalog-info.yaml` (if any) gives `metadata.name` and `spec.owner`. Ask the user if the repo does not make them clear.
2. Read the code top-down: entry points, config, scheduled jobs, outbound calls, inbound endpoints, database objects, error handling. Note sources (file paths) as you go.
3. Write `README.md`, then `functions.md` and `integrations.md`. Add `jobs.md`, `data.md` if the system has jobs or data people fix, and `navigation-map/` if it has a UI (sources: routes, menus, views/components, auth guards or role checks, UI text and resource files).
4. Troubleshooting: one page per symptom a user or support would notice ("order missing in the report"), not per exception. Sources: error handling and logging in the code, monitoring, known tickets the user gives you. Start with the few likely ones; the list grows with tickets.
5. Add the Docs section to the repo's `AGENTS.md` ([template](templates.md#agentsmd-section)), creating the file if missing.
6. No `catalog-info.yaml` at the repo root: create the Backstage descriptor with the [backstage-catalog-info](https://github.com/bwoty-se/docs/tree/main/skills/backstage-catalog-info) skill (load it if installed, else read it there). Its `metadata.name` must equal the `system` slug in `docs/README.md`; its `owner` and lifecycle must match too.
7. Run the checklist below. Show the user the file list and any *unverified* items.

## Update

1. Get the change: `git diff <base>...HEAD` for a branch or PR, or what the user describes (ticket, owner answer). The change can come from a repo listed under `repos`: then the docs to update are in this (main) repo; ask the user for its local clone if you are working in the other one.
2. Ignore changes that do not change behaviour: formatting, refactors, tests, build files.
3. For each remaining change, find the affected pages (grep `docs/` for the changed file paths, objects and terms). Typical triggers:

   | Change | Update |
   |---|---|
   | New or changed feature, rule or validation | `functions` |
   | New, moved or removed screen, route, menu item, field, button, label, message or role check in the UI | `navigation-map` |
   | New or changed call, endpoint, queue, file or table shared with another system | `integrations` |
   | Schedule, job, retry or re-run behaviour | `jobs` |
   | New error, log message or failure mode | `troubleshooting` page for the symptom it causes |
   | Table or column people query or fix | `data` |
   | Hosting, pipeline, environment, alert, log location, identity or gateway (infrastructure) | `operations` |
   | System replaced or switched off | `status` in `README.md` |

4. Correct pages in place. Do not add a contradicting page next to the old one. Remove what is no longer true.
5. A resolved ticket teaches something: add or extend a troubleshooting page.
6. The repo's `AGENTS.md` lacks the Docs section ([template](templates.md#agentsmd-section)): add it. No `catalog-info.yaml` at the repo root: add it with the [backstage-catalog-info](https://github.com/bwoty-se/docs/tree/main/skills/backstage-catalog-info) skill. Slug, owner or status changed: update it too, keeping `metadata.name` equal to the `system` slug.
7. Run the checklist. Tell the user which pages changed and why. Do not commit unless the user asks; when they do, commit `docs/` with the code change or right after it.

## Checklist

- [ ] `docs/README.md` has `system`, `description` (≤160 chars, no `: `), `owner`, `status`, `systems`, `tags`, and `repos` if the system has companion repos.
- [ ] Every page has `systems` starting with the system slug, and `tags` with exactly one kind tag and no system slugs.
- [ ] Every folder's `README.md` links every file and subfolder in it.
- [ ] All relative links resolve, and none leave `docs/`.
- [ ] `docs/dev/` (if any) is linked only from the `## Developer docs` section of `docs/README.md`.
- [ ] Every page under 150 lines.
- [ ] `navigation-map` (if the system has a UI) covers every screen, and its titles, labels, buttons and messages are copied word for word from the UI, so a user's report can be matched to a screen.
- [ ] Every check and fix names who can do it.
- [ ] Every troubleshooting page stands alone: symptom, checks, causes, fix, escalation. Its frontmatter has a one-line `description` (≤160 chars).
- [ ] Unverified claims are marked and listed in `open-questions.md`.
- [ ] No secrets, credentials, production data or personal names.
- [ ] The repo's `AGENTS.md` has the Docs section.
- [ ] The repo root has a `catalog-info.yaml` whose `metadata.name` equals the `system` slug, and whose owner and lifecycle match `docs/README.md`.

## System slugs and tags

The knowledge base holds the lists: system slugs are the folder names under `systems/`; systems and tags in use are the `systems:` and `tags:` sections of `tags.yaml`. If you have a local clone of it (https://github.com/bwoty-se/knowledge), read them there. Another source for other systems' names is NLTG's Backstage catalog, https://devdocs.nltg.com/catalog-info.yaml (`metadata.name` per `Component`), which must equal the system slug. If they differ, the knowledge base wins: tell the user about the mismatch. Still unsure: ask the user for the slug of this system and of each counterpart. A new system gets a new slug: kebab-case, agreed with the user.

**Kind tags are fixed** (the import rejects others). Pick the one that fits the page's job: `overview` start page · `function` what the system does · `integration` counterpart systems · `job` schedules and batch work · `symptom` one troubleshooting problem · `playbook` step-by-step procedure (a how-to for users, or a check sequence across several symptoms) · `data-fix` a recipe that changes data · `data-flow` a flow across systems · `reference` lookups (glossary, ids, tooling) · `index` a folder README that only lists pages.

**Systems are fixed**: the slug of each system the page is about, in `systems:` (the import rejects unknown slugs).

**Topic tags are open**: reuse an existing one; add a new one when none fits. Singular, lowercase, kebab-case, no synonyms of existing tags.

Examples (not fixed lists):

| | Examples |
|---|---|
| System slugs | `order-api`, `customer-portal`, `billing-sync`, `product-catalog` |
| Topic tags | `order`, `customer`, `price`, `sync`, `schedule`, `api`, `monitoring`, `re-trigger`, `data-quality` |

Typical frontmatter:

| Page | `systems` | `tags` |
|---|---|---|
| `docs/README.md` | `[order-api]` | `[overview, order]` |
| `functions.md` | `[order-api]` | `[function, order, price]` |
| `integrations.md` | `[order-api, billing-sync, customer-portal]` | `[integration]` |
| `jobs.md` | `[order-api]` | `[job, schedule, sync]` |
| `navigation-map/order-details.md` | `[order-api]` | `[reference, ui, navigation]` |
| `troubleshooting/order-not-synced.md` | `[order-api, billing-sync]` | `[symptom, order, sync]` |
