# Set up a new APM package

Read this when the repo has no `apm.yml` yet, or when the user wants to add one of the optional parts below to an existing package. `<skill>` means the `apm-package` skill's folder.

## 1. Check the tools

- `apm --version`: APM itself (also used by `verify.mjs`).
- `node --version`: Node 23 or later, for the scripts.
- `git --version`, and a remote the package will be installed from (`git remote get-url origin`). Installs come from tags on that remote.
- For releases with pull requests: `gh auth status` on GitHub, or `az` with the `azure-devops` extension on Azure DevOps.
- On Windows: `bash --version`. Without bash, stop and tell the user to start the agent from Git Bash (comes with Git for Windows) or in WSL.

Tell the user what's missing; don't install tools for them without asking.

## 2. Ask the user

Ask each as its own question, in this order (several in one round is fine), skipping what the request already answers. Don't merge questions to fit the ask-the-user tool's limit; if it takes only a few questions per call, use more rounds:

1. **Name**: the package name (defaults to the repo name). It goes into `apm.yml`.
2. **Purpose**: one sentence on what the package is for and who it's for. It goes into the `apm.yml` description, the README's opening sentence and the header image tagline. The audience also gives the *Who it's for* value in the README tables for items tagged `team-specific`. If the answer names no audience (a team, role or *anyone*), ask for it before writing `apm.yml` or the README.
3. **Title**: the README's H1 heading, and the text on the header image if they want one. Suggest a couple, such as "Team <team name>'s Skills" or "Product Owner's Skills".
4. **Header image?** A banner at the top of the README (`header.png`, 1000 px wide, 4:1) with the title and the purpose (as a tagline) on it. Ask this on its own, not together with the title.
5. **Update notice?** A hook that tells users at session start when a newer version is out, with the update command and links to the changelog and the changes (recommended; see the skill's "Update notice" section).
6. **Expose generic skills|agents|hooks?** (several can be picked) Plain folders under `generic/` that `build.mjs` fills on every release, for others than the intended audience, and only generic (non team-specific) items. Offer **None** first and recommend it: people outside APM can still install single skills and agents straight from `.apm/skills/<skill>` and `.apm/agents` (the README's "Not on …?" section says how; see [`readme-guide.md`](readme-guide.md)), and creating a folder later opts in. The folders only add one command that installs every generic skill or agent at once, and they are the only way to share hooks. The folders:
   - **Skills** in `generic/skills/`, for `npx skills add <owner>/<repo>/generic/skills` and skillshare. Skills tagged `metadata: tags: team-specific` stay APM-only.
   - **Agents** in `generic/agents/`, as `generic/agents/<name>.md`, for `skillshare install <owner>/<repo>/generic/agents --kind agent`. Agents tagged `team-specific` stay APM-only.
   - **Hooks** in `generic/hooks/` (Claude Code format), e.g. for `skillshare hooks import --from claude --file generic/hooks/<name>.json`. Hooks tagged `apm-specific` stay APM-only.
7. **How will releases reach the default branch?** Through pull requests (when the branch is protected; GitHub and Azure DevOps are supported), or pushed directly (`release.mjs --direct`).

A `CHANGELOG.md` is part of the setup by default; leave it out only if the user doesn't want one.

## 3. Create the files

1. `apm init` (or write `apm.yml` by hand from the [manifest schema](https://microsoft.github.io/apm/reference/manifest-schema/)) with the name, `version: 0.0.0`, the description and the author. The first release bumps it to `1.0.0` (`release.mjs` always bumps, so `0.0.0` is only a placeholder). Create `.apm/skills/`.
2. For each folder picked in question 6: create it (`mkdir -p generic/skills`, `mkdir -p generic/agents`, `mkdir -p generic/hooks`). `build.mjs` only fills folders that exist, so creating or deleting one later opts in or out. Git doesn't keep an empty folder, so commit it once there's something in it (run `node <skill>/scripts/build.mjs` after adding a skill, agent or hook).
3. `CHANGELOG.md`:

   ```markdown
   # Changelog

   What changed in each release of the package.

   ## Unreleased

   - First release: <what the package ships>.
   ```

   From now on, every change to what the package ships (`.apm/`, `apm.yml`; not the README) gets a line under `## Unreleased`, and `release.mjs` turns that heading into the version's heading. After a release there is no `## Unreleased` until the next change adds it back above the newest version.
4. Update notice: `node <skill>/scripts/update-notice.mjs <owner>/<repo>` (see `--help` for other hosts and names).
5. Header image, if the user wants one: start a subagent (it doesn't need this conversation) with a brief like `Generate a banner image for this repo, aspect ratio 4:1, 1000px width, with the title "<title>" and, smaller, the tagline "<purpose>". Save it as header.png in the repo root.` Check that the file exists and is 1000 × 250 before using it, and show it to the user if you can display images.
6. `README.md`, following [`readme-guide.md`](readme-guide.md), with the title from question 3 as the H1 and `![<title>](header.png)` above it if there's an image, with the install command as `"<owner>/<repo>#v0.0.0"` (the first release replaces it with the real version). If folders were picked in question 6, add the "Not on Team <team name>?" section under Install with their commands, and the release mode from question 7.
7. Add an `AGENTS.md` for maintainers' agents: that this is an APM package maintained with the `apm-package` skill, what `team-specific` means for this package, the release mode, and any rule specific to the repo. The skill reads it first and follows it over its own defaults.

Then add the first skill, agent or hook with the skill's matching section, and run `node <skill>/scripts/verify.mjs`.

## 4. First commit and release

Show the user the files and offer to commit. Nothing is installable until there's a tag: the first release (with the skill's "Release a new version" steps, `--direct` if the user picked direct pushes) is always `release.mjs major` (`0.0.0` → `1.0.0`, so don't ask about the bump) and tags it, and from then on people install with `apm install -g "<owner>/<repo>#v<version>"`.
