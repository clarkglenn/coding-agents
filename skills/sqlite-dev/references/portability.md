# Modeling for the SQL Server Cutover

Everything in this file is about the *shape* of the model — keys, FKs,
enums, JSON, computed columns, business logic — chosen so that
`UseSqlite(...)` -> `UseSqlServer(...)` (`ServiceCollectionExtensions.cs`) is
a provider swap, not a remodel. `Entities.cs` is the worked example; this
file explains why it's shaped that way.

## Keys & foreign keys (Rule 5)

Every FK is `NOT NULL` with an explicit `.OnDelete(...)` — same rule as
`sqlserver-dba` Rule 4, and it needs no translation: `DeleteBehavior.Restrict`
/ `.Cascade` / `.SetNull` map to `NO ACTION` / `CASCADE` / `SET NULL` on
SQLite *and* SQL Server identically (T-SQL has no `RESTRICT` keyword —
`sqlserver-dba`'s `NO ACTION` is the same RESTRICT-equivalent EF Core's
`Restrict` behavior already targets).

```csharp
builder.HasOne(o => o.Customer)
    .WithMany()
    .HasForeignKey(o => o.CustomerId)
    .OnDelete(DeleteBehavior.Restrict);
```

A nullable FK is the exception, not the default, and must say why
(`Entities.cs`, `Order.CouponId`):

```csharp
// nullable-fk: a coupon is genuinely optional; cleared if the coupon is removed.
public int? CouponId { get; set; }
public Coupon? Coupon { get; set; }
```

```csharp
builder.HasOne(o => o.Coupon)
    .WithMany()
    .HasForeignKey(o => o.CouponId)
    .OnDelete(DeleteBehavior.SetNull);
```

A reviewer who finds a nullable FK with no `// nullable-fk:` comment should
treat it as a defect — same standard as `sqlserver-dba`.

## Many-to-many: EF Core's implicit join table, untouched

A pure junction (no payload beyond the relationship itself) is **two
`List<T>` skip navigations and nothing else** — no join entity class, no
`DbSet`, no `UsingEntity`/`HasKey`/`ToTable`/`HasColumnName`. `Group`/
`Customer` (`Entities.cs`):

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

That's the entire mapping. EF Core's convention does the rest: a hidden join
entity `CustomerGroup`, with `NOT NULL`/`Cascade` FK properties `CustomersId`
and `GroupsId` (named after the two navigations) forming the composite
primary key. EF Core's own convention emits this directly, on SQLite and SQL
Server alike:

```sql
CREATE TABLE CustomerGroup (
  CustomersId INTEGER NOT NULL REFERENCES Customers (Id) ON DELETE CASCADE,
  GroupsId    INTEGER NOT NULL REFERENCES Groups    (Id) ON DELETE CASCADE,
  PRIMARY KEY (CustomersId, GroupsId)
);
```

identically on SQLite and SQL Server — no compound-key syntax, table name, or
column name differs between providers, and none of it is hand-written. The
moment a junction needs its own data beyond "these two things are linked" (a
role, a status, a `joined_at`), the implicit mapping can't express it —
there's no class to put the column on. Write a real join entity class
(`Membership`), give it a real `Id`, name its FK properties `CustomerId`/
`GroupId` (used verbatim, the normal FK rule), and configure it
with `UsingEntity<Membership>()`. Once there's a class, normal naming and
configuration rules resume — the "don't touch it" contract above only applies
to the truly implicit, payload-free case.

## Enums (Rule 6)

SQLite has no enum type. **Neither does SQL Server** — so unlike the
Postgres port (which gets a real `CREATE TYPE ... AS ENUM`), this is the same
shape on both ends: a C# `enum`, stored as its name via
`.HasConversion<string>()`, backed by a `CHECK` constraint that is the
authoritative list of valid values (`Entities.cs`, `Order`/`OrderStatus`):

```csharp
public enum OrderStatus { Pending, Paid, Shipped, Delivered, Cancelled }
```

```csharp
builder.Property(o => o.Status)
    .HasConversion<string>()
    .HasMaxLength(20);

builder.ToTable(t => t.HasCheckConstraint(
    "CK_Orders_Status",
    "Status in ('Pending','Paid','Shipped','Delivered','Cancelled')"));
```

The C# enum member names, the `HasConversion<string>()` output
(`Enum.ToString()`), and the `CHECK ... IN (...)` list must always be the
same set of strings — that invariant, not the storage type, is what "the enum
is correct" means. At cutover this `CHECK` constraint is generated verbatim
for SQL Server; nothing here changes.

## JSON as a document store (Rule 8)

Same shape as `sqlserver-dba` Rule 8: a relational spine (FKs, hot fields,
indexes are real columns) plus one JSON column for open-ended/document data.
`CustomerProfile` (`Entities.cs`) has a `Body` (owned type, mapped to JSON)
and a `Priority` column *lifted out of* that JSON and indexed:

```csharp
public class ProfileBody
{
    public string? Priority { get; set; } // "Low" | "Normal" | "High"
    public List<string> Tags { get; set; } = [];
}

public class CustomerProfile
{
    public int Id { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public ProfileBody Body { get; set; } = new();
    public string? Priority { get; private set; } // computed, see below
}
```

```csharp
builder.HasIndex(p => p.Priority).HasDatabaseName("IX_CustomerProfiles_Priority");

// EF Core 8/9+: map the owned type straight to a JSON column — defaults to
// the property name, "Body".
builder.OwnsOne(p => p.Body, b => b.ToJson());
```

`Priority` is a **STORED computed column extracted from `Body`** — the one
place the SQL genuinely differs by provider, so it's set in
`AppDbContext.OnModelCreating`, not in `CustomerProfileConfiguration`:

```csharp
var priorityFromBody = Database.IsSqlite()
    ? "json_extract(Body, '$.Priority')"
    : "JSON_VALUE(Body, '$.Priority')";

modelBuilder.Entity<CustomerProfile>()
    .Property(p => p.Priority)
    .HasComputedColumnSql(priorityFromBody, stored: true);
```

`Body` itself needs no provider branch: SQLite stores it as `TEXT`, SQL
Server as `nvarchar(max)` (or the native `json` type on SQL Server 2025+) —
both hold the same JSON text. Only the *extraction function* in the computed
column differs, and `Database.IsSqlite()`/`IsSqlServer()` isolate that to one
spot.

If `.ToJson()` isn't available (pre-EF Core 8, or a provider that doesn't
support owned-JSON mapping), fall back to a plain `string Body` property plus
a `System.Text.Json` serialize/deserialize pair in the entity or a converter
— the column shape (`TEXT`/`nvarchar(max)` holding a JSON string) is the
same either way.

## Generated / computed columns

A value that is *always* a deterministic function of other columns in the
same row belongs in the database as a `STORED`/`PERSISTED` computed column,
not recomputed in C# on every read. `OrderItem.LineCents` (`Entities.cs`):

```csharp
public long Quantity { get; set; }
public long UnitCents { get; set; }
public long LineCents { get; private set; } // computed, never assigned by the app
```

```csharp
builder.Property(oi => oi.LineCents)
    .HasComputedColumnSql("Quantity * UnitCents", stored: true);
```

`Quantity * UnitCents` is valid SQL on both engines and
`HasComputedColumnSql(..., stored: true)` emits
`GENERATED ALWAYS AS (...) STORED` on SQLite and `AS (...) PERSISTED` on SQL
Server — **no provider branch needed** here, unlike the JSON extraction
above. Use a provider branch only when the expression itself uses a
provider-specific function (as `json_extract` / `JSON_VALUE` does); plain
arithmetic, `CASE`, and string concatenation are portable as-is.

The private setter is the contract: nothing in C# ever assigns `LineCents` —
if it did, that value would be silently discarded on `SaveChanges` (SQLite)
or rejected (SQL Server, which forbids `INSERT`/`UPDATE` on `PERSISTED`
columns).

## Rule 9: no T-SQL function by default

`sqlserver-dba` Rule 7 (set-based business logic in T-SQL stored procedures
and functions) has no SQLite analogue at all — SQLite can't host either. SQL
Server *can* (stored
procedures, scalar/table-valued functions), but that doesn't mean you should
reach for one preemptively. Keep multi-row / multi-table business logic in
one C# repository or service method, wrapped in a transaction:

```csharp
public async Task ApplyCouponAsync(int orderId, int couponId)
{
    await using var tx = await _db.Database.BeginTransactionAsync();
    // ... multiple related reads/writes, all-or-nothing ...
    await _db.SaveChangesAsync();
    await tx.CommitAsync();
}
```

(For a single `SaveChanges()` call, EF Core already wraps it in a transaction
— an explicit `BeginTransactionAsync` is only needed when multiple
`SaveChanges()` calls, or raw SQL alongside tracked changes, must succeed or
fail together.)

If a piece of logic is performance-critical, needs to run set-based across
millions of rows, or must be callable from outside the app (reporting tools,
other services), it's a genuine candidate for a SQL Server stored
procedure/function *at cutover* — but don't write it as raw T-SQL today and
have it silently not exist on SQLite. Instead, mark the spot:

```csharp
// sql-candidate: bulk status transition — revisit as a stored proc if this
// becomes a hot path once SQL Server is the target.
```

`// sql-candidate: <reason>` is grep-able; the cutover checklist below
includes reviewing every one of these comments as a *decision point*, not an
obligation — most will stay exactly as C#.

## SQL Server cutover checklist

When SQLite stops fitting (`references/production.md` "outgrowing it"), or
SQLite was always meant as the dev-only stand-in for SQL Server:

1. **Flip the provider.** `ServiceCollectionExtensions.cs`'s `useSqlServer`
   branch already exists — set `Database:Provider = SqlServer` and supply the
   `AppDb` connection string for SQL Server. `EnableRetryOnFailure()` is
   already wired for transient-fault handling, alongside
   `AzureSqlAuthenticationInterceptor` for Azure AD auth — see "Azure AD
   authentication for the SQL Server connection" below.
2. **Regenerate migrations against an empty SQL Server database.** Don't
   reuse the SQLite migration history — `dotnet ef migrations add
   InitialCreate` against the SQL Server provider produces the same
   PascalCase schema directly — no naming convention to keep in sync.
3. **Enum `CHECK` constraints port unchanged** (Rule 6 above) — verify the
   generated SQL Server migration still has
   `CHECK (status IN ('Pending','Paid',...))` with the same strings.
4. **Drop any SQLite-only `decimal` string conversions** (`types.md`) — let
   `decimal` map to native `decimal(p,s)` on SQL Server.
5. **`json_extract` -> `JSON_VALUE`** happens automatically via
   `Database.IsSqlite()`/`IsSqlServer()` in `AppDbContext.OnModelCreating` —
   confirm the generated migration shows `JSON_VALUE(Body, '$.Priority')`.
6. **Review every `// sql-candidate:` comment** (Rule 9 above) — decide
   per-comment whether it becomes a stored procedure/function now that the
   target supports them, or stays as-is.
7. **Remove SQLite-only registrations** —
   `.AddInterceptors(new SqlitePragmaInterceptor())` and (if used)
   `.ReplaceService<IMigrationsSqlGenerator, StrictSqliteMigrationsSqlGenerator>()`
   only apply in the `useSqlServer == false` branch already; delete that
   branch entirely once SQLite dev support is no longer needed.
8. **Copy data, then verify FK integrity** on the SQL Server copy — the
   `NOT NULL` + `ON DELETE` shapes are identical, so a clean copy should pass
   without remediation. If it doesn't, the SQLite data violated a constraint
   that `foreign_keys=OFF` (Rule 3) let through — fix the data, not the
   constraint.

## Azure AD authentication for the SQL Server connection

Once `useSqlServer` is on (whether Azure SQL is "production" or a shared
dev/test database), the connection string is the *server and database name
only* — no `User Id`/`Password`, no `Authentication=...` keyword. Auth is a
bearer token, set per-connection by `AzureSqlAuthenticationInterceptor`
(`templates/AzureSqlAuthenticationInterceptor.cs`), an `Microsoft.Data.SqlClient`
analogue of `SqlitePragmaInterceptor`: it requests a
`https://database.windows.net/.default` token from a `TokenCredential` in
`ConnectionOpening`/`ConnectionOpeningAsync` and assigns
`SqlConnection.AccessToken` before the connection opens.

`ServiceCollectionExtensions.cs` picks *which* `TokenCredential` based on one
config value, `Azure:Credential`:

- **`"AzureCli"`** -> `AzureCliCredential` — for a developer running the app
  locally, authenticated via `az login`. Set this *only* in that developer's
  own `appsettings.Development.json` or `dotnet user-secrets` — never commit
  it as a shared default. `AzureCliCredential` reads the token straight from
  the CLI's cached login; it's the fast path Microsoft recommends for local
  dev specifically *because* `DefaultAzureCredential` is not — its chain
  probes `EnvironmentCredential`, `WorkloadIdentityCredential`,
  `ManagedIdentityCredential`, Visual Studio, etc. *before* falling through to
  Azure CLI, and the managed-identity probe in particular is slow when there's
  no managed identity to find (i.e. on a local machine).
- **unset (the default)** -> `DefaultAzureCredential` — every other
  environment: CI, a deployed Dev/Test slot, production. There, the first
  link in `DefaultAzureCredential`'s chain that applies (environment
  credentials in CI, managed identity when deployed to Azure) succeeds
  quickly, so the full-chain cost that makes it wrong for local dev is exactly
  what makes it right everywhere else.

Either way, grant the corresponding Azure AD principal (the developer's own
identity for `AzureCliCredential`, the app's managed identity/service
principal for `DefaultAzureCredential`) the appropriate database role
(`db_datareader`/`db_datawriter`, or a custom role) via `CREATE USER ...
FROM EXTERNAL PROVIDER` — the interceptor only gets you a valid token, not
permissions.
