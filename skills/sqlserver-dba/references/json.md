# JSON as a Document Store

SQL Server is a perfectly good document database — *when used as one on
purpose*. The failure mode is the two extremes: forcing open-ended,
genuinely document-shaped data into 40 sparse columns or an EAV table, or
dumping the entire entity into one unvalidated `nvarchar(max)` blob and
losing every guarantee the database exists to provide. The discipline is the
**hybrid pattern**.

## `nvarchar(max)` + `ISJSON`, or the native `json` type

Through SQL Server 2022 / most Azure SQL tiers, JSON is stored as
`nvarchar(max)` text — there is no separate binary JSON type the way
Postgres has `jsonb`. Validate it with a `CHECK (ISJSON(col) = 1)` so "it's
JSON so anything goes" can't silently store garbage.

**SQL Server 2025 and current Azure SQL Database** introduce a native `json`
data type (binary-optimized, like Postgres `jsonb`) — if you're targeting
that platform, use it instead of `nvarchar(max)` and drop the `ISJSON`
check (the type enforces validity). Every other rule on this page —
relational spine, `PERSISTED` extraction, hybrid pattern, `JSON_MODIFY`
mutation — applies unchanged; only the column type and the validation
`CHECK` differ. The examples below use `nvarchar(max)` + `ISJSON` for broad
compatibility; swap the type if you're on a platform with native `json`.

## The hybrid pattern (this is the rule)

A relational **spine** carries identity, relationships, and the fields you
filter/join on as real columns; a JSON **body** carries the open-ended,
document-shaped, or sparsely-populated remainder.

```sql
CREATE TABLE Products (
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  Sku         NVARCHAR(64) NOT NULL,
  CategoryId  INT NOT NULL REFERENCES Categories (Id) ON DELETE NO ACTION,

  -- open-ended, varies wildly by category: dimensions, specs, certifications…
  Attributes  NVARCHAR(MAX) NOT NULL DEFAULT '{}',

  -- hot fields promoted OUT of the document into indexed PERSISTED columns
  PriceCents  AS CAST(JSON_VALUE(Attributes, '$.PriceCents') AS INT) PERSISTED,
  Brand       AS CAST(JSON_VALUE(Attributes, '$.Brand') AS NVARCHAR(100)) PERSISTED,

  CreatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  UpdatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),

  CONSTRAINT UX_Products_Sku UNIQUE (Sku),
  -- the document still has rules; enforce them
  CONSTRAINT CK_Products_AttributesJson
    CHECK (ISJSON(Attributes) = 1),
  CONSTRAINT CK_Products_PricePresent
    CHECK (JSON_VALUE(Attributes, '$.PriceCents') IS NOT NULL)
);

CREATE INDEX IX_Products_Price ON Products (PriceCents);
CREATE INDEX IX_Products_Brand ON Products (Brand);
```

What each piece buys you:

- **Spine columns** (`Id`, `Sku`, `CategoryId`): real keys, real FKs,
  real integrity. Relationships are never modeled inside JSON.
- **`Attributes NVARCHAR(MAX) NOT NULL DEFAULT '{}'`**: open-ended data with
  no migration to add a new attribute. `NOT NULL` + default `'{}'` so code
  never branches on `NULL` vs `{}`.
- **`PERSISTED` computed columns** (`PriceCents`, `Brand`): the fields you
  filter, sort, and index get pulled into first-class indexed columns
  *without* duplicating the source of truth — see `generated-columns.md`.
  This is how a document store still gets b-tree range scans.
- **`CHECK` constraints**: a document is not an excuse to abandon
  validation. Enforce shape (`ISJSON(Attributes) = 1`), required keys
  (`JSON_VALUE(Attributes, '$.PriceCents') IS NOT NULL`), and value rules.

## Querying — functions that matter

| Function | Meaning | Indexable |
|---|---|---|
| `JSON_VALUE(col, '$.path')` | scalar extraction (text/number/bool) | via `PERSISTED` computed col |
| `JSON_QUERY(col, '$.path')` | object/array extraction | — |
| `OPENJSON(col)` / `OPENJSON(col, '$.path') WITH (...)` | shred JSON into rows/columns | — |
| `ISJSON(col)` | validity check | yes (in a `CHECK`) |
| `FOR JSON PATH` / `FOR JSON AUTO` | compose relational results back into JSON | — |

There is no containment operator like Postgres's `@>`. **Filter on the
`PERSISTED` computed column**, not `JSON_VALUE(...)` directly in a hot
`WHERE`/`ORDER BY` — the same caveat as Postgres's `->>'x'` warning:

```sql
-- indexed: hits IX_Products_Price
SELECT * FROM Products
WHERE PriceCents BETWEEN 1000 AND 5000
ORDER BY PriceCents;

-- unindexed scan — fine for a one-off, not for a hot path
SELECT * FROM Products
WHERE JSON_VALUE(Attributes, '$.Color') = 'red';
```

Shred an array for a join:

```sql
SELECT v.ProductId, v.Quantity
FROM   OPENJSON(@Items)
       WITH (ProductId INT '$.ProductId', Quantity INT '$.Quantity') AS v;
```

## Updating — `JSON_MODIFY`, don't clobber the document

Build mutations, never overwrite the whole blob (lost-update + loses keys):

```sql
-- set / add a key
UPDATE Products
SET Attributes = JSON_MODIFY(Attributes, '$.Brand', 'Acme')
WHERE Id = @Id;

-- merge several keys (nest calls — JSON_MODIFY takes one path at a time)
UPDATE Products
SET Attributes = JSON_MODIFY(
                    JSON_MODIFY(Attributes, '$.Waterproof', CAST(1 AS BIT)),
                    '$.WeightG', 210)
WHERE Id = @Id;

-- remove a key: pass JSON NULL as the value with the implicit-remove form
UPDATE Products
SET Attributes = JSON_MODIFY(Attributes, '$.DiscontinuedNote', NULL)
WHERE Id = @Id;
```

For multi-key merges or deep merges that need to be atomic and reused, wrap
them in a stored procedure (`functions.md`) — that is exactly the kind of
reusable data logic that belongs in one tested place.

## When JSON, when columns

Reach for the **JSON body** when:

- Attributes are genuinely open-ended or polymorphic (per-category specs,
  third-party webhook payloads, settings bags, event metadata).
- The shape varies per row and a relational model would be wide and
  sparse.
- You are storing an external document whose schema you don't own.

Keep it a **real column** (in the spine) when:

- You filter, join, sort, or aggregate on it routinely → column, or a
  `PERSISTED` computed column extracted from JSON.
- It is a foreign key or participates in a constraint → **always** a real
  column. Relationships and referential integrity never live inside JSON.
- It has a stable, known shape shared by every row → that's a table, model
  it.

## Anti-patterns this rule kills

- **EAV** (`entity / attribute / value` tables): JSON is the supported
  replacement. Do not build EAV.
- **The God blob**: entire entity, including ids and FKs, in one JSON
  column. You threw away the database. Keep the spine relational.
- **`JSON_VALUE(...)` in hot `WHERE`/`ORDER BY`** instead of promoting the
  field to a `PERSISTED` computed column — works, but unindexed and slow at
  scale.
- **An unvalidated `nvarchar(max)` blob** — never skip the `ISJSON` `CHECK`
  (or the native `json` type) for storage you query.
- **No `CHECK` on required keys** — "it's JSON so anything goes" is how
  required fields silently go missing. Validate shape and required keys.

## When to deviate

- **Pure document workload, no relational access at all** (opaque payload
  store keyed only by id): a thin `(Id, Doc nvarchar(max), CreatedAt)`
  table is fine — but the moment you filter by something inside `Doc`, the
  hybrid rule reasserts itself; promote that field.
- **Append-only audit/event JSON** you never query into: store validated
  JSON for compactness, skip the `PERSISTED` columns until a query need
  appears.
