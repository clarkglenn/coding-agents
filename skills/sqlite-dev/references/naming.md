# Naming Conventions

The names are **exactly** the `sqlserver-dba` names — Rule 1 there
(`PascalCase`, matching C# verbatim, EF Core's zero-config default, plural
tables, singular columns, `Id` surrogate keys, `<Table>Id` FKs) applies
unchanged here, and needs **zero** configuration: don't install
`EFCore.NamingConventions` at all. The C# property and class names you write
**are** the SQL identifiers, on SQLite and SQL Server alike. Unlike the
SQLite -> Postgres case, SQL Server doesn't *punish* EF Core's PascalCase
defaults — `Orders`, `CustomerId` work fine, unquoted, on both engines. There
is no translation layer to configure, maintain, or keep in sync.

## Rules (same as sqlserver-dba/references/naming.md)

- **Case:** `PascalCase`, matching the C# class/property names verbatim — no
  naming-convention package, no translation. Whatever you name the class or
  property is the table or column name.
- **Tables:** plural nouns, the `DbSet<T>` property name — `Users`, `Orders`,
  `OrderItems`.
- **Columns:** singular — `Email`, `ShippedAt`, `TotalCents`. The C# property
  name, unchanged.
- **Primary key:** `Id` in C# -> `Id` in the database, always.
- **Foreign keys:** `<ReferencedType>Id` in C# -> `<ReferencedType>Id` in the
  database, unchanged — `CustomerId` stays `CustomerId`, `ParentOrderId`
  stays `ParentOrderId`.
- **Booleans:** `IsActive`, `HasShipped`, `IsDefault` stay `IsActive`,
  `HasShipped`, `IsDefault`. Never bare `Active`; never negative
  `IsNotDeleted`.
- **Timestamps:** past-tense event + `At` — `CreatedAt`, `UpdatedAt`,
  `DeletedAt` stay `CreatedAt`, `UpdatedAt`, `DeletedAt`. (Stored as UTC
  `DateTime` — see `types.md`.)
- **Junction entities (pure many-to-many):** don't name them — model two
  `List<T>` skip navigations (`Group.Customers`, `Customer.Groups`) and let
  EF Core's implicit many-to-many convention name the hidden join entity
  `<EntityA><EntityB>` (`CustomerGroup`) with FK properties
  `<CollectionNavigationName>Id` (`CustomersId`/`GroupsId`), used verbatim. No
  `.ToTable()`, no `.HasColumnName()` — see `references/portability.md`. If it
  carries its own data, it's not a pure junction: write a real join entity
  class, name it the domain noun (`Membership`), give it `Id`, and its FKs
  (`CustomerId`/`GroupId`) follow the normal FK rule above.
- **Indexes:** `IX_<Table>_<Cols>`, `UX_<Table>_<Cols>` (unique) — set
  explicitly with `.HasIndex(...).HasDatabaseName("IX_...")`. EF's defaults
  already produce `IX_Orders_CustomerId`-shaped names, but a compound or
  unique index reads better named by hand.
- **Constraints:** name them — `CK_<Table>_<Rule>` via
  `.HasCheckConstraint(name, sql)`, FK constraints via
  `.HasConstraintName("FK_...")`, unique constraints via
  `.HasIndex(...).IsUnique().HasDatabaseName("UX_...")`. An unnamed
  constraint violation is undebuggable on either engine.
- **No reserved words; no abbreviations** (`Url`, `Id`, `Sku` are the only
  blessed ones).

## No naming-convention package

`EFCore.NamingConventions` exists to *translate* PascalCase C# into some
other database casing (snake_case, lower_case, etc). Rule 1 here is that no
translation happens at all — EF Core's zero-config default already produces
`PascalCase` tables and columns straight from your entity classes and
`DbSet<T>` properties, which **is** the convention. Do not add the package;
adding it would just be configuring a translation away from the names you
already want.

### Wrong

```csharp
public class Order
{
    public int orderId { get; set; }    // non-idiomatic, and EF Core's
                                         // default would emit "OrderId" —
                                         // not "Id", breaking Rule 1's PK name
    public int customer { get; set; }   // no "Id" suffix -> not recognized
                                         // as a foreign key by convention
    public int active { get; set; }     // ambiguous boolean, wrong type
    public string created { get; set; } // not "...At", not a timestamp type
}
```

### Right

```csharp
public class Order
{
    public int Id { get; set; }                 // -> Id
    public int CustomerId { get; set; }         // -> CustomerId (FK by convention)
    public Customer Customer { get; set; } = null!;
    public bool IsActive { get; set; }          // -> IsActive
    public DateTime CreatedAt { get; set; }     // -> CreatedAt
}
```

With `DbSet<Order> Orders` on the `DbContext` (the **DbSet name**, not the
class name, drives the table name), `Order` -> table `Orders`. No further
translation: `CustomerId` is the column `CustomerId`, `IsActive` is
`IsActive`, `CreatedAt` is `CreatedAt` — the exact same identifiers a SQL
Server schema designed directly with `sqlserver-dba` would use, nothing to
rename at cutover.

## When to deviate

- A name dictated by an external system you do not control. Isolate it: give
  that one property `.HasColumnName("TheirWeirdName")` (or put a database
  view with conformant names in front of it), and let every other name stay
  the C# name.
- That is the entire list. See `sqlserver-dba/references/naming.md` for the
  full rationale; Rules 1–4 there apply here verbatim.
