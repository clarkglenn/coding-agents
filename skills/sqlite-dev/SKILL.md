---
name: sqlite-dev
description: >-
  Opinionated SQLite conventions for local .NET development with EF Core,
  where SQL Server is the production target. Keeps the sqlserver-dba naming
  and key/FK rules (PascalCase — EF Core's zero-config default, needs no
  naming-convention package, `Id` surrogate keys, NOT NULL FKs with explicit
  OnDelete, compound junction keys, JSON document store) so the schema ports
  to SQL Server with a provider swap, not a rewrite. Covers the
  `Microsoft.EntityFrameworkCore.Sqlite` provider,
  DbContext lifetime/concurrency, the mandatory pragma interceptor (WAL,
  foreign_keys, busy_timeout), optional STRICT tables, the EF Core analogues
  of enums / booleans / timestamps / JSON / computed columns, `dotnet ef`
  migrations, and a full section on running SQLite *in production* (pragma
  tuning, Litestream backups, `VACUUM INTO`) plus the SQL Server cutover
  checklist, including Azure AD/Entra ID authentication for Azure SQL via a
  `DbConnectionInterceptor` that chooses `AzureCliCredential` (local dev) or
  `DefaultAzureCredential` (every other environment). Use when starting or
  reviewing an EF Core app on SQLite, writing entity configurations or
  migrations, choosing a property type, deciding whether SQLite can be the
  production database, porting a SQLite schema to SQL Server, or configuring
  Azure SQL authentication. Ships copy-ready `Entities.cs`, `AppDbContext.cs`,
  `SqlitePragmaInterceptor.cs`, `AzureSqlAuthenticationInterceptor.cs`, and
  `ServiceCollectionExtensions.cs`.
---

# SQLite for Local Dev — SQL-Server-Portable, EF Core

## 🎯 Why: Design for Change

The goal of writing software is to be able to **change it safely** —
including changing the database. Every rule here (PascalCase — EF Core's
zero-config default, `Id` surrogate keys, NOT NULL FKs, JSON document store)
exists so the schema ports to SQL Server with a provider swap, not a redesign.
Portability *is* change-safety: when SQLite stops fitting, you move with a
`UseSqlite()` -> `UseSqlServer()` edit and a data copy, not a month of
forensics.

SQLite here is the *development* database for a .NET/EF Core app whose
production system of record will almost certainly be SQL Server. That single
fact drives every rule: write the EF Core model so that switching providers
is a config change, not a remodel. Use the same names, the same modeling
discipline, and the same integrity rules as `sqlserver-dba` — SQLite is just
a smaller engine running them, with EF Core as the layer that hides which
engine it is.

This skill is about *the EF Core model, the SQLite provider, and operating
SQLite*. For schema-design philosophy (why NOT NULL FKs, why a surrogate key)
the authority is `sqlserver-dba`; this skill does not re-argue it, it ports
it. For C# idioms (strongly-typed ids, result types, value objects) use
`csharp-best-practices`.

## How to use this skill

1. Match the task to a rule below or in the decision guide.
2. Open the matching `references/*.md` for the rationale, the wrong way, the
   right way, and the explicit-override escape hatch.
3. Copy the closest file from `templates/` and adapt it — the templates
   already encode every convention, so you start compliant *and* portable.
4. Apply the rule unless you can state, in a code comment, the specific
   reason it does not apply. "SQLite let me" is not a reason — SQLite lets
   you do almost anything; SQL Server will not.

## The hard rules (non-negotiable defaults)

1. **Naming is identical to `sqlserver-dba` — PascalCase, EF Core's
   zero-config default, no naming-convention package.** Tables plural
   (`Orders`), columns singular (`ShippedAt`), primary key literally `Id`,
   FKs `<Table>Id`, booleans `Is_/Has_`, timestamps past-tense `At`. The C#
   property and class names **are** the database identifiers, on SQLite and
   SQL Server alike — nothing is translated, so don't install
   `EFCore.NamingConventions`. See `references/naming.md`.

2. **`Microsoft.EntityFrameworkCore.Sqlite`, scoped `DbContext` per
   request.** That is the dev provider. Every connection runs the pragma
   block (Rule 3) at open via an interceptor. A scoped `AppDbContext` — EF
   Core's default — is correct: WAL plus `busy_timeout` serialize writes at
   the file level regardless of how many connections exist. Do not invent a
   single shared `Database`/connection pattern; that is a Drizzle idiom that
   does not apply here. See `references/efcore.md`.

3. **Pragmas are mandatory and per-connection, via
   `SqlitePragmaInterceptor`.** Every connection sets, in order:
   `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`,
   `synchronous = NORMAL`. **`foreign_keys` is OFF by default in SQLite** —
   forgetting it silently disables every `.OnDelete(...)` you configured.
   This is the single most common SQLite data-integrity bug. See
   `references/efcore.md`.

4. **Types come from `references/types.md`'s vocabulary; `STRICT` tables
   are recommended hardening, not mandatory.** Use only the C#/EF Core
   mappings in `types.md` — each one chosen because it maps to one obvious
   SQL Server column. Declaring SQLite tables `STRICT` (≥ 3.37) adds
   defense-in-depth against anything that bypasses EF Core's typed model —
   worth doing, but EF Core's C# types already prevent most affinity bugs, so
   this is no longer the *only* guarantee the way it was without a typed ORM.
   See `references/efcore.md`.

5. **FKs are `NOT NULL` by default with explicit `OnDelete`.** Same rule as
   `sqlserver-dba` Rule 4. A nullable FK carries a `// nullable-fk: <reason>`
   comment or it is a defect. A pure many-to-many is **two `List<T>` skip
   navigations and nothing else** — no join entity class, no `DbSet`, no
   `UsingEntity`/`HasKey`/`ToTable`. EF Core's implicit join table (composite
   PK, both FKs `NOT NULL` + `Cascade`) *is* the schema, named by EF Core's
   own convention (Rule 1) — `CustomerGroup` with `CustomersId`/`GroupsId`,
   used verbatim. See `references/portability.md`.

6. **Enums are a C# `enum` via `.HasConversion<string>()` plus a `CHECK`
   constraint listing the exact same values.** SQLite has no enum type, and
   neither does SQL Server — so unlike the Postgres port, this shape carries
   over unchanged. Booleans are native `bool`/`bit` on both providers — no
   conversion or extra `CHECK` needed. See `references/portability.md` and
   `references/types.md`.

7. **Timestamps are UTC `DateTime`, app-set, never a SQL-level default.**
   EF Core's SQLite provider stores `DateTime` as ISO-8601 `TEXT` by
   default, which maps cleanly to SQL Server `datetime2` — no epoch
   conversion needed. Set with `DateTime.UtcNow`, never `DateTime.Now`, never
   `CURRENT_TIMESTAMP`/`GETUTCDATE()` as a column default. See
   `references/types.md`.

8. **JSON is an owned type mapped with `.ToJson()`, with a relational
   spine, mirroring `sqlserver-dba`'s JSON rule.** Keys/FKs/hot fields are
   real columns; open-ended data is a JSON column, hot fields lifted out via
   a `STORED` computed column and indexed, with `json_extract`/`JSON_VALUE`
   selected via `Database.IsSqlite()`/`IsSqlServer()`. This is `sqlserver-dba`
   Rule 8 — the same relational-spine-plus-document shape, with EF Core's
   owned-JSON mapping standing in for `nvarchar(max)` + `JSON_VALUE`. See
   `references/portability.md`.

9. **Set-based / multi-row business logic lives in one transaction-scoped
   service method — not a T-SQL stored procedure, by default.** This is the
   one place SQLite cannot match `sqlserver-dba` Rule 7 (T-SQL stored
   procedures/functions — SQLite can't host either) — and SQL
   Server's ability to host stored procedures/functions is not a reason to
   reach for one preemptively. Quarantine that logic, and mark genuine future
   candidates with `// sql-candidate: <reason>` so the SQL Server cutover has
   exactly one inventory to review. See `references/portability.md`.

## Decision guide

| Situation | Rule | Reference |
|---|---|---|
| Naming any table/column/index/constraint | Rule 1 | `references/naming.md` |
| C# property vs DB column name | Rule 1 | `references/naming.md` |
| Choosing/registering the EF Core provider | Rule 2 | `references/efcore.md` |
| `DbContext` lifetime / concurrency questions | Rule 2 | `references/efcore.md` |
| WAL / foreign_keys / busy_timeout setup | Rule 3 | `references/efcore.md` |
| Picking a property/column type | Rule 4 | `references/types.md` |
| `STRICT` table or not | Rule 4 | `references/efcore.md` |
| FK nullability and `OnDelete` | Rule 5 | `references/portability.md` |
| Many-to-many junction | Rule 5 | `references/portability.md` |
| Status / role / kind column | Rule 6 | `references/portability.md` |
| Boolean column | Rule 6 | `references/types.md` |
| Storing a timestamp / date / money | Rule 7 | `references/types.md` |
| Open-ended / document-shaped data | Rule 8 | `references/portability.md` |
| Indexing a value inside a JSON column | Rule 8 | `references/portability.md` |
| A column whose value is derived from others | — | `references/portability.md` |
| Multi-row business rule / invariant | Rule 9 | `references/portability.md` |
| Generating & applying migrations | — | `references/efcore.md` |
| "Can SQLite *be* production here?" | — | `references/production.md` |
| Backups / durability | — | `references/production.md` |
| Cutting over from SQLite to SQL Server | — | `references/portability.md` |
| Authenticating to Azure SQL (local dev vs CI/deployed) | — | `references/portability.md` |

## Templates

- `templates/Entities.cs` — entity classes + one `IEntityTypeConfiguration<T>`
  each, demonstrating every rule: `Id` surrogate keys, a `text`+`CHECK` enum
  (`Order`/`OrderStatus`), money as `long` minor units, NOT NULL FKs with
  explicit `OnDelete` and one annotated nullable-FK override, an implicit
  many-to-many junction (`Group.Customers`/`Customer.Groups` ->
  `CustomerGroup`), a `STORED` computed column (`OrderItem.LineCents`), and
  a JSON body with a lifted+indexed hot field (`CustomerProfile`).
- `templates/AppDbContext.cs` — the `DbContext`: `DbSet<T>` properties
  (drive table names directly — no naming convention) plus `OnModelCreating`,
  including the one provider-conditional computed column
  (`Database.IsSqlite()` vs `IsSqlServer()`).
- `templates/SqlitePragmaInterceptor.cs` — `DbConnectionInterceptor`
  implementing Rule 3's mandatory four pragmas, with an `extraPragmas`
  constructor parameter for the production tuning set.
- `templates/ServiceCollectionExtensions.cs` — `AddAppDatabase(...)`: the
  provider swap (SQLite dev vs SQL Server prod) behind one config value, and
  (on the SQL Server branch) the `Azure:Credential`-driven choice between
  `AzureCliCredential`/`DefaultAzureCredential`.
- `templates/AzureSqlAuthenticationInterceptor.cs` — `DbConnectionInterceptor`
  that sets `SqlConnection.AccessToken` from a `TokenCredential` on every
  open, for Azure AD auth against Azure SQL with no secret in the connection
  string. See `references/portability.md` "Azure AD authentication for the
  SQL Server connection".

## What this skill will not do

- Bless a SQLite-only construct that has no SQL Server equivalent in the
  model (e.g. relying on rowid aliasing, type-affinity coercion, or
  `WITHOUT ROWID` for a normal table). If SQL Server can't express it, it
  doesn't belong in a portable schema.
- Bless `foreign_keys` left at the SQLite default (`OFF`). A `DbContext`
  registered without `SqlitePragmaInterceptor` has no referential integrity —
  every `.OnDelete(...)` in `Entities.cs` becomes decorative.
- Bless `CURRENT_TIMESTAMP`/`GETUTCDATE()` as a column default for
  `CreatedAt`/`UpdatedAt` — set them in C#, in UTC, always (Rule 7).
- Bless a raw T-SQL stored procedure or function written today "because SQL
  Server can host it" — Rule 9's default is a C# service method;
  `// sql-candidate:` flags genuine future candidates for the cutover review.
- Bless SQLite in production *by default*. It can be production — under the
  explicit conditions in `references/production.md`, and only there.
- Re-derive schema-design philosophy or bake in strongly-typed `Guid` ids.
  Naming/keys/FK philosophy is `sqlserver-dba`'s job (Rules 1–4, RDBMS-agnostic);
  strongly-typed ids are `csharp-best-practices`'s
  (`templates/StronglyTypedId.cs`) — this skill stays focused on the EF
  Core/SQLite-to-SQL-Server mapping.
