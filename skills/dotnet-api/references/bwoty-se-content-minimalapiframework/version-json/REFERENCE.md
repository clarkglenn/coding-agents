---
name: version-json
description: "Stamp build and git information into a version.json file at build time, so a running app can show which version, build, commit and release it is. Covers the file format, deriving the version from the build number, writing it in a CI pipeline (Azure DevOps, GitHub Actions), where to put it, local defaults, and how Bwoty.Content.Framework.MinimalApi loads and exposes it (IVersionInfoProvider, /serviceInfo/version, OpenTelemetry service.version), and how to display the version number in a UI as a link to the build. USE WHEN: add version.json, show version/build/commit in the app, version info in the UI, display the version number in the header, link the version to the build, stamp build number, which version is deployed, /serviceInfo/version is empty or shows placeholders, VersionInfo, IVersionInfoProvider."
---

# version.json: build and version info for a running app

A deployed app should be able to say exactly what it is: version, build, commit, branch and when each happened.
The pipeline knows all of that; the app doesn't. `version.json` is the hand-off: the pipeline writes it into the
build output, and the app reads it at startup.

## What it does

- **Pipeline:** after publishing, writes `version.json` next to the app's main assembly.
- **App:** at startup, reads it and exposes it as an `IVersionInfo` (the version plus build, git and release info).
- **Result:** the app can log it, show it in the UI, return it from an endpoint and tag telemetry with it.
  "Which commit is running in Test?" becomes something you can look up instead of guess.

Nothing in the file is secret, and it has to stay that way: treat it as public (see `/serviceInfo/version` below).

## File format

All fields are optional strings. Dates are ISO 8601 (`2026-10-06T09:41:00+02:00`). Property names are
case-insensitive when loaded, but use PascalCase to match the `Version` section in appsettings.

```json
{
  "Version": "2026.10.06.3",
  "EnvName": "test",
  "Build": {
    "Number": "20261006.3",
    "Url": "https://dev.azure.com/<org>/<project>/_build/results?buildId=12345",
    "Date": "2026-10-06T07:41:12.0000000Z"
  },
  "Git": {
    "Commit": "a4001ff3c2b1...",
    "CommitUrl": "https://dev.azure.com/<org>/<project>/_git/<repo>/commit/a4001ff3c2b1...",
    "Url": "https://dev.azure.com/<org>/<project>/_git/<repo>",
    "Branch": "test/my-feature",
    "Tree": "",
    "Date": "2026-10-06T09:39:58+02:00"
  },
  "Release": {
    "Number": "Release-42",
    "Url": "https://...",
    "Date": "2026-10-06T08:02:00Z"
  }
}
```

| Field | Meaning | Who knows it |
|---|---|---|
| `Version` | Human-readable version. Keep it equal to the assembly version. | build |
| `EnvName` | Environment name. Usually leave it out: one build is deployed to several environments. | deploy |
| `Build.Number` / `Url` / `Date` | CI run that produced the artifact, and when it ran | build |
| `Git.Commit` / `CommitUrl` / `Url` / `Branch` | Source the artifact was built from | build |
| `Git.Date` | Commit date (committer date) | build |
| `Release.Number` / `Url` / `Date` | Deployment that put it on this server | deploy |

## Where to put it

In the **root of the publish output**, next to the app's main `.dll`. That is `AppContext.BaseDirectory` at runtime,
and that's where it's loaded from.

- Not in the source tree, and don't commit it. Add `version.json` to `.gitignore` if you ever write it locally.
- Not in `wwwroot`, unless you deliberately also want static hosting to serve it.
- Write it **after** `dotnet publish` and **before** the artifact is zipped or the container image is built,
  so it travels with the artifact.
- `Release` is only known at deploy time. Either skip it, or have the deploy step patch the deployed file (example below).

## Writing it in the pipeline

### Azure DevOps (pwsh step, after `dotnet publish`)

```yaml
- pwsh: |
    $commit = '$(Build.SourceVersion)'
    $repoUrl = '$(Build.Repository.Uri)'
    $versionInfo = [ordered]@{
      Version = '$(appVersion)'   # same value you stamp into AssemblyVersion
      Build = [ordered]@{
        Number = '$(Build.BuildNumber)'
        Url = '$(System.CollectionUri)$(System.TeamProject)/_build/results?buildId=$(Build.BuildId)'
        Date = (Get-Date).ToUniversalTime().ToString('o')
      }
      Git = [ordered]@{
        Commit = $commit
        CommitUrl = "$repoUrl/commit/$commit"
        Url = $repoUrl
        Branch = '$(Build.SourceBranch)' -replace '^refs/heads/', ''  # SourceBranchName drops "test/" from "test/x"
        Date = git -C '$(Build.SourcesDirectory)' log -1 --format=%cI $commit
      }
    }
    $path = '$(publishDirectory)/version.json'
    $versionInfo | ConvertTo-Json | Set-Content $path
    Get-Content $path   # visible in the build log
  displayName: 'Write version.json'
```

Notes:
- `Build.SourceVersion` is the full SHA; shorten it in the UI, not in the file.
- `git log` works in a shallow checkout (`fetchDepth: 1`) because the built commit is always fetched.
  With multiple `checkout:` steps, point `git -C` at the repo folder of the app being built, not `Build.SourcesDirectory`.
- `ConvertTo-Json` defaults to depth 2, which is exactly enough here. Add `-Depth 5` if you nest deeper.
- To keep `Version` equal to the assembly version, compute it once, stamp it, and pass it on with
  `Write-Host "##vso[task.setvariable variable=appVersion]$version"`. For SDK-style projects without a shared
  AssemblyInfo, `dotnet publish -p:Version=$version` stamps it directly.
- With the default Azure DevOps build number format (`$(Date:yyyyMMdd)$(Rev:.r)`, e.g. `20261015.1`), derive the
  version from it, with a fallback for custom build numbers. Run this before `dotnet publish`:

  ```yaml
  - pwsh: |
      $version = '$(Build.BuildNumber)' -replace '^(\d{4})(\d{2})(\d{2})\.(\d+)$', '$1.$2.$3.$4'   # 2026.10.15.1
      if ($version -notmatch '^\d+\.\d+\.\d+\.\d+$') { $version = Get-Date -Format 'yyyy.MM.dd.HHmm' }
      Write-Host "##vso[task.setvariable variable=appVersion]$version"
    displayName: 'Compute app version'
  ```

  Show the version from `version.json` in the UI, not `Assembly.GetName().Version`: an assembly version drops leading
  zeros (`2026.10.6.1` vs `2026.10.06.1`), so the two strings differ even when the numbers match.

### Azure DevOps: stamping Release in the deploy job

```yaml
- pwsh: |
    $path = '$(websitePhysicalPath)/version.json'
    $v = Get-Content $path -Raw | ConvertFrom-Json
    $v | Add-Member -Force Release ([ordered]@{
      Number = '$(Build.BuildNumber)-$(Environment.Name)'
      Url = '$(System.CollectionUri)$(System.TeamProject)/_build/results?buildId=$(Build.BuildId)'
      Date = (Get-Date).ToUniversalTime().ToString('o')
    })
    $v | ConvertTo-Json -Depth 5 | Set-Content $path
  displayName: 'Stamp release into version.json'
```

### GitHub Actions

```yaml
- name: Write version.json
  shell: pwsh
  run: |
    $repoUrl = "${{ github.server_url }}/${{ github.repository }}"
    [ordered]@{
      Version = "${{ env.APP_VERSION }}"
      Build = [ordered]@{
        Number = "${{ github.run_number }}"
        Url = "$repoUrl/actions/runs/${{ github.run_id }}"
        Date = (Get-Date).ToUniversalTime().ToString('o')
      }
      Git = [ordered]@{
        Commit = "${{ github.sha }}"
        CommitUrl = "$repoUrl/commit/${{ github.sha }}"
        Url = $repoUrl
        Branch = "${{ github.ref_name }}"
        Date = git log -1 --format=%cI ${{ github.sha }}
      }
    } | ConvertTo-Json | Set-Content ./publish/version.json
```

### Docker

Write the file in the build stage after `dotnet publish -o /app`, or pass the values as build args and write it
there. It must end up in the image's app directory (the `WORKDIR` holding the dll).

## Local defaults

Locally there's no `version.json`. Put defaults in the `Version` section of `appsettings.json(c)`, with the same
shape. The file overrides them field by field, so anything the pipeline doesn't write keeps its default.

```jsonc
"Version": {
  // Defaults for local runs. Deploys override these with version.json, written by the pipeline.
  "Version": "dev",
  "Build": { "Number": "local", "Url": "", "Date": "" },
  "EnvName": "local-dev",
  "Git": { "Commit": "", "CommitUrl": "", "Url": "https://<your repo url>", "Branch": "", "Date": "" }
}
```

Use honest placeholders. Copied example values (a fake build number, another repo's URL) end up on screen and confuse people.

## How it ties in with Bwoty.Content.Framework.MinimalApi

`AddBwotyContentMinimalApi(...)` calls `builder.AddVersionInfoFromVersionJson()`
(`src/MinimalApiFramework/Version/ConfigurationExtensions.cs`). There is nothing to register yourself.

1. **Load:** it reads `version.json` from `AppContext.BaseDirectory` (a relative path; pass an absolute one to
   `AddVersionInfoFromVersionJson` to load from elsewhere) and adds its keys to configuration under `Version`,
   after all other sources, so the file wins over appsettings and environment variables field by field.
   A missing file means defaults only; no error.
2. **Bind and register:** it binds the merged `Version` section onto a `VersionInfo` and adds
   `IVersionInfoProvider` as a singleton. Inject it and call `GetVersionInfo()`, or read
   `IConfiguration["Version:Git:Commit"]` and friends: both see the same values.
3. **Log:** it logs the loaded version info once at startup (`LogLoadedVersionInfo`), which is handy for checking a deploy.
4. **Serve:** `GET {ServiceInfoUrlPrefix}/version` (default `/serviceInfo/version`) returns it as JSON.
   It's on the service-info OpenAPI document, and Entra sign-in lets the whole service-info prefix past its sign-in redirect.
5. **Telemetry:** OpenTelemetry's `service.version` resource attribute is `OpenTelemetry:ServiceVersion` if set,
   else `VersionInfo.Version`, else the entry assembly version.

The types (`Bwoty.Content.Framework.MinimalApi.Version`): `IVersionInfo` with `Version`, `EnvName`,
`Build` (`IVersionBuildInfo`: `Number`, `Url`, `Date`), `Git` (`IVersionGitInfo`: `Commit`, `CommitUrl`, `Tree`,
`Url`, `Branch`, `Date`) and `Release` (`IVersionReleaseInfo`: `Number`, `Url`, `Date`). The mutable `VersionInfo`
class with nested `BuildInfo`, `GitInfo`, `ReleaseInfo` is what the section binds to. A new field in
`IVersionInfo` needs a framework change; until then, read it from configuration.

Gotchas:
- **Read once at startup.** Changes to the file are not picked up while the app runs, so a deploy-time patch must
  happen before the app starts (IIS, App Service and container deploys restart the app, so this is normally fine).
- **Keys the type doesn't have** still land in configuration under `Version:`, but not in `IVersionInfo`.
- **Not a secret store.** Treat `/serviceInfo/version` as public.

### Using it in an endpoint or UI

```csharp
router.MapGet("about", (IVersionInfoProvider versionInfoProvider) => versionInfoProvider.GetVersionInfo());
```

`IVersionInfo` serializes through its interface properties, so `Build`, `Git` and `Release` come out as nested objects
(camelCase with the framework's JSON options). In a SPA, either call `/serviceInfo/version` directly, or include
the version info in an endpoint the UI already calls (for example a current-user endpoint that a user without roles
can still reach, so the version shows even when everything else returns 403). Show the short SHA
(`commit.slice(0, 7)`), link `Build.Url` and `Git.CommitUrl`, and hide rows whose value is empty, so local runs
with blank defaults stay tidy.

For a ready-made UI that shows this info together with the signed-in user, see the **user-menu** skill.

### Displaying the version number

Show `Version` in a corner of the page header (top right), small and muted, and make it a link to the build that
produced it (`Build.Url`). It answers "which version is this?" at a glance, and one click goes to the build, its
commits and its logs.

- Text: `Version` as-is (`2026.10.15.1`), no "Build:" or "v" prefix, in a monospace font.
- Link: `Build.Url` in a new tab. No underline, and the same muted color as the surrounding text; it turns blue on hover.
- Source: `IVersionInfo` from the backend, not a build-time frontend variable (such as `VITE_BUILD_NUMBER`), so the
  backend and the UI always show the same value and the frontend build doesn't need the pipeline's variables.
- Hide it when `Version` is empty. Locally it shows the appsettings default (`dev`).

React + Tailwind:

```tsx
{versionInfo?.version && (
  <a
    href={versionInfo.build?.url || undefined}
    target="_blank"
    rel="noreferrer"
    title="Open the build"
    className="text-xs font-mono text-gray-400 dark:text-gray-500 hover:text-blue-600 dark:hover:text-blue-400"
  >
    {versionInfo.version}
  </a>
)}
```

Tailwind's preflight already removes link underlines and inherits the color; without Tailwind add
`text-decoration: none; color: inherit` and a `:hover` color.

## Checklist

- [ ] Pipeline writes `version.json` into the publish root, after publish and before packaging.
- [ ] `Version` in the file equals the stamped assembly version.
- [ ] `Branch` keeps its prefix (`test/x`, not `x`).
- [ ] Build log shows the file's content.
- [ ] `appsettings` has honest `Version` defaults for local runs.
- [ ] After deploy, `GET /serviceInfo/version` shows the build's values, not the defaults.
