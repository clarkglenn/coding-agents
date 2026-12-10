---
name: key-vault-secrets
description: "Read app secrets from Azure Key Vault at startup instead of writing them into config files or web.config at deploy. Removes secrets from the deploy pipeline. USE WHEN: key vault secrets, secrets in web.config, remove secrets from deploy pipeline, AddKeyVaultSecrets, KeyVaultSecrets section, certificate credential for Key Vault, on-prem app reading Key Vault."
---

# AddKeyVaultSecrets: fetch config from Azure Key Vault at startup

Apps need secrets at runtime but should not have them in the source tree or baked into the deployed config. `AddKeyVaultSecrets()` reads them from Azure Key Vault when the app starts, and adds them to configuration by name, so the rest of the app sees no difference.

## How to use it

Add a `KeyVaultSecrets` section to configuration. `AddBwotyContentMinimalApi` calls `AddKeyVaultSecrets()` first thing, so add all your configuration sources (appsettings, user secrets, environment variables) before calling it:

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.AddConfigFromJsonAndEnvironmentVariables(args); // and any extra sources, e.g. AddUserSecrets
builder.AddBwotyContentMinimalApi<RolesAndActions>([Role.Admin]); // fetches the Key Vault secrets
```

An app that needs the secrets earlier can call `builder.AddKeyVaultSecrets()` itself. The second call finds the keys already set and does nothing.

Namespace: `using Bwoty.Content.Framework.MinimalApi.KeyVault;`

## Configuration shape

Add a `KeyVaultSecrets` section to `appsettings.json` (or any config source):

```jsonc
"KeyVaultSecrets": {
  "Vault": "kv-content-preprd",  // default vault: a name (https://<name>.vault.azure.net/) or a full URI
  "Secrets": {
    // config key -> secret name in the default vault
    "TriggerService:hotelbedsSecret": "contentdatatrigger-service-test-hotelbedsSecret",
    // or "<vault name or URI>/<secret name>" to use a different vault
    "ThirdParty:ApiKey": "other-vault/third-party-api-key"
  }
}
```

Config keys work as nested paths: `"TriggerService:hotelbedsSecret"` becomes `configuration["TriggerService:hotelbedsSecret"]`.

The `Secrets` object is optional; if it's missing or empty, the method is a no-op.

## Skip rule: values already present are left alone

If a config key already has a non-empty value from any earlier source (json, user secrets, environment variables), that key is skipped and not fetched from Key Vault. This is how dev machines can override one secret locally via `user-secrets` or `appsettings.user.jsonc`, or point one secret at a different vault for testing.

## Credential: certificate or DefaultAzureCredential

The method looks for a certificate credential in the `AzureAd:ClientCredentials` section. If found, it uses that; otherwise it falls back to `DefaultAzureCredential` (for local dev with `az login`).

### With a certificate (Prod and Test)

Add this to `appsettings.json` or `appsettings.Prod.json`:

```jsonc
"AzureAd": {
  "TenantId": "<tenant-id>",
  "ClientId": "<app-registration-client-id>",
  "ClientCredentials": [
    {
      "SourceType": "StoreWithThumbprint",
      "CertificateStorePath": "LocalMachine/My",  // or "CurrentUser/My"
      "CertificateThumbprint": "<thumbprint>"
    }
  ]
}
```

This is the same shape that Microsoft.Identity.Web uses for Entra sign-in, so the same certificate works for both Key Vault and sign-in.

`CertificateStorePath` defaults to `LocalMachine/My` if omitted.

### With DefaultAzureCredential (local dev)

Just leave `AzureAd:ClientCredentials` out or empty. The method uses `az login` (on your dev machine) to acquire credentials.

### Override for local testing: client secret

If you're running the app locally as Prod or Test (for testing the Prod config, for example), you can use a client secret instead of the certificate:

```sh
dotnet user-secrets set "AzureAd:ClientCredentials:0:SourceType" "ClientSecret"
dotnet user-secrets set "AzureAd:ClientCredentials:0:ClientSecret" "<secret-value>"
```

Then Key Vault access uses `DefaultAzureCredential`, so the secrets are read as your own `az login` account, which needs Get on the vault.

## Azure access needed

Give the app registration (the `ClientId`) the right permissions on the vault.

**On an access-policy vault:**
```sh
az keyvault set-policy --name kv-content-preprd --spn <ClientId> --secret-permissions get
```

**On an RBAC vault:**
Assign the app registration the "Key Vault Secrets User" role. You can scope it to individual secrets if needed.

**On-premises app (IIS, Windows Service):** the app pool identity or service account needs Read permission on the certificate's private key:
- Open `certlm.msc` (Certificates for Local Computer)
- Find the certificate by thumbprint
- Right-click → Manage Private Keys
- Add the app pool account and grant it Read

## Rules and gotchas

- **Secrets are read by name only** (with `Get`; no `List` needed). The vault must exist and be accessible, and the secret must exist.
- **Missing or unreadable secret fails startup** with an error that names the config key, vault, and secret name.
- **Values are never logged.** The fetched config keys are logged at Information level, and the skipped keys at Debug level.
- **No reload.** Changes to secrets in Key Vault are not picked up while the app runs. Restart the app to get a rotated secret.
- **No-op if the section is missing.** If `KeyVaultSecrets` is not in any config source, or if `Secrets` is empty, the method returns without error and without trying to connect to Azure.

## Checklist

- [ ] All configuration sources are added before `AddBwotyContentMinimalApi<...>()`.
- [ ] `appsettings.json` has `KeyVaultSecrets:Vault` and `KeyVaultSecrets:Secrets` entries.
- [ ] In Prod/Test: `AzureAd:TenantId`, `AzureAd:ClientId`, and `AzureAd:ClientCredentials[0]` with certificate thumbprint are set.
- [ ] The app registration has Get permission on secrets in the vault (access policy or RBAC).
- [ ] On-prem: the app pool / service account has Read on the certificate's private key.
- [ ] The startup log lists the fetched config keys.
