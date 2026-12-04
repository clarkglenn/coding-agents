# SQLite *in* Production with EF Core

The default assumption of this skill is SQL Server in production. But SQLite
can be a perfectly good production database — for the right workload, with
the discipline below. This section is how to make that possible. It is not
permission to skip the analysis; it is the analysis.

## When SQLite-in-prod is appropriate

All of these should be true:

- **Single node.** One application process (or a small set on one box)
  owning one database file on a real, persistent, fsync-honoring disk —
  not a network filesystem, not an ephemeral container layer.
- **Read-heavy or modest write volume.** WAL gives unlimited concurrent
  readers but exactly **one writer at a time**. Hundreds of
  reads/sec/concurrent: fine. Sustained, highly-concurrent independent
  writers: that is what SQL Server is for.
- **Writes are short.** A writer holds a global lock for the duration of
  its transaction. Long-running write transactions stall every other
  writer. Keep `SaveChanges()` calls — and any explicit
  `BeginTransactionAsync` — milliseconds, not seconds.
- **Operational simplicity is a feature.** No DB server to run, patch, or
  scale; the database is a file you can copy. For edge/embedded/internal
  tools/single-tenant SaaS this is a genuine advantage.

If any is false, SQLite is the dev database and SQL Server is production —
follow `references/portability.md` and stop here.

## Production connection settings

The dev pragma block (Rule 3) plus server tuning, via the same
`SqlitePragmaInterceptor` with `extraPragmas`:

```csharp
options.UseSqlite(connectionString)
       .AddInterceptors(new SqlitePragmaInterceptor(extraPragmas: [
           "PRAGMA wal_autocheckpoint = 1000;", // pages; keep the WAL bounded
           "PRAGMA cache_size = -65536;",       // ~64 MB page cache (negative = KiB)
           "PRAGMA mmap_size = 268435456;",     // 256 MB memory-mapped I/O
           "PRAGMA temp_store = MEMORY;",
       ]));
```

The four mandatory pragmas (`journal_mode=WAL`, `foreign_keys=ON`,
`busy_timeout=5000`, `synchronous=NORMAL`) still apply unconditionally —
`extraPragmas` only adds to them, never replaces them.

`synchronous = NORMAL` under WAL loses *no committed transaction* on an app
crash; it can lose the last commit only on an OS/power loss without a working
fsync. If that is unacceptable, add `"PRAGMA synchronous = FULL;"` to
`extraPragmas` and accept the write cost — decide deliberately and comment
it.

## Concurrency model

`references/efcore.md` already covers this: a scoped `AppDbContext` per
request, each with its own `SqliteConnection`, is correct in production too
— there is **no single-writer-`Database`-instance pattern to build**, unlike
the Bun/Drizzle version of this skill. WAL serializes writers at the file
level; `busy_timeout=5000` makes a writer that finds the file locked wait
instead of throwing.

For a write-heavy path where even that contention is too much, the advanced
option is a raw-ADO `BEGIN IMMEDIATE` (acquires the write lock up front, so
contention fails fast instead of failing *mid-transaction* with
`SQLITE_BUSY`):

```csharp
var connection = (SqliteConnection)dbContext.Database.GetDbConnection();
await connection.OpenAsync();
await using var command = connection.CreateCommand();
command.CommandText = "BEGIN IMMEDIATE;";
await command.ExecuteNonQueryAsync();
// ... dbContext writes + SaveChangesAsync ...
// COMMIT via dbContext.Database.CommitTransactionAsync(), or a raw COMMIT
// if no EF transaction was started.
```

EF Core's `BeginTransactionAsync()` does not expose `IMMEDIATE` directly —
this is a deliberate escape hatch for one hot path, not a default. Reach for
it only after `busy_timeout` plus short transactions have proven
insufficient, and comment why.

Reads need none of this — under WAL they never block and are never blocked by
the writer.

## Durability & backups

A single file is a single point of failure. Pick one:

- **Litestream** (recommended for single node): streams the WAL
  continuously to S3-compatible storage; point-in-time restore, near-zero
  RPO, no app changes. This is the standard answer for SQLite-in-prod and is
  unaffected by which driver/ORM writes the file.
- **LiteFS** (Fly.io): a FUSE filesystem giving replicated SQLite with read
  replicas and failover. Use when you need HA/read-scale and accept its
  single-writer/primary model.
- **Snapshot backups** as a baseline regardless. `VACUUM INTO` produces a
  consistent copy without blocking readers; run it via the same raw-ADO
  pattern as above:

```csharp
var connection = (SqliteConnection)dbContext.Database.GetDbConnection();
await connection.OpenAsync();
await using var command = connection.CreateCommand();
command.CommandText = "VACUUM INTO $path;";
command.Parameters.AddWithValue("$path", $"/backups/app-{timestamp}.db");
await command.ExecuteNonQueryAsync();
```

Plain file-copy of a live WAL database is **not** a valid backup. Test
restores — an untested backup is a hope, not a backup.

## Operational notes

- **WAL checkpointing:** `wal_autocheckpoint` (above) keeps the `-wal` file
  bounded; run a periodic `PRAGMA wal_checkpoint(TRUNCATE);` (same raw-ADO
  pattern) in a low-traffic window if it still grows under sustained writes.
- **Disk:** local SSD/NVMe. Networked/`NFS` filesystems break SQLite's
  locking — data corruption, not just slowness. Containers must mount a real
  persistent volume; the writable container layer is not durable.
- **Migrations:** apply at deploy, not per-request —
  `dbContext.Database.MigrateAsync()` as a deploy step (or
  `dotnet ef database update`), not in `Program.cs` startup for a
  multi-instance deployment. For SQLite, EF Core's table-rebuild strategy for
  many `ALTER`s (`references/efcore.md`) takes the write lock for the
  rebuild — schedule it and expect brief write unavailability.
- **STRICT tables** (if used, `references/efcore.md`) still apply in prod;
  they are the cheapest protection against affinity bugs from anything that
  writes to the file outside EF Core.
- **No network exposure.** SQLite is in-process; there is nothing to bind,
  authenticate, or firewall. That is part of why it's simple — keep it that
  way.

## Outgrowing it

The triggers to migrate to SQL Server: write contention you can't shrink
(persistent `SQLITE_BUSY` despite short transactions and `busy_timeout`), a
need for multiple writer nodes, or analytical/concurrent workloads the single
writer can't serve. Because the model followed `references/portability.md`,
that migration is the cutover checklist there — which is exactly why you keep
these conventions even when SQLite *is* production.
