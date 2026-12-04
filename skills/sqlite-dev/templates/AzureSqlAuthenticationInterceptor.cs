// Azure AD (Entra ID) authentication for the SQL Server connection — sets
// SqlConnection.AccessToken from a TokenCredential on every connection open, so
// the "AppDb" connection string for Azure SQL carries no secret: no
// `Authentication=...`, no `User Id`/`Password`.
//
//   options.UseSqlServer(connectionString, sql => sql.EnableRetryOnFailure())
//          .AddInterceptors(new AzureSqlAuthenticationInterceptor(credential));
//
// Credential selection (ServiceCollectionExtensions.cs, portability.md):
//   - AzureCliCredential — a developer running the app locally, authenticated
//     via `az login`. Bypasses DefaultAzureCredential's full fallback chain,
//     which probes managed identity / environment / Visual Studio credentials
//     first and is noticeably slow on a local machine.
//   - DefaultAzureCredential — every other case (CI, a deployed dev/test
//     environment, production). Its chain finds managed identity or
//     environment credentials directly there.
//
// Both are TokenCredential, so the interceptor itself doesn't care which one
// it was given — `dotnet add package Azure.Identity`.

using System.Data.Common;
using Azure.Core;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace YourApp.Data;

public sealed class AzureSqlAuthenticationInterceptor(TokenCredential credential) : DbConnectionInterceptor
{
    // https://database.windows.net/.default — the resource scope for Azure SQL
    // / Azure Synapse, regardless of the specific server/database.
    private static readonly TokenRequestContext TokenRequest = new(["https://database.windows.net/.default"]);

    public override InterceptionResult ConnectionOpening(
        DbConnection connection, ConnectionEventData eventData, InterceptionResult result)
    {
        if (connection is SqlConnection sqlConnection)
        {
            sqlConnection.AccessToken = credential.GetToken(TokenRequest, cancellationToken: default).Token;
        }

        return result;
    }

    public override async ValueTask<InterceptionResult> ConnectionOpeningAsync(
        DbConnection connection,
        ConnectionEventData eventData,
        InterceptionResult result,
        CancellationToken cancellationToken = default)
    {
        if (connection is SqlConnection sqlConnection)
        {
            var token = await credential.GetTokenAsync(TokenRequest, cancellationToken);
            sqlConnection.AccessToken = token.Token;
        }

        return result;
    }
}
