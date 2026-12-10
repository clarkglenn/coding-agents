---
name: gitignore
description: How we create and update .gitignore files - generated from gitignore.io (Toptal) templates for the OSes we use plus the repo's technologies, with our own rules kept above a marker line. Use whenever the user asks to create, add, generate, regenerate or update a .gitignore, sets up a new repo, or adds a technology (e.g. Node, .NET) whose build output or dependencies should be ignored.
---

We generate `.gitignore` from [gitignore.io](https://www.toptal.com/developers/gitignore) templates instead of writing it by hand.

## Steps

1. **Pick the templates.** When updating an existing generated `.gitignore`, start from the templates in its `# Created by https://www.toptal.com/developers/gitignore/api/<templates>` line and add any the repo now needs. Otherwise, always include `linux,macos,windows,dotenv`. Add one for each technology the repo uses (e.g. `node`, `dotnetcore`, `csharp`). Look at the repo to find them (`package.json`, `*.csproj`, `*.sln`, `pyproject.toml`, `go.mod`, …).

   Add the editors we use for that technology too:

   - .NET: `visualstudio,visualstudiocode,rider`
   - Node: `visualstudiocode,rider`

   Template names must match the list exactly. Get it with:

   ```sh
   curl -sL "https://www.toptal.com/developers/gitignore/api/list?format=lines"
   ```

2. **Fetch the generated file**, with all templates comma separated:

   ```sh
   curl -sL "https://www.toptal.com/developers/gitignore/api/linux,macos,windows,dotenv,node"
   ```

   If the response contains `#!! ERROR: <name> is undefined`, that template name is wrong. Check the list and fetch again.

   If gitignore.io can't be reached (offline, sandbox, proxy), tell the user instead of writing the templates by hand.

3. **Write `.gitignore`** with our rules and the marker at the top, and the generated content below it:

   ```
   .env.*
   !.env.example

   # All changes go above this line
   #---------------------------------------------------------------
   ```

   The `dotenv` template only ignores `.env`, so `.env.*` covers `.env.local`, `.env.production` and the like, while `.env.example` stays in git.

   Our own rules go above the marker. Everything below it is generated and gets replaced the next time.

   When a `.gitignore` already exists, keep the rules above its marker above the new marker, and replace everything below it. Any older marker line counts (e.g. `# All changes goes above this line` or `# No edits below this line!!`), and so does the generated `# Created by https://www.toptal.com/developers/gitignore/...` line. Replace an older marker with the one above. Without any of these, keep the lines that aren't covered by the generated templates.

4. **Check the result**: run `git status --ignored --short` and make sure nothing the repo needs (source, lockfiles, config that belongs in git) is now ignored, and that `.env` files are. Then run `git ls-files -ci --exclude-standard`: it lists files that are already tracked but now match an ignore rule, which `git status` doesn't show. Ask the user whether to untrack them (`git rm --cached <file>`) or add an exception above the marker.

## Interactively

If the user wants to pick the templates themselves, give them the web page with the defaults filled in:

https://www.toptal.com/developers/gitignore?templates=linux,macos,windows,dotenv
