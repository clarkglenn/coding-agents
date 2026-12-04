---
name: sqlserver-dba
description: >-
  Opinionated SQL Server (T-SQL) schema and database design conventions:
  PascalCase naming (EF Core's zero-config default), `Id int identity(1,1)
  primary key` surrogate keys,
  compound primary keys for many-to-many junctions, NOT NULL foreign keys by
  default (nullable only with an explicit override), CHECK-constrained value
  sets instead of an enum type (T-SQL has none) or excessive lookup tables,
  PERSISTED computed columns for derived/searchable data, business logic in
  T-SQL stored procedures and functions instead of application code, and JSON
  (NVARCHAR(MAX) + JSON_VALUE/OPENJSON, or the native `json` type on
  SQL Server 2025 / Azure SQL) used as a document store alongside a
  relational spine. Use when designing or reviewing a SQL Server schema,
  writing DDL/migrations, naming tables/columns/constraints, deciding
  CHECK-constraint vs lookup table, modeling many-to-many, choosing JSON vs
  columns, or answering "what is the right SQL Server way to do this"
  questions. Ships copy-ready DDL, procedure, and JSON-document templates.
---

# SQL Server DBA — Opinionated Schema Design

The database is the system of record, not a dumb bucket behind an ORM.
Model integrity in the schema, push set-based logic into stored procedures
and functions, and let the application consume a clean, self-defending API.
These conventions are defaults with teeth: deviating is allowed, but only
deliberately and with a comment saying why.

## 🎯 Why: Design for Change

The goal of writing software is to be able to **change it safely** — and a
schema is the hardest thing in any system to change. Consistent naming,
surrogate keys, NOT NULL FKs, CHECK-constrained value sets, and logic in
procedures exist so migrations stay mechanical: you add a column, you don't
reshape the world. JSON next to a relational spine lets the document side
evolve without a migration. Every rule here optimizes for the *next*
migration being boring.

This skill is about *database design and T-SQL*. For C#/app-layer concerns
use the `csharp-best-practices` and `sqlite-dev` skills; this skill never
defers integrity to the application.

## How to use this skill

1. Match the task to a rule below or in the decision guide.
2. Open the matching `references/*.md` for the full rationale, the wrong
   way, the right way, and the explicit-override escape hatch.
3. Copy the closest file from `templates/` and adapt it — the templates
   already encode every convention here, so you start compliant.
4. Apply the rule unless you can state, in a comment in the DDL, the
   specific reason it does not apply here. "It was easier" is not a reason.

## The hard rules (non-negotiable defaults)

1. **Naming is `PascalCase`, matching C# verbatim, forever.** Tables plural
   (`Orders`), columns singular (`ShippedAt`), no reserved words, no
   `snake_case`, no naming-convention translation layer. This is EF Core's
   zero-config default, so raw DDL is identical to what `sqlite-dev`'s
   `DbSet<T>`/entity model produces with no naming-convention package
   installed — the same database, reached two ways, looks like one schema.
   See `references/naming.md`.

2. **Every base table has `Id int identity(1,1) primary key`.** A synthetic
   key, always named `Id`, is the row's identity. Natural keys get a
   `UNIQUE` constraint, never the primary key. Use `bigint identity` only
   when you have a concrete reason to expect >2.1B rows, and `uniqueidentifier
   default newsequentialid()` only when IDs must be generated outside the
   database — write the reason in a comment. See `references/keys.md`.

3. **A pure many-to-many is EF Core's implicit join table, untouched.**
   Model it as two `List<T>` skip navigations and nothing else — no join
   entity class, no `DbSet`, no `UsingEntity`/`ToTable`/`HasColumnName`. EF
   Core's convention then owns the join table end to end: it's named
   `<EntityA><EntityB>` (e.g. `CustomerGroup`), with a composite primary key
   of two `NOT NULL`, `ON DELETE CASCADE` FK columns named
   `<CollectionNavigationName>Id` (e.g. `CustomersId`, `GroupsId`) — used
   verbatim by Rule 1, no case translation. Whatever that convention emits
   *is* the schema; don't rename it. See `references/keys.md` and
   `references/naming.md`.

4. **Foreign keys are `NOT NULL` by default.** A nullable FK is a modeling
   claim ("this relationship is genuinely optional") and must carry an
   explicit `-- nullable-fk: <reason>` comment on the column. No comment,
   no nullable FK. Every FK declares `ON DELETE` behavior explicitly —
   T-SQL has no `RESTRICT`; `NO ACTION` is the default and the
   RESTRICT-equivalent. See `references/keys.md`.

5. **Prefer a `CHECK`-constrained value column over a lookup table** for
   small, stable, code-driven value sets (status, role, kind). T-SQL has no
   enum type, so a `CHECK (col IN (...))` on a `varchar` plays the role
   Postgres's native enum plays — integrity without a join, at the cost of
   ordering and type reuse. Reach for a lookup table only when the set
   carries extra columns, is user-editable, or churns often — the decision
   guide in `references/enums.md` says which.

6. **Derived data that you filter, sort, or search on is a computed column
   marked `PERSISTED`,** not an application concern and not a trigger.
   SQL Server computed columns are virtual by default — `PERSISTED`
   materializes them so they index and read for free. Don't store what you
   can compute for free; do store what you index. See
   `references/generated-columns.md`.

7. **Set-based and integrity logic lives in T-SQL stored procedures and
   functions,** invoked by the app, not reimplemented in every caller.
   Writes are always a `PROCEDURE` (T-SQL functions cannot have side
   effects); pure derivations reused across queries are `FUNCTION`s.
   Versioned via `CREATE OR ALTER` in migrations. See
   `references/functions.md`.

8. **JSON is a first-class document store, used on purpose.** A relational
   spine (keys, FKs, hot fields as `PERSISTED` computed columns) carries an
   `nvarchar(max)` body validated with `ISJSON`, for open-ended or
   document-shaped data. On SQL Server 2025 / Azure SQL the native `json`
   type replaces `nvarchar(max)` + `ISJSON`. See `references/json.md`.

## Decision guide

| Situation | Rule | Reference |
|---|---|---|
| Naming a table, column, index, constraint, FK | Rule 1 | `references/naming.md` |
| Choosing a primary key | Rule 2 | `references/keys.md` |
| Modeling many-to-many | Rule 3 | `references/keys.md` |
| FK column — should it allow NULL? | Rule 4 (default no) | `references/keys.md` |
| `ON DELETE` behavior for an FK | Rule 4 (always explicit) | `references/keys.md` |
| Status / role / kind / type column | Rule 5 (CHECK first) | `references/enums.md` |
| Need to add/remove an allowed value safely | — | `references/enums.md` |
| A column whose value is derived from others | Rule 6 | `references/generated-columns.md` |
| Full-text search | Rule 6 (separate `FULLTEXT INDEX`, not a computed column) | `references/generated-columns.md` |
| Business rule touching multiple rows/tables | Rule 7 | `references/functions.md` |
| Validation that must hold regardless of caller | Rule 7 + `CHECK` | `references/functions.md` |
| Open-ended attributes / document-shaped data | Rule 8 | `references/json.md` |
| Querying or indexing inside a JSON document | Rule 8 | `references/json.md` |
| EAV / "custom fields" temptation | Rule 8 (use JSON, not EAV) | `references/json.md` |

## Templates

- `templates/schema.sql` — a reference schema demonstrating every rule:
  naming, `Id int identity(1,1) primary key`, a compound-key junction, NOT
  NULL FKs with explicit `ON DELETE` and one annotated nullable-FK override,
  a `CHECK`-constrained status column, a `PERSISTED` computed column, and
  standard `CreatedAt`/`UpdatedAt`.
- `templates/procedure.sql` — the house style for a T-SQL stored procedure:
  `CREATE OR ALTER`, `SET NOCOUNT ON` / `SET XACT_ABORT ON`, argument
  validation with `THROW`, a `TRY/CATCH` transaction, and a set-based body.
- `templates/json-document.sql` — the hybrid pattern: relational spine +
  `nvarchar(max)` JSON body with an `ISJSON` check, `PERSISTED` computed
  columns extracting hot fields via `JSON_VALUE`, supporting indexes, and the
  canonical `JSON_MODIFY` update idioms.
- `templates/migration.sql` — a `TRY/CATCH` transactional migration skeleton
  consistent with the procedure-versioning rule.

## What this skill will not do

- Bless `nvarchar(max)` for ordinary bounded strings (`Email`, `Name`,
  `Sku`, codes) — give them `nvarchar(n)` with a real, documented length.
  Unlike Postgres `text`/`varchar(n)`, `nvarchar(max)` is a LOB type that
  **cannot be a key column in an index** — a `UNIQUE`/PK/indexed column can
  never be `nvarchar(max)`. Reserve `nvarchar(max)` for genuinely unbounded
  text (descriptions, free-form notes, JSON bodies).
- Bless `varchar(n)` for anything that might one day hold non-ASCII text —
  that's what `nvarchar` is for. `varchar(n)` is acceptable only for
  data that is contractually ASCII (e.g. codes/IDs from an external
  system) — say so in a comment.
- Bless `datetime`/`smalldatetime` — use `datetime2`, always, storing UTC.
- Bless `money`/`float` for currency — integer minor units (`AmountCents`)
  or `decimal`, never `money` (its rounding behavior is a known footgun) or
  `float`.
- Bless application-side cascade deletes, soft-FK "by convention", or
  ORM-managed referential integrity. The database enforces integrity.
- Bless triggers where a `PERSISTED` computed column or `CHECK` does the job.
- Bless EAV tables. Open-ended data is JSON (Rule 8).
- Bless scalar UDFs that wrap a single `SELECT` and get invoked per row
  (RBAR — "Row By Agonizing Row"). These defeat the optimizer; prefer an
  inline table-valued function or a rewritten join.
- Bless `sp_`-prefixed procedure names — SQL Server checks `master` first
  for any `sp_*` call, which is both a perf hit and a collision risk.
