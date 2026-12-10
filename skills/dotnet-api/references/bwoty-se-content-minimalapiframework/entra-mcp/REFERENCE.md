---
name: entra-mcp
description: "Add an MCP server (Model Context Protocol) to any ASP.NET Core app (with or without Bwoty.Content.Framework.MinimalApi) that users sign in to with Entra, using the Bwoty.Content.Mcp.Entra package (AddEntraMcp, MapEntraMcp). No OAuth proxy: Entra is named directly as the authorization server (RFC 9728), and each MCP client signs in its own way (Azure CLI, VS Code/Copilot CLI's own Entra sign-in, Postman PKCE, or a pasted token). Covers Program.cs, MCP tools, configuration, the app registration (access_as_user scope, pre-authorized client ids, Postman's redirect URI), Vite dev proxy, verifying with curl and troubleshooting sign-in. USE WHEN: add an MCP server, expose the app to Claude Code / VS Code / MCP clients, /mcp endpoint, MCP tools, MCP authentication or sign-in fails, AADSTS9010010, resource parameter rejected by Entra, oauth-protected-resource, 401 without resource_metadata."
---

# Entra-signed-in MCP server

The full reference is `src/Bwoty.Content.Mcp.Entra/README.md`. Read it before changing the package.
This skill is the checklist for adding an MCP server to an app.

## Steps

1. **Reference the package.** Use a `ProjectReference` when this repo is a submodule, otherwise a `PackageReference`:
   - **App on `Bwoty.Content.Framework.MinimalApi`:** `Bwoty.Content.Framework.MinimalApi.Mcp`
     (`src/Bwoty.Content.Framework.MinimalApi.Mcp/`). It brings in `Bwoty.Content.Mcp.Entra`.
   - **Any other ASP.NET Core app:** `Bwoty.Content.Mcp.Entra` (`src/Bwoty.Content.Mcp.Entra/`).
   - Both bring in `ModelContextProtocol.AspNetCore`, so don't add that package to the app too.
   - Add the project to the app's solution.
2. **Write the tools.** Use a `[McpServerToolType]` class with `[McpServerTool, Description("…")]` methods.
   - Take `ClaimsPrincipal user` as a parameter to get the signed-in user, and check roles or actions as usual.
   - Return records. Avoid nullable value types in parameters: some clients reject `["integer","null"]` schemas.
3. **Wire it up in `Program.cs`.** On `Bwoty.Content.Framework.MinimalApi`, one call does the auth, the anonymous
   paths and the MCP server (stateless HTTP):
   ```csharp
   builder.AddEntraMcpServer(options => options.ServerInstructions = Instructions)   // configureEntra: optional
       .WithTools<MyMcpTools>();
   // after the app is built, next to the other Map calls:
   app.MapEntraMcp();
   ```
   On any other ASP.NET Core app:
   ```csharp
   builder.Services.AddAuthentication().AddEntraMcp();   // instead of the MCP SDK's AddMcp(), same overloads
   builder.Services.AddMcpServer(options => options.ServerInstructions = Instructions)
       .WithHttpTransport(options => options.Stateless = true)
       .WithTools<MyMcpTools>();
   // after the app is built, next to the other Map calls (instead of MapMcp):
   app.MapEntraMcp();                                    // pass the scheme name if AddEntraMcp got a custom one
   ```
   Keep `Instructions` short:
   - What the server is for.
   - Which tool to call first.
   - How the tools fit together.

   Without the framework package, check two things in the app:
   - **A `Bearer` scheme validates the app's Entra access tokens.** The framework's default auth,
     `AddMicrosoftIdentityWebApi` or `AddJwtBearer` all provide one. The MCP scheme forwards to it.
   - **No middleware redirects `/mcp` to a sign-in page**, except a browser page load, which should still be sent to
     sign in first. Add `EntraMcpOptions.AnonymousPaths` to that middleware's allowed paths, and `options.Path` to its
     browser-sign-in paths. On the framework (`AddEntraMcpServer` already does this):
     ```csharp
     builder.Services.AddOptions<BlockUnauthenticatedMiddlewareOptions>()
         .PostConfigure<IOptionsMonitor<EntraMcpOptions>>((options, entra) =>
         {
             var entraOptions = entra.Get(McpAuthenticationDefaults.AuthenticationScheme);
             options.AllowedUnauthenticatedPaths.AddRange(entraOptions.AnonymousPaths);
             options.BrowserSignInPaths.Add(entraOptions.Path);
         });
     ```
4. **Configuration.**
   - `EntraMcpOptions` takes `TenantId` and `ClientId` from `AzureAd:TenantId` and `AzureAd:ClientId`. `Scope`
     defaults to `api://<ClientId>/access_as_user`, and `Path` (the MCP endpoint) to `/mcp`. Override any of them in
     `AddEntraMcp(options => …)`. A missing tenant or client id fails at startup with an `OptionsValidationException`.
   - Behind TLS offloading, the request scheme must be https: `"PublicScheme": "https"` on the framework,
     `UseForwardedHeaders()` otherwise.
5. **App registration.** These are changes for its owner, so hand them over as instructions or commands and don't
   make them yourself:
   - Expose the scope `access_as_user` on `api://<ClientId>`.
   - Pre-authorize (Expose an API → Authorized client applications) the client ids of MCP clients that sign in
     themselves, for the `access_as_user` scope:
     - Azure CLI (Claude Code, Codex): `04b07795-8ddb-461a-bbee-02f9e1bf7b46`
     - VS Code (also used by GitHub Copilot CLI): `aebc6443-996d-45c2-90f0-388ff96faa56`
   - Add a public-client (Mobile and desktop) redirect URI for Postman: `http://localhost/callback`.
   - See the package README for what each client needs and why.
6. **Client.** Nothing to configure for VS Code, Copilot CLI or Postman beyond the app registration above — they
   sign in through the metadata or their own OAuth flow. For Claude Code and Codex, the page a signed-in browser
   gets on the MCP endpoint has the exact `claude mcp add-json` / `config.toml` commands, which run
   `az account get-access-token` as a header helper.
7. **Dev proxy.** If the app has a Vite frontend, proxy these paths to the backend with `changeOrigin: false`:
   - `/mcp`
   - `/.well-known/oauth-protected-resource`

## Verify

Run the app, then:

```sh
curl -i -X POST http://localhost:<port>/mcp -H 'content-type: application/json' -d '{}'
curl http://localhost:<port>/.well-known/oauth-protected-resource/mcp
curl -i -H 'Accept: text/html' http://localhost:<port>/mcp
```

What to expect:
- **`POST /mcp`:** 401 with `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp"`.
- **Protected-resource metadata:** `resource` is `…/mcp`, and `authorization_servers` is
  `https://login.microsoftonline.com/<tenant>/v2.0` (Entra itself, not the app).
- **`GET /mcp` with `Accept: text/html`:** not signed in, the app's own sign-in redirect; signed in, the info page
  (tools, apps, and the per-client connect commands).

Then add the server in Claude Code (the info page has the exact command) and reconnect with `/mcp`.

## Troubleshooting

| Symptom | Cause |
|---|---|
| `/mcp` redirects to a sign-in page for an MCP client | `EntraMcpOptions.AnonymousPaths` isn't in the redirecting middleware's allowed paths (`BlockUnauthenticatedMiddlewareOptions.AllowedUnauthenticatedPaths` on the framework) |
| `GET /mcp` from a browser is not redirected to sign in first | `options.Path` isn't in the middleware's browser-sign-in paths (`BlockUnauthenticatedMiddlewareOptions.BrowserSignInPaths` on the framework) |
| 401 on `/mcp` with a valid token | No `Bearer` scheme, or it rejects the token (audience, issuer, tenant) |
| 403 on `/mcp` with a valid token | The token doesn't carry the `access_as_user` scope: an app-only (client credentials) token, or a browser session cookie, was sent instead of a delegated user token |
| Claude Code: "rejected the credential from its headersHelper" / 401 after reconnecting | The Azure CLI's sign-in ran out or is the wrong account: `az login` (or `AZURE_CONFIG_DIR=… az login` for a separate config dir) with the account used for the app, then **Reconnect** the server in `/mcp` |
| AADSTS65001 / AADSTS650057 | The client id isn't pre-authorized for `access_as_user` (Azure CLI or VS Code, see step 5), or the scope isn't exposed |
| AADSTS50011 (redirect URI mismatch) | Postman's redirect URI is missing from the app registration's public-client redirects, or doesn't match `http://localhost/callback` exactly |
| URLs are `http://` in Test/Prod | The request scheme isn't https behind the load balancer (`PublicScheme` / forwarded headers) |
| The URLs in the metadata use the backend port in dev | The Vite proxy entries are missing, or use `changeOrigin: true` |
