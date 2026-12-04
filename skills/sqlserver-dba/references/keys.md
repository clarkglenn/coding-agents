# Keys & Foreign Keys

Identity, relationships, and referential integrity belong to the database.
The application never invents IDs, never enforces a relationship "by
convention", and never deletes a parent and hopes.

## Primary keys: `Id int identity(1,1) primary key`

Every base table gets a synthetic surrogate key named `Id`:

```sql
CREATE TABLE Customers (
  Id    INT IDENTITY(1,1) PRIMARY KEY,
  Email NVARCHAR(320) NOT NULL,
  ...
  CONSTRAINT UX_Customers_Email UNIQUE (Email)
);
```

- The surrogate key is the row's *identity*; it never changes and carries
  no business meaning, so business changes never cascade into PK changes.
- **Natural keys get `UNIQUE`, never `PRIMARY KEY`.** Email, SKU, slug —
  they are real and must be enforced, but they change and they leak into
  every FK if used as the PK. `UNIQUE` enforces them without that cost.
- **`int identity(1,1)` is the default.** Use `bigint identity(1,1)` only
  with a stated reason (you genuinely expect to exhaust ~2.1B rows —
  `int`'s ceiling). Put the reason in a comment:

  ```sql
  Id BIGINT IDENTITY(1,1) PRIMARY KEY,  -- bigint: event table, ~50M rows/day
  ```

- A `uniqueidentifier` PK is allowed only when IDs must be generated
  *outside* the database (offline clients, sharding, public-facing opaque
  IDs). Default it to `NEWSEQUENTIALID()`, never bare `NEWID()` — random
  GUIDs as a clustered key fragment the index badly, and `NEWSEQUENTIALID()`
  is mostly-monotonic (it resets after a restart, so it is not a strict
  ordering guarantee, only an anti-fragmentation one). It is not the
  default; comment the reason.

## Many-to-many: EF Core's implicit join table, untouched

A pure junction table's identity *is* the pair — and its name and columns
*are EF Core's*, not hand-designed. Model the relationship as two `List<T>`
skip navigations and stop: no join entity class, no `DbSet`, no
`UsingEntity`/`ToTable`/`HasColumnName`:

```csharp
public class Group
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public List<Customer> Customers { get; } = [];
}

public class Customer
{
    public int Id { get; set; }
    // ...
    public List<Group> Groups { get; } = [];
}
```

EF Core's convention maps this to a hidden join entity named
`<EntityA><EntityB>` (`CustomerGroup`) with a composite primary key of two
`NOT NULL`, `ON DELETE CASCADE` FK properties named
`<CollectionNavigationName>Id` (`CustomersId`, `GroupsId`). With no
naming-convention package changing anything, this **is** the DDL — nothing
here is hand-named:

```sql
CREATE TABLE CustomerGroup (
  CustomersId INT NOT NULL REFERENCES Customers (Id) ON DELETE CASCADE,
  GroupsId    INT NOT NULL REFERENCES Groups    (Id) ON DELETE CASCADE,
  PRIMARY KEY (CustomersId, GroupsId)
);
CREATE INDEX IX_CustomerGroup_GroupsId ON CustomerGroup (GroupsId);
```

- The compound PK `(CustomersId, GroupsId)` *is* the uniqueness rule —
  no separate `UNIQUE` needed, and a duplicate membership is impossible by
  construction rather than by application check.
- The FK column names follow the **navigation property**, not the
  `<ReferencedTableSingular>Id` rule every other FK follows —
  `CustomersId`/`GroupsId` come from `Group.Customers`/`Customer.Groups`,
  not from a naming choice made in SQL. Name the `List<T>` navigations as
  the plural of the type on the other side (`Customers`/`Groups`, not
  `Members`/`Memberships`) and the emitted names stay obvious.
- `ON DELETE CASCADE` on both FKs is the EF Core default for a required
  relationship, and it's correct here: removing either parent removes the
  membership, never orphans it. **Caveat:** if `Customers` and `Groups` both
  already cascade into some other shared table, SQL Server may reject a
  third cascade path with error 1785 ("may cause cycles or multiple cascade
  paths") — see below.
- The moment the junction needs a payload — a lifecycle column (`Status`,
  `JoinedAt`, a role-within-group) — it is no longer a pure junction, and
  the implicit mapping can't express it (there's no class to put the column
  on). Promote it: write a real join entity class (`Membership`), give it
  `Id int identity(1,1) primary key`, name its FK properties
  `CustomerId`/`GroupId` (the normal FK rule), and keep
  `UNIQUE (CustomerId, GroupId)` to preserve the pairing rule. Once there's a
  class, you're configuring it explicitly — the "don't touch it" contract
  above only applies to the truly implicit, payload-free case.

## Foreign keys are `NOT NULL` by default

A foreign key column is `NOT NULL` unless optionality is a deliberate,
documented modeling decision.

```sql
CREATE TABLE OrderItems (
  Id        INT IDENTITY(1,1) PRIMARY KEY,
  OrderId   INT NOT NULL REFERENCES Orders   (Id) ON DELETE CASCADE,
  ProductId INT NOT NULL REFERENCES Products (Id) ON DELETE NO ACTION,
  Quantity  INT NOT NULL CHECK (Quantity > 0)
);
```

Every FK declares two things explicitly:

1. **Nullability.** Default `NOT NULL`. An order item with no order is
   not a thing.
2. **`ON DELETE` behavior.** T-SQL has no `RESTRICT` keyword — never rely on
   the bare default either; state intent:
   - `CASCADE` — child cannot outlive parent (`OrderItems` vs `Orders`).
   - `NO ACTION` — the RESTRICT-equivalent: the delete fails with an error
     if referencing rows exist (product still on orders).
   - `SET NULL` — only legal on a column that is itself a documented
     nullable FK (see below).
   - `SET DEFAULT` — rare; the column must have a `DEFAULT` that is itself
     a valid FK target.

### Multiple cascade paths

SQL Server refuses to create an FK with `ON DELETE CASCADE` (or
`SET NULL`/`SET DEFAULT`) if it would create a second cascade path to the
same table, or a cycle (error 1785). When that happens:

- Make the second FK `NO ACTION` and enforce the cascade explicitly inside
  the stored procedure that performs the delete (see `functions.md`), or
- Restructure so only one path cascades and the other is a plain reference.

This is a real T-SQL constraint with no silent workaround — don't fight it
with triggers as a first resort; a procedure-enforced cascade is simpler to
audit.

### The nullable-FK override

A nullable FK says "this relationship is genuinely optional." That is
sometimes true and must be *declared*, not achieved by forgetting
`NOT NULL`:

```sql
CREATE TABLE Orders (
  Id              INT IDENTITY(1,1) PRIMARY KEY,
  CustomerId      INT NOT NULL REFERENCES Customers (Id) ON DELETE NO ACTION,
  -- nullable-fk: guest checkout — coupon is optional and applied post-creation
  CouponId        INT REFERENCES Coupons (Id) ON DELETE SET NULL,
  ...
);
```

The rule for reviewers and tools: **a nullable FK without a
`-- nullable-fk: <reason>` comment is a defect.** No comment → add
`NOT NULL`. The comment forces the author to justify the optionality and
makes it auditable. `ON DELETE SET NULL` is only valid on such a column.

## When to deviate

- **Partitioned / append-only event tables:** `bigint identity` is
  the rule, not the exception — comment it and move on.
- **Cross-database / sharded systems:** `uniqueidentifier` PKs are
  appropriate; the database can't enforce cross-shard FKs, so document where
  integrity is enforced instead.
- **Distributed PK generation** (clients create rows offline): `uniqueidentifier
  default newsequentialid()` is fine. Everything else stays the same.
- Never deviate on "FKs are NOT NULL by default" silently. The override
  exists *so that* deviation is always visible.
