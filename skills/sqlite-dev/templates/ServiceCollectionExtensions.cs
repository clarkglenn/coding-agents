// DI registration — the provider swap that makes the SQL Server cutover
// (portability.md) a config change, not a rewrite. Both branches configure
// the SAME AppDbContext/Entities (Rule 1: PascalCase, EF Core's zero-config
// default), so migrations generated against either provider describe the
// same schema — no naming-convention package needed.
//
//   dotnet ef migrations add InitialCreate
//   dotnet ef database update
//
// Entity classes + IEntityTypeConfiguration (Entities.cs) are the schema
// source of truth; migrations are generated artifacts — never hand-edit an
// applied one, add a new one.

using Azure.Core;
using Azure.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace YourApp.Data;

public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddAppDatabase(this IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("AppDb")
            ?? throw new InvalidOperationException("Missing connection string 'AppDb'.");

        var useSqlServer = configuration.GetValue("Database:Provider", "Sqlite")
            .Equals("SqlServer", StringComparison.OrdinalIgnoreCase);

        return services.AddDbContext<AppDbContext>(options =>
        {
            if (useSqlServer)
            {
                // Production target (portability.md cutover checklist). Azure
                // AD auth via AzureSqlAuthenticationInterceptor — no secret in
                // the connection string.
                //
                // "Azure:Credential": "AzureCli" — set only in the developer's
                // local appsettings.Development.json / User Secrets — selects
                // AzureCliCredential (fast path for a local `az login`
                // session). Unset everywhere else falls back to
                // DefaultAzureCredential (CI, deployed dev/test, production).
                // See portability.md "Azure AD authentication for the SQL
                // Server connection".
                TokenCredential credential = configuration["Azure:Credential"] == "AzureCli"
                    ? new AzureCliCredential()
                    : new DefaultAzureCredential();

                options.UseSqlServer(connectionString, sql => sql.EnableRetryOnFailure())
                    .AddInterceptors(new AzureSqlAuthenticationInterceptor(credential));
            }
            else
            {
                // Local dev. Pragmas (Rule 3) via the interceptor — without it
                // foreign_keys defaults OFF and every OnDelete in Entities.cs
                // is silently inert.
                options.UseSqlite(connectionString)
                    .AddInterceptors(new SqlitePragmaInterceptor());

                // STRICT tables (Rule 4, optional hardening — references/efcore.md):
                //   options.ReplaceService<IMigrationsSqlGenerator, StrictSqliteMigrationsSqlGenerator>();

                // If SQLite is the *production* database for this workload
                // (references/production.md), use the production pragma set
                // instead: new SqlitePragmaInterceptor(extraPragmas: [...]).
            }
        });
    }
}

// Dev startup (Program.cs): apply migrations before the app accepts requests.
//
//   using var scope = app.Services.CreateScope();
//   await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
//
// In production, run `dotnet ef database update` (or an equivalent migration
// bundle) as a deploy step instead of at app startup — see
// references/production.md "Migrations" and portability.md's cutover
// checklist.
