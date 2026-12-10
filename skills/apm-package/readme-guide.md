# What a package README should contain

The README is the package's front page: people read it to decide whether to install the package and how, and maintainers read it to change and release it. Read this when you start a package's README or when a change adds, removes or renames something it lists. Keep it short and concrete: plain English, commands people can paste, no marketing.

## Sections, in order

1. **Title and one sentence**: an H1 title (e.g. "Team <team name>'s Skills"), then what the package is and who it's for, with a link to [APM](https://github.com/microsoft/apm). An optional header image goes above the title: `![<title>](header.png)`, a 1000 px wide, 4:1 banner with the title and the one sentence as a tagline on it ([`new-package.md`](new-package.md) says how to generate one).
2. **What it ships**: one table per kind that the package has, under its own heading (`## Skills`, `## Agents`, `## Hooks`, `## MCP servers`, `## LSP servers`). Leave out kinds it doesn't have. Skills, agents and hooks tables always have a *Who it's for* column, even when everything has the same audience, with one of these values:
   - *Anyone*: generic items (no `team-specific` or `apm-specific` tag).
   - The team or group, e.g. *Team Content*: skills and agents tagged `team-specific`.
   - *APM users only*: hooks tagged `apm-specific`.

   When the package's own skills have both audiences, the skills table can be split instead: `### Skills for anyone` and `### Skills for <team>` (e.g. *Skills for Team Content*), each without the *Who it's for* column. Skills from other packages, agents and hooks keep the column.

   Columns:
   - Skills and agents: name in backticks, *What it's for* (a few words, not the description), *Who it's for*.
   - Hooks: name, event (with the matcher, e.g. `SessionStart` (startup)), *What it does*, *Who it's for*. Below the table, say how the hooks behave differently per tool and platform when that matters (e.g. Codex runs `SessionStart` hooks only after the first prompt; on Windows hooks need Git Bash or WSL).
   - MCP and LSP servers: name, *What it gives the agent*, and *What you need*: environment variables to set (never their values) and binaries to install, since APM only writes the config.
   - Dependencies from `apm.yml` that users will notice (skills that arrive with this package) can get a row in the matching table, marked as coming from another package.
3. **Install**: the command, pinned to the latest tag and in quotes, e.g. `apm install -g "<owner>/<repo>#v1.2.0"`. A version range (`#^1.2.0`) works too, for packages whose users should follow `apm update -g`. Keep exactly the `#v<version>"` or `#^<version>"` form, with the current version: `release.mjs` updates it on every release. Say in one sentence what `-g` does (user-level install, available in every project).
4. **Update**: how to see whether there's a newer version (`apm outdated -g -v`), how to move to it (rerun the install command with the new tag), and the version-range alternative (`#^1.0.0` with `apm update -g`). Link to `CHANGELOG.md` if there is one. If the package has the update notice hook, say so here or in the hooks table.
5. **Not on Team <team name>?** (or **Not a member of the team?** when the package has no team name; only if the package has generic skills or agents, i.e. ones without the `team-specific` tag, or `generic/` folders): an H3 under Install, for people outside the audience. The heading names the audience, not the tool. Say how to install the generic items without the package, naming only the kinds it has:
   - Skills, one at a time, straight from `.apm/skills/<skill>`, with any of `apm install -g <owner>/<repo>/.apm/skills/<skill>`, `skillshare install <owner>/<repo>/.apm/skills/<skill>` and `npx skills add <owner>/<repo>/.apm/skills/<skill>`. Point to the *Who it's for* column (or the *Skills for anyone* heading) for which ones, give one real example, and say to always include the path: given the bare repo, `npx skills` takes the repo's own skills from `.agents/skills/` if there are any, and skillshare also finds the team-specific ones. (`apm install <owner>/<repo> --skill <name>` doesn't help: for an APM package it installs the whole package.)
   - Agents: `skillshare install <owner>/<repo>/.apm/agents --kind agent --all` (skillshare names each one `<name>.agent`, after APM's file name).
   - If the package has `generic/` folders, give those commands instead, since the folders hold only generic items and hooks can only be shared that way:
     - `generic/skills/`: `skillshare install <owner>/<repo>/generic/skills` and `npx skills add <owner>/<repo>/generic/skills`
     - `generic/agents/`: `skillshare install <owner>/<repo>/generic/agents --kind agent --all`
     - `generic/hooks/`: `skillshare hooks import --from claude --file generic/hooks/<name>.json`

   End with what they don't get: hooks, MCP and LSP servers, and the APM dependencies in `apm.yml`; with `generic/` folders, also the skills and agents tagged `team-specific` (name a real one as an example when there is one).
6. **Making changes**: where things live (`.apm/skills/`, `.apm/agents/`, `.apm/hooks/`, `apm.yml`), if the package has `generic/skills/`, `generic/agents/` or `generic/hooks/` folders, that they are generated and how to rebuild them, how to check the package (`verify.mjs`), and the changelog rule (a line under `## Unreleased` with each change), with the commands to run. Point to the `apm-package` skill for the details instead of repeating them.
7. **Releasing**: the release commands (`release.mjs` with the bump, then `release.mjs tag` after the merge, or `--direct`), what each step does in one or two sentences, and where the release notes come from. Mention any repo-specific `--prepare` step.

Sections 1 to 5 are for people who install the package; 6 and 7 are for maintainers. When the README gets long, the maintainer part can move to a `CONTRIBUTING.md` that the README links to.

## Keep it true

- Update the tables in the same commit as the change that adds, removes, renames or repurposes a skill, agent, hook or server.
- Use the real names: a name in a table must match the folder, file or `apm.yml` entry.
- Don't copy skill descriptions into the README; they're written for agents. Write *What it's for* for people.
- Write commands so they work as pasted, on macOS, Linux, and Windows under Git Bash or WSL.

## Skeleton

````markdown
![<Title>](header.png)

# <Title>

<What it is and who it's for>, packaged with [APM](https://github.com/microsoft/apm).
Change log is in [CHANGELOG.md](CHANGELOG.md).

## Skills

| Skill | What it's for | Who it's for |
| --- | --- | --- |
| `<name>` | <a few words> | Anyone |
| `<name>` | <a few words> | <Team or group for team-specific skills> |

## Hooks

| Hook | Event | What it does | Who it's for |
| --- | --- | --- | --- |
| `<name>` | <event> | <a few words> | APM users only |
| `<name>` | <event> | <a few words> | Anyone |

## Install

```sh
apm install -g "<owner>/<repo>#v1.0.0"
```

With `-g` the skills are installed for your user, so you have them in every project.

### Update

```sh
apm outdated -g -v
apm install -g "<owner>/<repo>#v1.0.0"
```

### Not on Team <team name>?

You can install the skills marked *Anyone* in the [Skills](#skills) table one by one, straight from `.apm/skills/<skill>`, with APM, [skillshare](https://github.com/runkids/skillshare) or [`npx skills`](https://github.com/vercel-labs/skills):

```sh
apm install -g <owner>/<repo>/.apm/skills/<skill>
skillshare install <owner>/<repo>/.apm/skills/<skill>
npx skills add <owner>/<repo>/.apm/skills/<skill>
```

For example, `npx skills add <owner>/<repo>/.apm/skills/<a real one>`. Always include the path to the skill: without it, the tools also find skills that aren't meant for you.

To install the agents with skillshare, run:

```sh
skillshare install <owner>/<repo>/.apm/agents --kind agent --all
```

Installed this way, you get the skill or agent only: not the hooks, the MCP and LSP servers, or the APM dependencies listed in `apm.yml`.

## Making changes

Skills are in `.apm/skills/<name>/SKILL.md`. Check the package before a release:

```sh
node <path to the apm-package skill>/scripts/verify.mjs
```

Add a line under `## Unreleased` in `CHANGELOG.md` with each change to what the package ships (`.apm/`, `apm.yml`), not for README changes (add the heading above the newest version if it isn't there).

## Releasing

```sh
node <path to the apm-package skill>/scripts/release.mjs patch   # or minor, major
node <path to the apm-package skill>/scripts/release.mjs tag     # after the release pull request is merged
```
````
