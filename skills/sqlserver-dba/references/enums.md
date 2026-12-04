# CHECK-Constrained Values vs Lookup Tables

T-SQL has no enum type. Most "lookup tables" are a join, an extra migration,
and an integrity gap (nothing stops a typo'd `StatusId`) bought to model a
list that changes once a year. For small, stable, code-driven value sets, a
`CHECK`-constrained column is faster, self-documenting, and impossible to
violate with a typo — the closest thing T-SQL has to Postgres's native enum.

## Default: `CHECK (col IN (...))`

```sql
CREATE TABLE Orders (
  Id      INT IDENTITY(1,1) PRIMARY KEY,
  Status  VARCHAR(20) NOT NULL DEFAULT 'Pending',
  ...
  CONSTRAINT CK_Orders_Status CHECK (Status IN
    ('Pending', 'Paid', 'Shipped', 'Delivered', 'Cancelled'))
);
```

The allowed values match the C# enum's member names verbatim — whatever
`.HasConversion<string>()` writes via `Enum.ToString()` (`'Pending'`,
`'Paid'`, ...) is exactly the `CHECK` list. One set of strings, never
translated.

Why this beats `Orders.StatusId -> OrderStatuses(Id)`:

- **Integrity for free.** `Status = 'Shppd'` is a constraint violation at
  write time. A `StatusId` of `999` inserts happily.
- **Readable everywhere.** `WHERE Status = 'Shipped'` — no join to learn
  what `4` means, in queries or in an SSMS session at 2am.
- **One source of truth.** The `CHECK` *is* the allowed set; there is no
  table to drift out of sync with application code.

## What you give up vs. a native enum type

Be honest about the trade — this is a `CHECK`, not a type:

- **No ordering guarantee.** `ORDER BY Status` sorts alphabetically, not by
  domain meaning (`'Cancelled' < 'Delivered' < 'Paid' < 'Pending' <
  'Shipped'`). If you need `Pending < Paid < Shipped < Delivered`, don't
  fake it with string tricks — either don't rely on it (sort by
  `CreatedAt`), or that need for ordering/metadata is itself a signal to
  use a lookup table (below).
- **No type reuse across tables.** Each table's `CHECK` is independent. If
  the same value set applies to multiple tables, either duplicate the
  `CHECK` (and keep them in lockstep deliberately — comment that they must
  match) or move to a lookup table once that duplication becomes painful.

## When a lookup table is correct

Use a table (with `Id int identity(1,1) primary key`, the standard
conventions) when **any** of these is true:

- **The value carries data.** It needs a label, a color, a sort weight, a
  description, a feature flag — anything beyond the value itself. A
  `CHECK` enforces one string; a domain concept with attributes is an
  entity.
- **End users edit the set at runtime.** Categories, tags, plans the
  admin UI manages. `CHECK` changes are DDL; user-managed sets are data.
- **The set is large or churns frequently.** Hundreds of values, or
  values added/removed every sprint. DDL churn is a smell here.
- **You need to soft-retire values** while preserving history and
  blocking new use (an `IsActive` flag on the row). A `CHECK` can't do
  this cleanly without growing unreadable.
- **Ordering or cross-table reuse matters** (see above).

If none of those hold, it is a `CHECK`.

## Changing the allowed set safely

This is *easier* than Postgres's `ALTER TYPE ... ADD VALUE`, which can't run
inside a transaction with the new value used in the same transaction.
`CHECK` constraints are ordinary DDL:

- **Add a value:**

  ```sql
  ALTER TABLE Orders DROP CONSTRAINT CK_Orders_Status;
  ALTER TABLE Orders ADD CONSTRAINT CK_Orders_Status CHECK (Status IN
    ('Pending', 'Paid', 'Shipped', 'Delivered', 'Cancelled', 'Returned'));
  ```

  Runs in a normal transaction, in the same migration that starts writing
  the new value.

- **Remove a value:** same drop-and-recreate with the smaller list. SQL
  Server validates existing rows against the new `CHECK` by default — if any
  row still has the removed value, the `ALTER TABLE ADD CONSTRAINT` fails.
  That failure *is* the integrity check doing its job; migrate the data
  first. Only use `WITH NOCHECK` with a written reason — it skips validating
  existing rows, leaving silently-invalid data behind.

- **Rename a value:** an `UPDATE` to rewrite existing rows, then drop and
  recreate the `CHECK` with the renamed value — both in the same migration.
  The C# enum member name and the stored string must be renamed together;
  they are the same identifier by convention.

## The anti-pattern: a user-defined type instead of a column `CHECK`

`CREATE TYPE OrderStatus FROM VARCHAR(20)` (a T-SQL alias type) does **not**
enforce a value list — you would still need the `CHECK` on every column that
uses it, so the alias adds indirection without enforcement. Put the `CHECK`
directly on the column.

## When to deviate

- **Shared across services with independent deploys:** if two services
  must agree on the set and deploy on different schedules, a lookup table
  with explicit rows can be safer than coordinating a `CHECK` migration
  across both. Document the trade.
- **Reporting/BI consumers that need a join target for labels:** sometimes a
  lookup table is forced by a downstream tool even though the integrity rule
  itself would be fine as a `CHECK`. That is a deviation with a name and a
  reason — write it in a comment.
