# Provider, DbContext & Migrations

## Provider: `Microsoft.EntityFrameworkCore.Sqlite`

```
dotnet add package Microsoft.EntityFrameworkCore.Sqlite
dotnet add package Microsoft.EntityFrameworkCore.Design   # for `dotnet ef`
```

No naming-convention package — Rule 1's PascalCase is EF Core's zero-config
default on this provider too.

This wraps `Microsoft.Data.Sqlite`, a managed ADO.NET driver — no native
compile step. Use it for dev:

```csharp
options.UseSqlite(connectionString);
```

If production is also SQLite (`references/production.md`), it's the same
package with a different connection string and the production pragma set —
not a different driver. Avoid an async/HTTP SQLite driver (libSQL remote,
Turso, D1) unless that *is* the production target; those change transaction
semantics and defeat the SQL-Server-portability goal.

## DbContext lifetime & the SQLite concurrency model

SQLite permits exactly one writer at a time against a file — but unlike the
Bun/Drizzle world, that does **not** mean "open one shared connection for the
whole process." `AddDbContext<AppDbContext>` registers a *scoped* lifetime by
default: each request/operation gets its own `AppDbContext`, each with its
own `SqliteConnection`. That is correct and normal.

What makes it safe:

- **WAL** (Rule 3) gives unlimited concurrent readers regardless of how many
  connections are open.
- **`busy_timeout`** (Rule 3) means a writer that finds the database locked
  waits up to 5s instead of throwing `SQLITE_BUSY` immediately — SQLite
  serializes writers *at the file level*, transparently to EF Core.
- A pool of *writer* connections is therefore not the failure mode to guard
  against here the way it was for `bun:sqlite`'s single shared `Database` —
  there is no shared object to accidentally duplicate. The signal to watch
  for is a write-heavy hot path that routinely exceeds `busy_timeout`; that
  means shortening transactions or reconsidering whether SQLite is still the
  right *production* choice (`references/production.md`), not adding a
  writer pool.

If something genuinely needs every write serialized through one place (a
background importer, say), that's an ordinary scoped/singleton service design
question — not a SQLite-specific pattern.

## The mandatory pragma block (Rule 3)

`Microsoft.Data.Sqlite` connection strings support exactly one of the four
mandatory pragmas natively: `Foreign Keys=True`
(`SqliteConnectionStringBuilder.ForeignKeys`). The other three —
`journal_mode`, `busy_timeout`, `synchronous` — have no connection-string
equivalent and must be issued as `PRAGMA` statements after every connection
opens. `templates/SqlitePragmaInterceptor.cs` does this via
`DbConnectionInterceptor.ConnectionOpened` / `ConnectionOpenedAsync`:

```csharp
options.UseSqlite(connectionString)
       .AddInterceptors(new SqlitePragmaInterceptor());
```

```csharp
"PRAGMA journal_mode = WAL;",     // concurrent readers + one writer
"PRAGMA foreign_keys = ON;",      // OFF BY DEFAULT — without this, no FK enforcement
"PRAGMA busy_timeout = 5000;",    // wait 5s for the write lock instead of throwing
"PRAGMA synchronous = NORMAL;",   // safe + fast under WAL (FULL is overkill here)
```

`foreign_keys = ON` is the line everyone forgets — and the interceptor is
what makes it apply to *every* connection EF Core opens, not just the first.
Without it, every `.OnDelete(DeleteBehavior.Cascade | Restrict | SetNull)` in
`Entities.cs` is inert and the database silently accepts orphan rows. Treat
an `AddAppDatabase` without `.AddInterceptors(new SqlitePragmaInterceptor())`
as a bug report.

`journal_mode = WAL` persists in the database file itself; the other three
are per-connection and must be re-issued on every open — exactly what the
interceptor does.

## STRICT tables (recommended, not mandatory)

Plain SQLite tables have *type affinity*: a `TEXT` column will quietly store
the integer `42`. Declaring a table `STRICT` (SQLite >= 3.37) makes the
engine reject a wrong-typed value the way SQL Server would.

In the Drizzle/TS version of this skill, STRICT was the *only* DB-level type
guarantee — TypeScript's types vanish at the SQL boundary. Here, they mostly
don't: EF Core's strongly-typed model (`int`, `bool`, `DateTime`,
`OrderStatus` via `HasConversion<string>()`) plus nullable reference types
already reject most affinity bugs before a query is sent. STRICT becomes
**defense-in-depth** against anything that writes to the file outside EF — a
hand-run `sqlite3` shell, a script, a different service.

EF Core's migration generator does not emit `STRICT`. To add it, replace the
SQLite migrations SQL generator with one that appends `STRICT` to every
generated `CREATE TABLE` (sketch — check `SqliteMigrationsSqlGenerator` in
the installed EF Core version for the exact `Generate(CreateTableOperation,
...)` signature, it has shifted slightly across releases):

```csharp
public class StrictSqliteMigrationsSqlGenerator(
    MigrationsSqlGeneratorDependencies dependencies,
    IRelationalAnnotationProvider annotations)
    : SqliteMigrationsSqlGenerator(dependencies, annotations)
{
    protected override void Generate(
        CreateTableOperation operation, IModel? model, MigrationCommandListBuilder builder, bool terminate = true)
    {
        base.Generate(operation, model, builder, terminate: false);
        builder.AppendLine(" STRICT");
        if (terminate)
        {
            builder.AppendLine(Dependencies.SqlGenerationHelper.StatementTerminator);
            builder.EndCommand();
        }
    }
}
```

```csharp
options.ReplaceService<IMigrationsSqlGenerator, StrictSqliteMigrationsSqlGenerator>();
```

If this is more ceremony than the project wants, skip it — leave a one-line
comment (`// no STRICT tables: EF Core's typed model is the enforcement
here`) and move on. It's a recommendation with a documented opt-out, not
Rule 3's "treat its absence as a bug."

## Migrations with `dotnet ef`

- Entity classes + `IEntityTypeConfiguration<T>` (`Entities.cs`) are the
  schema source of truth. Never hand-write DDL as the source — migrations
  are generated artifacts.
- `dotnet ef migrations add <Name>` — diffs the model against the last
  migration snapshot, writes a new migration to `Migrations/`.
- Review the generated `Up()`. For SQLite, EF Core's migrator uses a
  table-rebuild strategy for many `ALTER`s (create new, copy, drop, rename)
  because SQLite's `ALTER TABLE` is limited — the same constraint
  drizzle-kit had. Confirm the rebuild preserves data, computed columns, and
  (if used) `STRICT`.
- Apply at application startup with `dbContext.Database.MigrateAsync()` in
  dev (`ServiceCollectionExtensions.cs` shows the call site), or
  `dotnet ef database update` / a migration bundle in CI or as a deploy step
  (`references/production.md`).
- Commit `Migrations/` to the repo. Migrations are history; never edit an
  applied one — add a new one.
- If `AppDbContext`'s constructor needs services the `dotnet ef` tooling
  can't provide (e.g. it's normally resolved from a host's DI container), add
  an `IDesignTimeDbContextFactory<AppDbContext>` that builds a minimal
  `DbContextOptions` for tooling use only.

## When to deviate

- Tests may open `:memory:` or a temp-file SQLite database and skip WAL
  (`journal_mode=WAL` is meaningless for `:memory:`) — still register
  `foreign_keys=ON` via the interceptor or
  `SqliteConnectionStringBuilder.ForeignKeys`. That is the only sanctioned
  pragma deviation.
- A read-only reporting/analytics connection that never writes can skip the
  interceptor's `busy_timeout`/`synchronous` tuning — but `foreign_keys=ON`
  is still free and still worth setting for query-planner correctness on
  FK-aware joins.
