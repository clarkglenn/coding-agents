# Computed Columns (PERSISTED)

A computed column is a column whose value SQL Server derives from other
columns in the same row. Use `PERSISTED` to make derived data *queryable and
indexable* without a trigger, without application duplication, and without
the value ever drifting out of sync.

The discipline is one sentence: **don't store what you can compute for
free; do store what you filter, sort, join, or search on.**

## PERSISTED, for anything you index or filter on

SQL Server computed columns are **virtual by default** — computed on every
read. Add `PERSISTED` to materialize the value on write, so it indexes and
reads like any ordinary column. This is the opposite default from Postgres
(which only offers `STORED`); in T-SQL you must opt in.

```sql
CREATE TABLE OrderItems (
  Id        INT IDENTITY(1,1) PRIMARY KEY,
  OrderId   INT NOT NULL REFERENCES Orders (Id) ON DELETE CASCADE,
  Quantity  INT NOT NULL CHECK (Quantity > 0),
  UnitCents INT NOT NULL CHECK (UnitCents >= 0),
  LineCents AS (Quantity * UnitCents) PERSISTED
);
```

`LineCents` cannot disagree with `Quantity * UnitCents` — there is no
code path that updates one without the other, because there is no code
path at all. This is the entire value proposition: the invariant is
structural, not aspirational.

## Full-text search is not a computed column

Postgres lets you generate a `tsvector` column and GIN-index it. SQL Server
has no equivalent generated-column type for search. Full-text search is a
separate object:

```sql
CREATE FULLTEXT CATALOG FtCatalog AS DEFAULT;

CREATE FULLTEXT INDEX ON Articles (Title, Body)
  KEY INDEX PK_Articles  -- must name the table's PK/unique index
  ON FtCatalog;
```

Query with `CONTAINS`/`FREETEXT`:

```sql
SELECT * FROM Articles
WHERE CONTAINS((Title, Body), '"web application" AND security');
```

Don't try to fake this with a computed column concatenating text fields —
it won't be indexable the way `FULLTEXT INDEX` is, and you'll have built a
worse, unmaintained substitute for a feature SQL Server already ships.

## Good uses

- **Money/quantity math** you filter or aggregate on (`LineCents`).
- **Normalized forms for lookup**: `LOWER(Email)` as a `PERSISTED` computed
  column, then a `UNIQUE` index on it, so case-insensitive uniqueness is
  enforced even under a case-sensitive collation.
- **Extracted JSON hot fields** — see `json.md`; this is how a JSON
  document still gets first-class indexed columns via `JSON_VALUE(...)`.
- **Cheap classification** used in `WHERE`: `IsOverdue` from
  `DueAt < SYSUTCDATETIME()`? No — that depends on the current time and is
  **not deterministic**, so it cannot be `PERSISTED` or indexed (see below).
  `TotalCents >= 100000` is fine.

## Hard constraints (these are errors, not style)

- The expression must be **deterministic** (and, to be indexed, also
  *precise* — e.g. no `float`/`real` math). `SYSUTCDATETIME()`, `NEWID()`,
  `@@ROWCOUNT`, and most session/environment functions are non-deterministic
  — a computed column using them cannot be `PERSISTED` or indexed. "Is this
  row overdue *right now*" is a query predicate, not a computed column.
- A computed column referencing a **user-defined function** can only be
  `PERSISTED`/indexed if that function is `SCHEMABINDING` and itself
  deterministic.
- You **cannot `INSERT`/`UPDATE` it directly** — that is the point.
  Application code that tries gets a runtime error and should be fixed, not
  worked around.
- A `PERSISTED` computed column **can** be a `PRIMARY KEY`/`UNIQUE`/foreign
  key target and **can** be indexed directly — unlike a purely virtual
  computed column, which can only be indexed if every referenced column is
  deterministic and precise *and* the index itself is built with specific
  session settings.

## Don't store what's free

Do **not** mark a column `PERSISTED` if it's a trivial rename or a
projection you never filter/sort/index on — that's just a wider row.
Compute it in the `SELECT` list or a view instead. The test: *would you put
an index on it or filter by it?* If no, it doesn't earn `PERSISTED`.

## Computed column vs view vs trigger vs app code

| Need | Use |
|---|---|
| Derived value you filter/sort/index on, deterministic expr | **`PERSISTED` computed column** |
| Derived value for display only, never filtered | View / `SELECT` expr |
| Free-text search | `FULLTEXT INDEX` (separate object, see above) |
| Derivation needs other rows or non-deterministic input | Function / view |
| "Keep two columns in sync on write" | **`PERSISTED` computed column** (not a trigger) |
| Multi-row side effects on write | `AFTER` trigger (last resort) or explicit procedure call |

A trigger to maintain a derived *single-row* value is legacy practice that
computed columns replaced. Reach for a trigger only when the effect
genuinely spans rows or tables and a procedure call from the app won't do.

## When to deviate

- An extremely wide, write-hot table where the extra stored bytes of
  `PERSISTED` matter more than read convenience: leave it virtual or compute
  in a view instead. Measure first; this is rare.
- A computed expression that's inherently non-deterministic (depends on
  `SYSUTCDATETIME()`, external state): it cannot be `PERSISTED` — express it
  as a query predicate or a view, and say so in a comment so nobody tries to
  "fix" it by adding `PERSISTED` later.
