# Naming Conventions

The goal: the schema uses the exact same identifiers a C# model does — no
translation layer, nothing to remember twice. SQL Server's default collations
are case-*insensitive* (`_CI_AS`), so casing in T-SQL is cosmetic, not a
correctness concern — but EF Core's default convention (no naming-convention
package) emits `PascalCase` table and column names straight from your entity
classes and `DbSet<T>` properties, and that *is* the convention here:
`PascalCase` everywhere, identical to the C# you'd write anyway.

## Rules

- **Case:** `PascalCase`, matching the C# class/property names verbatim —
  EF Core's zero-config default. No naming-convention package, no
  `snake_case`, no manual case translation anywhere.
- **Tables:** plural nouns — `Customers`, `Orders`, `OrderItems`. A table is
  a collection; its name says so, and it's the `DbSet<T>` property name.
- **Columns:** singular — `Email`, `ShippedAt`, `TotalCents`. A column
  describes one attribute of one row, and is the C# property name.
- **Primary key:** always literally `Id`. Never `UserId` *in* the
  `Users` table, never `Pk`, never `Uid`.
- **Foreign keys:** `<ReferencedTableSingular>Id` —
  `CustomerId` references `Customers(Id)`, `ParentOrderId` references
  `Orders(Id)` for a self-reference. The name states the target.
- **Booleans:** ask a yes/no question — `IsActive`, `HasShipped`,
  `IsDefault`. Use `bit`, never bare `Active`/`Shipped` (ambiguous) and
  never negatives like `IsNotDeleted`.
- **Timestamps:** past-tense event + `At`, type `datetime2`, value always
  UTC — `CreatedAt`, `UpdatedAt`, `DeletedAt`, `ConfirmedAt`. T-SQL has
  no `timestamptz`; storing UTC in `datetime2` and converting at the edges is
  the portable equivalent. Money is integer minor units (`AmountCents`) or
  `decimal`, never `float` or `money`.
- **Junction tables (pure many-to-many):** not designed — *emergent*. EF
  Core's implicit many-to-many names the hidden join entity
  `<EntityA><EntityB>`, concatenated and singular — `CustomerGroup`. Its two
  FK columns are named `<CollectionNavigationName>Id`: the plural noun you
  chose for each `List<T>` navigation, plus `Id` (`Group.Customers` /
  `Customer.Groups` -> `CustomersId`/`GroupsId`). This is the one place an FK
  column is named for the *navigation*, not `<ReferencedTableSingular>Id` —
  don't "fix" it with `.HasColumnName()`. If the relationship is a domain
  noun in its own right (it carries data, e.g. `Enrollments`), it was never a
  pure junction — give it its own `Id`, name it like any other table, and its
  FK columns follow the normal `<ReferencedTableSingular>Id` rule.
- **Indexes:** `IX_<Table>_<Cols>` (default/nonclustered), `UX_<Table>_<Cols>`
  (unique). Example: `IX_Orders_CustomerId`, `UX_Customers_Email`.
- **Constraints:** name them explicitly so error messages are legible —
  `CK_<Table>_<Rule>` for `CHECK`, `FK_<Table>_<Col>` for foreign keys,
  `UQ_<Table>_<Cols>` for table-level `UNIQUE`, `DF_<Table>_<Col>` for
  `DEFAULT`. SQL Server auto-generates opaque names
  (`DF__Orders__Status__3C69FB99`) for unnamed `DEFAULT`/`CHECK`
  constraints — leaving one unnamed is the bug, not a style nit.
- **CHECK-constrained value columns:** the column is a singular noun
  describing the domain — `Status`, `Role`. Allowed values match the C#
  enum's member names verbatim (`'Pending'`, `'Paid'`, ...) — see `enums.md`.
- **Procedures and functions:** `PascalCase VerbNoun` describing the action —
  `PlaceOrder`, `RecalculateCartTotal`, `ArchiveUser`. **Never** prefix
  with `sp_` — SQL Server probes `master` first for any `sp_*` name, which
  is both a performance cost and a collision risk with system procedures.
  Parameters are `@PascalCase`, matching the column names they correspond to
  — `@CustomerId`, `@Status`.
- **Bracket-quoting is normal, not a smell.** EF Core's generated SQL always
  wraps identifiers in `[brackets]` (`[dbo].[Orders]`) — that's how SQL
  Server-generated DDL looks by default and isn't something to "fix". For
  hand-written T-SQL (procedures, migrations, ad-hoc queries), plural table
  names already sidestep the common reserved-word collisions (`Orders` vs the
  `ORDER` keyword, `Users` vs `USER`), so brackets are rarely *required*
  there either — but adding them costs nothing and EF Core does it
  unconditionally.
- **No abbreviations** unless they are universal in the domain (`Url`,
  `Id`, `Sku`). `Qty`, `Desc`, `Addr` are not universal — spell them.

## Wrong

```sql
CREATE TABLE order (                         -- singular, reserved word, unquoted
  order_id     INT IDENTITY,                 -- snake_case, redundant prefix
  customer     INT,                          -- ambiguous, no Id suffix, nullable by omission
  active       BIT,                          -- ambiguous boolean
  created      DATETIME                      -- low precision, not past-tense At
);
```

## Right

```sql
CREATE TABLE Orders (
  Id           INT IDENTITY(1,1) PRIMARY KEY,
  CustomerId   INT NOT NULL REFERENCES Customers (Id) ON DELETE NO ACTION,
  IsActive     BIT NOT NULL DEFAULT 1,
  CreatedAt    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  UpdatedAt    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);

CREATE INDEX IX_Orders_CustomerId ON Orders (CustomerId);
```

## When to deviate

- A name dictated by an external system you do not control (a linked
  server, an externally-defined view). Bracket-quote it if needed, isolate
  it in its own schema, and put a view with conformant names in front of it.
- That is the entire list. Inside your own schema there is no deviation.
