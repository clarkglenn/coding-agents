# Page templates

Copy, fill in, delete rows that do not apply. `<slug>` is the system slug. Keep the headings; the knowledge base's agents look for them.

## docs/README.md

```markdown
---
system: <slug>
description: <what the system is and does, max 160 chars, no colon-space>
owner: <team>
status: active
repos:                       # optional: companion repos of this system without their own docs/
  - name: <RepoName>
    role: <one line, e.g. SQL Server database - tables, stored procedures>
systems: [<slug>]
tags: [overview, <topic>]
---

# <System name>

<Two or three sentences: what it does and for whom.>

## Role

| | |
|---|---|
| Inputs | <what comes in, from which system (`slug`)> |
| Outputs | <what goes out, to which system (`slug`)> |
| Users | <users, support, other systems> |
| Runs as | <web app, API, scheduled job, ...> |
| Status | <active / decommissioning: replaced by `slug`> |

## Pages

- [functions](functions.md) - what it does for the business
- [integrations](integrations.md) - counterpart systems
- [jobs](jobs.md) - schedules and re-runs
- [operations](operations.md) - environments, pipelines, logs, monitoring
- [troubleshooting](troubleshooting/README.md) - symptoms and fixes

## Developer docs

Only if `docs/dev/` exists: [design, architecture, implementation](dev/README.md)
```

## functions.md

```markdown
---
systems: [<slug>]
tags: [function, <topic>]
---

# Functions

## <Capability, e.g. "Register an order">

<What it does, business rules, who uses it. No class names.>

| Rule | Effect |
|---|---|
| <condition> | <what happens> |
```

## integrations.md

```markdown
---
systems: [<slug>, <other-slug>]
tags: [integration]
---

# Integrations

| System | Direction | What | How | When |
|---|---|---|---|---|
| `<other-slug>` | in / out | <data, e.g. orders, prices> | <REST, DB table, queue, file> | <on change, nightly 02:00, ...> |

## `<other-slug>`

<Only if the table is not enough: what the counterpart expects, what breaks when it is down, code pointer.>
```

## jobs.md

```markdown
---
systems: [<slug>]
tags: [job, schedule]
---

# Jobs

| Job | Schedule | Does | Re-run (who) | Logs |
|---|---|---|---|---|
| <name> | <cron / time, time zone> | <one line> | <how, dev/support> | <where> |
```

## navigation-map/

Only if the system has a UI. A screen inventory, navigation graph and user flows: `navigation-map/README.md` plus one file per screen (`order-details.md`). Its main job: from a report like "I entered my username and clicked Login, then ..." an agent finds the screen. So copy titles, labels, buttons and messages word for word from the UI (and say which UI language), and describe what the user sees, not the component names.

### navigation-map/README.md

````markdown
---
systems: [<slug>]
tags: [reference, ui, navigation]
---

# Navigation map

UI language: <English / Swedish / ...>. Start URL: <https://...> (per environment in [operations](../operations.md)).

## Graph

```mermaid
flowchart LR
  login[Login] --> home[Home]
  home -->|menu "Orders"| orders[Order list]
  orders -->|row click| order[Order details]
```

## Screens

| Screen | Route / URL | Recognise it by |
|---|---|---|
| [<Screen name>](<screen-name>.md) | `/<route>` | <title, unique fields or buttons> |

## User flows

Short: one line per step, the result names other systems affected.

### <Task, e.g. "Cancel an order">

1. <Order list>: click the order.
2. <Order details>: "<Cancel order>", confirm.
3. Result: <status shows "Cancelled"; event sent to `billing-sync`>.
````

### navigation-map/<screen>.md

````markdown
---
systems: [<slug>]
tags: [reference, ui, navigation]
---

# <Screen name, e.g. "Order details">

## Purpose

<What the user does here, one line.>

## Search terms

Words users and tickets use for this screen:

- Order details
- Order page
- Order screen
- Customer order
- Specific order

## How to get here

- Menu "<Orders>", then click a row in <Order list>
- Direct URL `/orders/{id}`

## On the screen

- Title "<Order 1234>"
- Fields "<Customer>", "<Status>"
- Tabs "<Lines>", "<History>"

## Common tasks

- <Change status>
- <Add a line>

## Available actions

- "<Save>": <what it does>
- "<Cancel order>": <what it does>; confirm dialog "<dialog text>"

## Messages

- "<exact error or info text>": <when it shows, cause, [troubleshooting page](../troubleshooting/<file>.md)>

## Side effects

- "<Cancel order>": <event or call to another system, e.g. sends a cancel event to `billing-sync`>

## Permissions

- Read: <Anyone>
- Edit: <OrderEditor>
- Cancel order: <OrderAdmin>

## Navigation hints

Users often arrive here from Order list; support tickets may call this "the order page".

## Related concepts

- <Order status> ([glossary](../glossary.md#order-status))

## Related pages

- [<Order list>](<order-list>.md)
- [functions](../functions.md#register-an-order)
````

## operations.md

```markdown
---
systems: [<slug>]
tags: [reference, monitoring]
---

# Operations

| | |
|---|---|
| Service Catalog | <system id, link> |
| Hosting | <where it runs: App Service, VM, AKS, on-prem; per environment> |
| Build / release | <pipeline links> |
| Logs | <log search or dashboard link, what to filter on> |
| Monitoring and alerts | <dashboards, alert names, who gets them> |
| Health check | <URL or query, what "healthy" looks like> |

## Environments

| Env | URL / host | Notes |
|---|---|---|
| test | <url> | <data source, refresh> |
| prod | <url> | <who may act here> |

## Restart and access

<How to restart or redeploy (who), roles or groups needed to read logs or act. Role names, never people.>
```

## mcp.md and mcp.jsonc

Only if the system exposes MCP servers. Do not list the tools; the server describes them.

```markdown
---
systems: [<slug>]
tags: [reference, tooling]
---

# MCP servers

Agents load these from [mcp.jsonc](mcp.jsonc).

| Server (`mcp.jsonc` name) | URL | Does | Changes data | Role needed |
|---|---|---|---|---|
| `<prefix>-<name>` | <https://.../mcp> | <one line, which environment> | <no / yes, test / yes, prod: idempotent or non-destructive, part of <normal flow> (user confirmed)> | <app role names> |
| <destructive prod server, if any> | <url> | <one line> | yes, prod | Not in `mcp.jsonc`: <how prod changes are made instead> |

- Developers: `.mcp.json` in the repo registers the same servers for coding agents.
```

```jsonc
// mcp.jsonc: test, read-only, or prod servers the user confirmed are non-destructive or idempotent
{
  "<prefix>-<name>": {
    "url": "https://<host>/mcp",
    "description": "<what it does, which environment>",
    "auth": { "type": "entra-obo", "scope": "api://<server app client id>/.default" }, // leave out for no auth
  },
}
```

## troubleshooting/README.md

```markdown
---
systems: [<slug>]
tags: [index]
---

# Troubleshooting

| Symptom | Page |
|---|---|
| <what someone notices> | [<file>](<file>.md) |
```

## troubleshooting/<symptom>.md

```markdown
---
systems: [<slug>]
tags: [symptom, <topic>]
description: <symptom in the user's words - likely causes, one line, max 160 chars>
---

# <Symptom as a user would say it, e.g. "Order missing in the report">

**Seen by:** <user, support, customer, monitoring alert>
**Affects:** <what, how widely>

## Check

| Step | Who | How | If yes |
|---|---|---|---|
| 1 | support | <read-only check: SQL, job status, log search> | <cause A> |
| 2 | user | <UI or admin page check> | <cause B> |

## Causes and fixes

| Cause | Fix | Who |
|---|---|---|
| <cause A> | <steps> | dev |

## Escalate

<Team or role, and what to include: ids, time, environment.>
```

## glossary.md / open-questions.md

```markdown
---
systems: [<slug>]
tags: [reference]
---

# Glossary

| Term | Meaning |
|---|---|
| <term> | <one line> |
```

Open questions: same frontmatter, then one line per question: what is unclear, where you looked, who might know (role).

## AGENTS.md section

Add to the repo's `AGENTS.md` (create the file if missing). Keeps coding agents updating `docs/` with every change.

```markdown
## Docs

`docs/` is imported into knowledge bases. When a change alters behaviour, integrations, jobs/schedules, error handling, data people query or fix, or operations, update the affected `docs/` pages in the same PR (use the `system-docs` skill). Refactors, tests and formatting need no docs change.
```
