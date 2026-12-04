# Type Vocabulary — SQLite (EF Core) → SQL Server

SQLite has four storage classes (`INTEGER`, `TEXT`, `REAL`, `BLOB`) and lies
about everything else via affinity. The job here is to pick, for each
*conceptual* type, the one C#/EF Core mapping that produces a SQLite column
that maps cleanly to the SQL Server column you will eventually create. Use
only this table.

| Concept | SQLite (STRICT) | C# / EF Core | SQL Server target | Notes |
|---|---|---|---|---|
| Surrogate key | `INTEGER PRIMARY KEY AUTOINCREMENT` | `int Id` (`ValueGeneratedOnAdd` by convention) | `int IDENTITY(1,1) PRIMARY KEY` | `AUTOINCREMENT` keeps ids monotonic and non-reused, matching `IDENTITY` semantics. |
| Foreign key | `INTEGER` + `REFERENCES` | `int <Type>Id` + nav property, `.HasForeignKey(...)` | `int ... REFERENCES` | Requires `foreign_keys = ON` on SQLite (`references/efcore.md`). |
| Short/long string | `TEXT` | `string` | `nvarchar(max)`, or `nvarchar(n)` via `.HasMaxLength(n)` | SQLite ignores length; `.HasMaxLength` is honored by the SQL Server provider. Set it deliberately for fields with a real bound, omit it for open-ended text. |
| Enum | `TEXT` + `CHECK (c IN (...))` | C# `enum` + `.HasConversion<string>()` + `.HasCheckConstraint(...)` | `nvarchar(n)` + `CHECK` | SQL Server has no enum type either — this is a *better* port than to Postgres. Keep the C# enum members and the `CHECK` list character-for-character identical (`HasConversion<string>()` stores `Enum.ToString()`). |
| Boolean | `INTEGER` (0/1), STRICT-enforced | `bool` | `bit` | Native on both providers — no value converter or extra `CHECK` needed (a simplification vs. the Drizzle version, which needed `CHECK (c IN (0,1))` because Drizzle gave SQLite no type guarantee at all). |
| Timestamp | `TEXT` (ISO-8601, EF Core default) | `DateTime` (UTC, app-set) | `datetime2` | See "Timestamps" below — no epoch-ms scheme needed. |
| Date-only | `TEXT` `'YYYY-MM-DD'` | `DateOnly` (EF Core 8+) | `date` | Zero-padded, lexicographically sortable on SQLite; native `date` on SQL Server. |
| Money | `INTEGER` minor units | `long`/`int` (e.g. `PriceCents`) | `bigint`/`int` | Never `REAL`/`double`/`decimal`-as-float for money — minor-unit integers are exact on every engine. |
| Exact decimal | `TEXT` (canonical string) | `decimal` + explicit string `ValueConverter` for SQLite | `decimal(p,s)` (no conversion) | SQLite has no fixed-point type; storing `decimal` as `REAL` loses precision. Convert to/from `string` for SQLite, drop the converter at the SQL Server cutover where `decimal(p,s)` is native. |
| Float / measure | `REAL` | `double` | `float` | Only where lossy is acceptable. |
| JSON document | `TEXT` (JSON) | owned/complex type + `.ToJson()` (EF Core 8/9+) | `nvarchar(max)` (+ `JSON_VALUE`), or native `json` on SQL Server 2025+ | See `references/portability.md` Rule 8. |
| Binary blob | `BLOB` | `byte[]` | `varbinary(max)` | Prefer object storage + a `string` URL for anything large. |
| UUID | `TEXT` (canonical 8-4-4-4-12) | `Guid`, with an explicit `.HasConversion<string>()` recommended | `uniqueidentifier` | The SQLite provider's default `Guid` storage has varied across EF Core versions (`TEXT` vs `BLOB`); an explicit string conversion makes the on-disk representation predictable, debuggable, and stable across versions. |

## Timestamps (Rule 7) — UTC `DateTime`, no epoch-ms needed

The Drizzle version of this skill stored timestamps as epoch-millisecond
integers because `CURRENT_TIMESTAMP` / `datetime('now')` produce a
non-ISO, timezone-ambiguous string, and Drizzle had no built-in `DateTime`
type to bridge SQLite and Postgres.

EF Core's SQLite provider already solves this: a `DateTime` property is
stored as `TEXT` in round-trippable ISO-8601 form
(`2026-05-18T14:03:00.0000000`), and the SQL Server provider maps the same
`DateTime` to `datetime2`. Both are sortable, both are precise, and EF Core
converts transparently in both directions — **the default representation is
already the portable one.** What still matters is at the *value* level, not
the storage level:

- Always **UTC**. Set with `DateTime.UtcNow`, never `DateTime.Now`. Use
  `DateTimeOffset` instead if the domain genuinely needs to preserve an
  offset.
- Always **app-set**. Never rely on a SQL-level default
  (`CURRENT_TIMESTAMP` / `GETUTCDATE()`) for `CreatedAt`/`UpdatedAt` — set
  them in the entity's constructor/factory and in a `SaveChanges` override,
  so dev (SQLite) and prod (SQL Server) compute the value the same way.
- The column name still ends in `At` (naming is unchanged — `CreatedAt`,
  `UpdatedAt`).

## STRICT enforcement

When `STRICT` tables are used (`references/efcore.md`), the storage classes
in the table above are enforced — an `INTEGER` column rejects `'oops'`
instead of silently storing the string, which is exactly the SQL Server
behavior you are rehearsing for.

## When to deviate

- `double` for genuinely approximate scientific/measurement data is fine —
  document the precision tolerance in a comment so the SQL Server `float`
  choice is intentional.
- Storing a `Guid` in its provider-default form (skipping the explicit
  string conversion) is fine for a purely internal id with no
  debugging/reporting need — document that choice, since the on-disk format
  may differ between SQLite and SQL Server.
