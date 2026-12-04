# EF Core — injection, overposting, query filters

EF Core's LINQ surface is parameterized and safe by construction; almost
every EF-specific finding comes from one of three places where the
abstraction is deliberately punctured: raw SQL escapes, entities bound
directly from requests, and global query filters that *look* like an
authorization boundary but aren't guaranteed to be one.

## Raw SQL surfaces

`references/backend.md` §injection covers the core
`FromSqlRaw`/`FromSqlInterpolated` distinction. EF-specific variants of the
same rule:

- **`Set<T>().FromSqlRaw(...)`** for keyless/unmapped query types — same
  rule: interpolation into the SQL string is the vulnerability, not the
  `FromSqlRaw` call itself. `FromSqlRaw("EXEC dbo.SearchUsers @p0", term)` is
  fine; `FromSqlRaw($"EXEC dbo.SearchUsers '{term}'")` is not.
- **`ExecuteUpdate`/`ExecuteDelete` (EF Core 7+)** — the `SetPropertyCalls`
  lambda is translated to parameterized SQL by EF, same as any LINQ
  predicate:

  ```csharp
  // Safe — translated, parameterized
  await _db.Orders
      .Where(o => o.CustomerId == customerId)
      .ExecuteUpdateAsync(s => s.SetProperty(o => o.Status, "Cancelled"));
  ```

  This is **not** raw SQL and is not a §injection finding — don't flag the
  lambda body as if it were a string.
- **Stored procedure calls via `FromSqlRaw`/`FromSqlInterpolated`** —
  parameters map to the procedure's parameters the same way; the procedure
  itself is then `sqlserver-dba`'s concern (Rule 7: validated arguments,
  `THROW` on bad input) — a security review of the C# call site should
  confirm parameters are passed as parameters, and a review of the procedure
  itself (separate skill) confirms it doesn't concatenate *its own*
  arguments into further dynamic SQL.
- **`System.Linq.Dynamic.Core`** (`.Where("Name == @0", value)` with a
  *property path* built from user input, e.g. `.OrderBy(userSuppliedField)`)
  — the value side is parameterized, but a user-controlled *member name*
  lets the caller reference any property (including ones not meant to be
  filterable/sortable, or navigation properties that traverse to unrelated
  entities). Allowlist the set of permitted field names before passing them
  to a dynamic LINQ expression.

## Entities at the API boundary (overposting)

`references/backend.md` §mass-assignment is the general rule; the EF-Core
framing is about **change tracking**:

```csharp
// VULNERABLE — Update() marks every property of `order` as modified,
// including ones the client had no business sending (CustomerId, Status,
// TotalCents — whatever the entity has, the request body can set)
[HttpPut("orders/{id}")]
public async Task<IActionResult> UpdateOrder(int id, [FromBody] Order order)
{
    order.Id = id;
    _db.Orders.Update(order);
    await _db.SaveChangesAsync();
    return NoContent();
}
```

```csharp
// FIXED — load the tracked entity, copy only allowed fields from a DTO
[HttpPut("orders/{id}")]
public async Task<IActionResult> UpdateOrder(int id, [FromBody] UpdateOrderRequest req)
{
    var order = await _db.Orders
        .FirstOrDefaultAsync(o => o.Id == id && o.CustomerId == User.GetUserId());
    if (order is null) return NotFound();

    order.ShippingAddress = req.ShippingAddress; // only the allowed field
    await _db.SaveChangesAsync();
    return NoContent();
}
```

- **`Attach` + `Entry(entity).Property(x => x.Foo).IsModified = true`** for
  a specific property is the "I really do need to update from a detached
  entity" pattern — it's an explicit per-property allowlist and is fine.
  `Update(entity)` (marks the whole graph modified) on a request-bound
  entity is the smell.
- **Navigation properties on a bound entity** — `[FromBody] Order order`
  where `order.Customer` is also bound from the request body can let EF Core
  insert/update a *related* entity (`Customer`) the client supplied, not
  just the `Order`. `[JsonIgnore]` on navigation properties of any type used
  as a request DTO, or (better) don't use entities as request DTOs at all.

## Global query filters as a (non-)authorization mechanism

`HasQueryFilter` (commonly used for soft-delete `IsDeleted == false` or
multi-tenant `TenantId == _currentTenant`) silently applies to every LINQ
query against that entity — including ones written long after the filter
was added, which is exactly why it's tempting to treat it as "automatic"
tenant isolation.

- **`IgnoreQueryFilters()`** removes *all* query filters on that query,
  including the tenant one if soft-delete and tenant-scoping share an
  entity. A query that needs to see soft-deleted rows for *its own tenant*
  but calls `IgnoreQueryFilters()` has also disabled tenant isolation for
  that query — re-apply the tenant predicate explicitly if filters are
  bypassed for any reason.
- **The filter's tenant value must be re-evaluated per `DbContext`
  instance/request**, typically via a scoped "current tenant" service
  injected into `OnModelCreating`'s filter expression
  (`_db.Set<Order>().HasQueryFilter(o => o.TenantId ==
  _tenantProvider.TenantId)`, where `_tenantProvider` is scoped). If the
  tenant id is captured once at startup (a singleton, or a static), every
  request shares one tenant's filter — this is a Critical cross-tenant
  data leak, not a Low.
- **A query filter is defense-in-depth, not the only check.** Treat it the
  same as a database `CHECK` constraint: valuable, but the explicit
  `WHERE`/ownership check in §authz-idor (`backend.md`) is the primary
  control, especially for writes (`HasQueryFilter` applies to queries; it
  does not stop `_db.Orders.Add(new Order { TenantId = otherTenantId, ... })`
  from inserting into another tenant).

## Connection strings & runtime configuration

If any part of a connection string (database name, `Initial Catalog`,
`Application Name`) is built from request/tenant data
(`Database.SetConnectionString` or a `DbContextOptionsBuilder` configured
per-request for multi-tenant database-per-tenant architectures), treat that
construction the same as SQL injection: validate the tenant identifier
against a known set (e.g. looked up from the authenticated principal's
claims, not echoed from a request parameter) before it becomes part of a
connection string — a crafted tenant value with `;`-separated connection
string keywords could alter the connection (e.g. point `Initial Catalog` at
a different database, or inject `Integrated Security=true`).

## Quick triage table

| You see | Check |
|---|---|
| `FromSqlRaw`/`FromSqlInterpolated` | Interpolated into the SQL string, or passed as parameters? |
| `ExecuteUpdate`/`ExecuteDelete` with `SetProperty` | Translated LINQ — not a raw-SQL finding |
| `.OrderBy(field)`/`.Where(expr)` with a user-supplied field/property name | Allowlisted against permitted fields? |
| `[FromBody]` parameter typed as an EF entity, then `.Update(entity)` | §mass-assignment — DTO + explicit field copy instead |
| Navigation property on a request-bound entity | Could it let the client insert/modify a related entity? |
| `HasQueryFilter` for tenant/soft-delete | Tenant value re-evaluated per request (scoped), not captured once? |
| `IgnoreQueryFilters()` | Does it also disable tenant isolation, not just soft-delete? |
| Connection string built from request/tenant data | Tenant id from claims + allowlist, not raw request value |
