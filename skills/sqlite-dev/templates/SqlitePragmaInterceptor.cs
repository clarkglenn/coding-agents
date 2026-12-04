// The mandatory pragma block (Rule 3), applied to every SQLite connection via
// a DbConnectionInterceptor. Microsoft.Data.Sqlite connection strings only
// support `Foreign Keys=True` — WAL/busy_timeout/synchronous must be issued as
// PRAGMA statements after open, on EVERY connection (a connection does not
// inherit another's pragmas).
//
//   options.UseSqlite(connectionString)
//          .AddInterceptors(new SqlitePragmaInterceptor());
//
// Production tuning (references/production.md) passes extra pragmas:
//
//   new SqlitePragmaInterceptor(extraPragmas: [
//       "PRAGMA wal_autocheckpoint = 1000;",
//       "PRAGMA cache_size = -65536;",
//       "PRAGMA mmap_size = 268435456;",
//       "PRAGMA temp_store = MEMORY;",
//   ])
//
// Tests opening `:memory:` or a temp-file database (references/efcore.md "when
// to deviate") should still pass `foreign_keys=ON` — it is the only mandatory
// pragma that is meaningful there.

using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace YourApp.Data;

public sealed class SqlitePragmaInterceptor(IReadOnlyList<string>? extraPragmas = null) : DbConnectionInterceptor
{
    // journal_mode persists in the database file; the other three (and any
    // extras) are per-connection and must be re-issued on every open.
    private static readonly string[] MandatoryPragmas =
    [
        "PRAGMA journal_mode = WAL;",
        "PRAGMA foreign_keys = ON;",   // OFF by default — without this, every
                                        // OnDelete behavior configured in
                                        // Entities.cs is silently inert.
        "PRAGMA busy_timeout = 5000;",
        "PRAGMA synchronous = NORMAL;",
    ];

    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
    {
        foreach (var pragma in AllPragmas())
        {
            using var command = connection.CreateCommand();
            command.CommandText = pragma;
            command.ExecuteNonQuery();
        }
    }

    public override async Task ConnectionOpenedAsync(
        DbConnection connection, ConnectionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        foreach (var pragma in AllPragmas())
        {
            using var command = connection.CreateCommand();
            command.CommandText = pragma;
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }

    private IEnumerable<string> AllPragmas() => MandatoryPragmas.Concat(extraPragmas ?? []);
}
