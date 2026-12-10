---
name: apm-package
description: Create and maintain an APM package (apm.yml) that ships agent skills, agents, hooks, MCP servers and LSP servers - add or change a skill (.apm/skills/<name>/SKILL.md), agent (.apm/agents/<name>.agent.md) or hook (.apm/hooks/<name>.json), declare MCP or LSP servers in apm.yml, add or remove apm.yml dependencies or check them for updates, import skills from other repos into a skill as pinned references, verify the package, keep a changelog, and release a new version (version bump, release pull request on GitHub or Azure DevOps, tag). Use whenever the user wants to start or set up an APM package repo, add, write, edit, rename, remove or improve a skill, agent, hook, MCP server or language server in one, pull in, vendor or refresh someone else's skills, check whether its dependencies are outdated or can be updated, check or verify a package, or release, publish, tag or bump the version of one, or runs this skill with no details (then start the wizard).
---

# Create and maintain an APM package

An [APM](https://github.com/microsoft/apm) package is a git repo with an `apm.yml` at the root. `apm install <owner>/<repo>` gives users:

| What | Where in the repo | Notes |
|---|---|---|
| Skills | `.apm/skills/<name>/SKILL.md` | Instructions an agent loads when a task fits |
| Agents | `.apm/agents/<name>.agent.md` | Subagents with their own context; converted per tool |
| Hooks | `.apm/hooks/<name>.json` | Claude Code hook format; merged into each tool's hook config |
| MCP servers | `dependencies.mcp` in `apm.yml` | Tools for the agent (GitHub, a database, ...); written into each tool's MCP config |
| LSP servers | `dependencies.lsp` in `apm.yml` | Language servers for code intelligence; written into each supporting tool's config |
| Dependencies | `dependencies.apm` in `apm.yml` | Other packages, installed next to this one |

## New package?

If the repo has no `apm.yml` yet, or the user wants to set one up, read [`new-package.md`](new-package.md) and follow it: it checks the tools, asks the user about the optional parts (folders for sharing generic skills|agents|hooks, an update notice, the release mode), creates the files and ends with the first release. It's also the place to look when an existing package wants one of those parts later.

## How to work

- **Repo rules first**: if the repo has an `AGENTS.md` or `CLAUDE.md`, read it. Its rules (extra checks, what tags mean, a wrapper release skill) take precedence over the defaults here.
- **Windows**: work under Git Bash or WSL; the commands here and the hooks they describe assume a POSIX shell. Check with `bash --version`; if there's no bash, stop and tell the user to start the agent from Git Bash (comes with Git for Windows) or in WSL.
- **Scripts**: in this skill's `scripts/` folder; `<skill>` below means this skill's folder (the one this `SKILL.md` is in). They need Node 23 or later and `git`, no npm packages. Run them with `node` from anywhere inside the package repo: they find the repo root and handle CRLF checkouts. Each prints its usage with `--help`.

| Script | What it does |
|---|---|
| `verify.mjs` | Checks the package without changing it: `apm audit` on every file in `.apm/` (needs `apm` on `PATH`), names and descriptions of skills and agents, hook files are valid JSON and their base64 Windows copies match `command` |
| `build.mjs` | Rebuilds `generic/skills/`, `generic/agents/` and `generic/hooks/`, only those that exist, for non team-specific items |
| `release.mjs` | Version bump, changelog, release pull request and tag; see [Release a new version](#release-a-new-version) |
| `update-notice.mjs` | Writes the update notice hook; see [Update notice](#update-notice) |
| `import-references.mjs` | Copies skills from other repos into a skill's `references/`, pinned in a lockfile; see [Import skills as references](#import-skills-as-references) |

## Wizard (when the user gave no details)

If the request doesn't already say what to do, ask one step at a time (with your ask-the-user tool if you have one), and skip any step the request already answers:

1. **What do you want to do?** *Create new*, *Update existing*, *Add a dependency* (package, MCP server or LSP server), *Release*. If there's no `apm.yml` yet, skip the wizard and follow [`new-package.md`](new-package.md).
2. For create or update: **Skill, agent or hook?** A skill is instructions the current agent loads when a task fits; an agent is a separate subagent with its own fresh context, tools and model (good for independent reviews); a hook runs a command on an event such as session start.
3. For update: **Which one?** List the actual items (`ls .apm/skills`, `ls .apm/agents`, `ls .apm/hooks`) with a few words from each description.
4. **What should it do?** For a new skill or agent: a name, what it does and when it should be used. For an update: instructions, when it triggers (description), or for an agent its tools or model. Rename and remove are possible too.

Then follow the matching section below.

## Create or update a skill

If you're Claude and the `skill-creator` skill is available, load it and use it to write or improve the skill. Tell it to create the skill in `.apm/skills/<name>/`, not in `.claude/skills/` or another agent folder: APM deploys it from there. The rules below still apply on top of it.

1. Folder `.apm/skills/<name>/` with a `SKILL.md`. The name is lowercase-with-hyphens and must equal the front matter `name` (`verify.mjs` checks this).
2. Front matter:

   ```yaml
   ---
   name: <name>
   description: <what it does>. Use whenever <the situations, phrases and file types where it applies, even if the user doesn't name it>.
   metadata:
     tags: team-specific   # optional: keeps the skill out of generic/skills/ (APM users only)
   ---
   ```

   The description is all an agent sees when deciding to load the skill, so put every "when to use" there, and make it a bit pushy: agents tend to under-use skills. Custom fields go under `metadata` as strings; the Agent Skills spec has no top-level `tags`.
3. Body: imperative instructions, explain *why* rather than shouting MUST, keep it under ~500 lines. Put long material and scripts in files next to `SKILL.md` and say when to read or run them. Match the style of the package's other skills.
4. When updating, change only what was asked. For renames, rename the folder and `name` together and update anything that mentions the old name (`git grep -n <old> -- .apm README.md`).

## Create or update an agent

1. File `.apm/agents/<name>.agent.md`; the front matter `name` must equal `<name>`.
2. Front matter: `name`, `description` (when to start it and what brief to give it), and optionally `tools`, `model`, and `metadata: tags: team-specific` to keep it out of `generic/agents/` (APM users only).
3. `apm install` converts agents for each tool, and not every tool supports `tools` or `model`. Repeat any rule that matters (e.g. "don't change code", "use the X skill") in the body text, not only in the front matter.
4. If the agent relies on a skill, name the skill in the body and say where to find its `SKILL.md` if it can't be loaded as a skill.

## Create or update a hook

Hooks use the Claude Code format; `apm install` merges them into `.claude/settings.json`, `.codex/hooks.json`, `.github/hooks/` and so on, and users may have to approve them (`apm approve`, or the tool's own trust prompt).

```json
{
  "hooks": {
    "SessionStart": [
      { "matcher": "startup", "hooks": [ { "type": "command", "timeout": 30, "statusMessage": "Short name", "command": "..." } ] }
    ]
  }
}
```

- A hook that only makes sense with APM (it calls `apm`, or refers to the package's APM install) gets a top-level `"metadata": { "tags": "apm-specific" }` next to `"hooks"`: APM ignores the extra key, and `build.mjs` leaves the hook out of `generic/hooks/`. Tags are a comma-separated string, as for skills.
- `statusMessage` is shown while the hook runs in Claude Code and is the hook's name in Codex's hooks list (without it, Codex shows "Unnamed hook"). Changing a hook, including its `statusMessage`, can make tools ask users to trust it again.
- Output: plain stdout from a `SessionStart` hook goes to the agent as context; printing `{"systemMessage": "..."}` shows the text to the user instead.
- Events don't behave the same everywhere: Codex runs `SessionStart` hooks only when the first prompt is sent, Claude Code at session start. Say so in the README when it matters.
- Make the command fail quietly (`...; exit 0`) so a missing tool or network never blocks a session, and keep it fast: it runs on every matching event.
- Windows: Claude Code runs `command` in Git Bash. Codex runs `commandWindows` instead of `command` when it's set, through `cmd.exe /C`, and `command` through `cmd.exe` when it isn't, so a POSIX command needs a `commandWindows` that hands it to Git Bash, and tells the user to install Git for Windows or run the agent in WSL when there's no Git Bash; `update-notice.mjs` shows one way. In WSL, both tools are Linux builds and use `command`. APM passes both fields through unchanged.
- Keep the JSON valid (`verify.mjs` checks it). Test the command by running it in a shell with sample input before shipping it.
- apm recognizes its own hook entries by their exact content. Tell users not to edit an installed entry by hand: apm then treats it as theirs and adds the new version next to it on update.

### Update notice

APM doesn't tell users when a package they installed has a new release. A `SessionStart` hook can: it runs `apm outdated -g` at startup and, only when this package is outdated, shows the user the two versions, the update command (prefixed with `! ` so it can be pasted into Claude Code or Codex, and with `-y` so `apm update` doesn't wait for a confirmation; for a new major version it's `apm install -g "<owner>/<repo>#^<major>.0.0"`, because `apm update` stays inside the installed `^` range), and links to the changelog and to the changes between the two tags. To add it:

1. Run `node <skill>/scripts/update-notice.mjs <owner>/<repo>`. It writes `.apm/hooks/check-updates.json`; rerun it to change the hook instead of editing the file. The links default to GitHub; `--help` shows how to point them elsewhere (e.g. Azure DevOps) or leave them out.
2. List it in the README with when it runs (in Codex only after the first prompt) and that on Windows it needs Git Bash or WSL.

Limits, worth telling users: it checks the global install (`-g`) only; it depends on the table `apm outdated` prints (`COLUMNS=250` keeps names from being cut), so a future apm version can break it, which makes it silent rather than noisy (`exit 0`); and it only knows about new versions for installs from tags (`#v1.2.3` or a range), not from a branch. It's tagged `apm-specific`, so `build.mjs` keeps it out of `generic/hooks/`.

## Import skills as references

When a skill needs skills from another repo as background material, but users shouldn't get them as skills of their own, import them as references of that skill instead of adding a dependency: they're copied into `.apm/skills/<target>/references/`, pinned to a commit in a lockfile, and read by the agent only through that skill. Read [`import-references.md`](import-references.md) and follow it.

Reference or dependency, if the user is unsure:
- **Reference**: only this skill uses it; it's copied into the package and pinned; it also reaches `generic/skills/` users.
- **Dependency**: users should have it as a skill of its own; installed by APM next to this package; APM users only.

To refresh the references during a release, pass `--prepare "node <skill>/scripts/import-references.mjs --no-input --force"` to `release.mjs`, and add a changelog line for what changed (a dry run first shows it: `import-references.mjs --dry-run --force`). Without a refresh, `--prepare "node <skill>/scripts/import-references.mjs --check"` checks the lockfiles.

## Add an MCP or LSP server

Both are declared in `apm.yml` (`dependencies.mcp`, `dependencies.lsp`), not as files; the fields are in the [manifest schema](https://microsoft.github.io/apm/reference/manifest-schema/). On install, APM writes them into each tool's own config. What the schema doesn't tell you:

- Prefer an MCP registry entry when the server has one; it brings its own install details.
- Never commit a secret: reference an environment variable and say in the README which ones users must set.
- APM only writes config. For a self-defined MCP server and for every LSP server, users install the binary themselves; say in the README what they need on their `PATH`.
- A self-defined MCP server reached through another package is held back until the user approves it, so document it in the README.
- An MCP server gives agents new powers, often with the user's credentials: tell the user what it can reach, and prefer read-only scopes or a limited set of tools.

## Add or remove a dependency

Add it to `dependencies.apm` in `apm.yml` (forms and fields: [manifest schema](https://microsoft.github.io/apm/reference/manifest-schema/)).

- Pin when you can: `#<tag>` (or `ref:`) when the repo has tags, otherwise `#<full commit sha>` (`git ls-remote <url> HEAD`). Without a ref, APM follows the default branch, so every install can get different content; that can be acceptable for a dependency you control. Tell the user what you pinned to.
- Check the source exists and what it contains before adding it, and mention that it's third-party content their agents will follow.
- Avoid running `apm install` inside the package repo just to try it: it deploys skills into the repo's own `.claude/skills` and `.agents/skills`. Editing `apm.yml` is enough.
- To remove a dependency, delete its entry.
- To see which dependencies can be updated, run `node <skill>/scripts/check-dependencies.mjs`. It compares tag pins with the newest tag, and commit pins with the default branch (counting only commits that touch the dependency's subdirectory), and prints the new entry for each. It changes nothing; update `apm.yml` and the changelog yourself.

## Finish a change

1. If the repo has a `generic/skills/`, `generic/agents/` or `generic/hooks/` folder and something under the matching `.apm/` folder changed, rebuild them: `node <skill>/scripts/build.mjs`. Commit the result with the change that caused it, and never edit those folders by hand. (To add or drop one of these folders, see [`new-package.md`](new-package.md).)
2. Run `node <skill>/scripts/verify.mjs` and fix what it reports.
3. Update the README when a skill, agent, hook, MCP server or LSP server is added, removed, renamed or changes purpose; [`readme-guide.md`](readme-guide.md) says what goes where.
4. If the repo has a `CHANGELOG.md` and the change is to what the package ships (`.apm/`, the dependencies in `apm.yml`), add a line under `## Unreleased` in the same commit (if there's no `## Unreleased` heading (there isn't right after a release), add it above the newest version first), written for the people who install the package (what they notice, not how it was done). README changes get no line, and neither do other files that don't ship (repo tooling, CI): installers don't get them.
5. Show the user a summary (`git status --short`, and the diff of hand-edited files) and offer to commit. Don't push or release unless asked.

## Release a new version

A release is an annotated tag `v<version>` matching `version:` in `apm.yml`; that tag is what users install and what `apm outdated` compares against. `release.mjs` does it in one of two ways:

- **With a pull request** (the default, for a protected default branch):
  1. `release.mjs <patch|minor|major|x.y.z> --no-input`: on a `release/v<version>` branch, runs the `--prepare` command if given, rebuilds `generic/skills/`, `generic/agents/` and `generic/hooks/` if the repo has them, runs `verify.mjs`, stamps `CHANGELOG.md` (`## Unreleased` becomes `## v<version> - <date>`) if there is one, bumps `apm.yml` and the `#v<old>"` and `#^<old>"` install refs in `README.md`, pushes and opens a pull request: `gh` on GitHub, `az repos pr create` on Azure DevOps (needs `az extension add --name azure-devops` and a login with access to the repo). On other hosts it pushes the branch and asks you to open the pull request by hand.
  2. After the merge: `release.mjs tag --no-input` tags the pull request's merge commit (looked up with `gh` or `az`) and pushes the tag.
- **Directly** (`--direct`, when you push to the default branch yourself): the same steps on the default branch, then it tags the bump commit and pushes branch and tag. No pull request.

`--prepare "<command>"` runs repo-specific steps on the release branch before the build and verify (e.g. refreshing vendored files); whatever it changes is committed as `chore: prepare v<version>`.

Steps for an agent:

1. **Check the starting point**: on the default branch with a clean working tree. If not, tell the user what's in the way; don't stash or commit their work to make room.
2. **See what changed** since the last tag in what users install (`.apm/` and `apm.yml`):

   ```sh
   git fetch --tags --quiet
   git describe --tags --abbrev=0
   git log --oneline <last tag>..HEAD
   git log --name-status --format="%h %s" --find-renames <last tag>..HEAD -- .apm apm.yml
   ```

   If nothing there changed, there's usually nothing to release; say so. If there's a `CHANGELOG.md`, check that `## Unreleased` covers these changes; offer to add missing lines and commit them first (the script needs a clean tree, and refuses when `## Unreleased` is missing or empty).
3. **Run `verify.mjs`** first: a failure now costs nothing, a failure inside the release leaves a half-done branch.
4. **Suggest a bump** and let the user choose: `major` when something users rely on is gone or changed incompatibly (a skill, agent, hook, MCP or LSP server removed or renamed, a dependency dropped); `minor` for something new (a skill, agent, hook, MCP or LSP server or dependency, or a skill that can do something new); `patch` for fixes and wording.
5. **Confirm before anything is pushed**, listing the version change, the mode (pull request or direct), and any local commits that aren't pushed yet (they go into the release too). Pushing a tag is what users pick up, so get an explicit yes for each push: the bump, and later the tag.
6. **Run it** with `--no-input` (agents have no terminal to answer prompts). After a pull request is opened, give the user its link and ask them to tell you when it's merged; never merge it yourself. Then confirm and run `release.mjs tag --no-input`, and give the user the command consumers run to update: `apm update <owner>/<repo> -g -y` (`-y` skips the confirmation prompt, so it also works pasted into an agent as `! apm update <owner>/<repo> -g -y`; or `apm install -g "<owner>/<repo>#v<version>"` for pinned installs).

When it fails:

- **Before the branch exists** (wrong branch, dirty tree, version not newer, tag exists, empty changelog): nothing changed. Fix the cause and rerun.
- **Prepare, build or verify failed**: you're on `release/v<version>` with nothing committed. The fix belongs on the default branch, so after asking: `git switch --discard-changes <default>`, `git clean -fd -- .apm generic`, `git branch -D release/v<version>`, then fix and start over. With `--direct`, `git reset --hard origin/<default>` instead (ask first: it discards local commits that aren't pushed).
- **Push or opening the pull request failed** (auth, network, missing CLI): the commits are on the local branch. Fix the cause and run only the remaining command (`git push -u origin release/v<version>`, `gh pr create ...` or `az repos pr create ...`), or open the pull request by hand. Don't rerun the script: the branch already exists.
