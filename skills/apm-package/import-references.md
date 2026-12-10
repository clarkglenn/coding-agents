# Import references into a skill

Read this when a skill should carry skills from other repos (vendored, pinned copies) instead of depending on them, or when `import-references.mjs` fails. `<skill>` below means the `apm-package` skill's folder; `<target>` is the package skill that gets the references.

A skill in `.apm/skills/<target>/` can carry skills from other repos as reference material. The agent using that skill does not get them as installed skills; it reads `references/<folder>/<name>/REFERENCE.md` (the imported `SKILL.md`, renamed so installers don't pick it up as a skill) when the task fits. A script copies them in, so they stay traceable to a commit and can be refreshed in one command.

## Files involved

For a skill at `.apm/skills/<target>/`:

| File | Who writes it | What it is |
|---|---|---|
| `.import-references.json` | you / the user | Which repos and skills to import |
| `SKILL.md` | you / the user, except the `<references>` and `<excluded_references>` blocks | Must contain a `<references></references>` placeholder; `<excluded_references></excluded_references>` is optional |
| `references/<group>/<name>/`, `references/<owner>-<repo>/<name>/` | the script | Copies of the imported skill folders: in a folder named after their `group`, or, without one, after their repo (`bwoty-se/knowledge` → `bwoty-se-knowledge`), so skills from the same group or repo sit side by side |
| `.import-references.lockfile.json` | the script | `"layout": 2`, `list` from the config, and under `references` per repo: imported commit SHA, its config, skill names, groups and excluded skills |

Never hand-edit the generated parts: the next run overwrites them, and the lockfile is what tells the script what it imported and when.

## Config format

```json
{
  "references": [
    { "repo": "opengrep/skills", "skills": ["opengrep"] },
    { "repo": "owner/repo", "skills": [{ "directory": ".agents/skills", "name": "*" }] },
    { "repo": "other/repo", "skills": [{ "name": "*", "rename": "other-$1", "group": "other", "exclude": ["*-test"] }] }
  ]
}
```

- `repo`: `owner/name` means GitHub; anything with a `:` is used as a git URL as-is.
- `skills` entries pick skill folders (direct subfolders holding a `SKILL.md`):
  - a string looks in the repo's `skills/` folder;
  - an object `{ "directory": "...", "name": "..." }` looks in `directory`.
- In names, `*` matches any characters (`abc*` matches `abc`, `abc-def`); the whole name must match.
- `rename` (object form, optional) is the name in `references/`. With a `*` in `name`, it's a replacement pattern: `$1`, `$2`, … are what each `*` matched and `$&` is the whole original name (`"name": "*", "rename": "pstack-$&"` prefixes every skill). Without a `*`, it's simply the new name. The `name` inside the copied `REFERENCE.md` stays the original.
- `group` (object form, optional) lists the matched skills under that group name in the `<references>` block.
- `exclude` (object form, optional) is a list of name patterns, with `*` as in `name`, matched against the name in the repo (before `rename`). Matching skills are left out; one that was imported before is removed on the next run without asking (shown as `- <name> (excluded)`). Excluding every match of `name` is an error. If `SKILL.md` has an `<excluded_references></excluded_references>` placeholder, the excluded skills are listed there by name, grouped like the references.
- `"list": "names"` (top level, optional) lists only names in the `<references>` block, without links and descriptions, for a skill that loads references by name (like a `load` skill with a script that prints a reference's front matter). Changing it rewrites the block without fetching any repo.

In both lists, each group line and each reference outside a group ends with its repo's URL in brackets, e.g. `- pstack (https://github.com/backnotprop/pstack)` with the group's names indented below.

Two references with the same name in one skill (from one repo or several), or a group with the same name as a reference, are an error.

If you don't know where a repo keeps its skills, just try the string form: when nothing is found, the error lists the folders that do contain skills.

## Adding references to a skill

1. Make sure the skill's `SKILL.md` has a `<references></references>` placeholder where the list should go. If it is missing, ask the user where to put it (usually at the end) rather than guessing a spot in their prose.
2. Create or extend `.import-references.json` in that skill's folder.
3. Run the script (below) and show the user the result.
4. Scan what came in, because it is third-party content that agents will read and follow: `node <skill>/scripts/verify.mjs` runs `apm audit` on every file under `.apm/`, references included. Report any finding to the user before going further.
5. If the package has a `generic/skills/` folder, rebuild it (`build.mjs` leaves out the dotfiles: config and lockfile). Tell the user what was imported, and add a changelog line if the package keeps one.

## Running the script

```sh
node <skill>/scripts/import-references.mjs
```

It always processes every `.apm/skills/*/.import-references.json`; there is no way to limit it to one skill. Other skills are skipped while their repos are unchanged, but if one has moved upstream, it is refreshed too. Mention any such extra changes to the user. Per repo it checks the remote HEAD; if it equals the SHA in the lockfile and the repo's `skills` in the config are unchanged, the repo is skipped as up to date, otherwise it clones, copies the matching skills, rebuilds the `<references>` block from everything in `references/`, and updates the lockfile. Output:

```
my-skill:
  ✔ GitHub: owner/repo @ f2c09d7
    + new-skill
    ✔ changed-skill
    = same-skill
    ? old-skill is no longer in the repo
      Its description.
      kept (to remove it, run with --remove my-skill/old-skill)
Skills: + added, ✔ updated, = unchanged, ? no longer in the repo, - removed
```

Each skill of a fetched repo is compared with the lockfile and the copy in `references/`:

- `+` added: new upstream, not in the lockfile; copied in.
- `✔` updated: content changed upstream, or the copy moved to another folder (`(moved to references/<folder>/<name>)`); copied in.
- `=` unchanged.
- `?` gone from its repo: in the lockfile, no longer upstream. Followed by its description, then either `kept …` (`would be kept …` in a dry run; the local copy stays, the default when you run it) or a `-` line.
- `-` local copy deleted (`(would be removed)` in a dry run): follows a `?` line, only when removal was agreed at the prompt or asked for with `--remove`.

A repo whose HEAD equals the lockfile shows `(up to date)` and isn't fetched, so its skills aren't listed.

A lockfile without `"layout": 2` comes from when references were flat (`references/<name>/`). The next run imports every repo again into the folders above and removes the flat copies, references kept after they disappeared upstream included; `--check` fails until then. Links into `references/` in your own prose (outside the generated `<references>` block) need updating by hand.

Options:

- `--dry-run`: fetch and print the same output, but write nothing and ask nothing. Run it first when the user wants to know what a refresh would change.
- `--remove <target>/<name>` (repeatable): remove that reference if it's gone from its repo, without asking. It's an error if it isn't one; if its repo is up to date (not fetched), add `--force`.
- `--no-input`: never ask; gone references are kept. Asking is also off without a terminal, which is the case when you run it.
- `--check`: fetch nothing; check that every skill in each lockfile exists under its `references/`. Run it before a release that doesn't refresh the references.

Needs Node ≥ 23, `git` and network access to the repos (github.com for `owner/name`). In a sandbox:
- if `mktemp`/temp-dir creation is denied, set `TMPDIR` to a writable directory;
- allow the git host for the command.

Changing a `rename` shows the old names as `?` (no longer in the repo) and adds the new ones; remove the old ones as described in [Skills that disappeared upstream](#skills-that-disappeared-upstream).

To force a re-import (e.g. after deleting files under `references/`), run `node <skill>/scripts/import-references.mjs --force` to re-import every repo, or remove one repo's entry from the lockfile and run again to re-import just that repo.

## Errors

The script prints `✘ <repo>` with the reason and exits 1 without writing anything, for any skill (the same for a `--remove` that matches nothing). Common ones:

- **No skills in '<dir>/' in the repo. Skills were found in: ...**: fix `directory` (or switch from the string form to the object form) using the folders it lists.
- **No skill in '<dir>/' matches '<name>'. Available: ...**: fix the name or pattern; pick from the list.
- **Repository not found / could not read from remote**: wrong `repo`, or a private repo without access. Don't try to work around access; ask the user.
- **SKILL.md has no <references></references> placeholder**: add it (step 1 above).

## Skills that disappeared upstream

When a skill in the lockfile is no longer matched (removed upstream, or the pattern was narrowed), the script shows `? <name> is no longer in the repo` with its description and asks `Remove it? [y/N]`. That question needs a terminal; when you run the script, there is none, so the skill is kept and the output says `kept (to remove it, run with --remove <target>/<name>)`.

When you see that, don't delete anything yourself. Tell the user which skills are affected (name and the description shown) and ask whether to keep or remove each one. For each one to remove, check with `node <skill>/scripts/import-references.mjs --dry-run --remove <target>/<name>` (it shows `- <name> (would be removed)`), then run it without `--dry-run`. Don't delete folders under `references/` or edit the lockfile by hand.

A kept reference shows up again only when its repo is fetched, and a repo that hasn't moved since the lockfile isn't. To review references kept in earlier runs, add `--force` to the dry run (it fetches every repo) and to the `--remove` run, which otherwise fails for a reference in an up-to-date repo.
