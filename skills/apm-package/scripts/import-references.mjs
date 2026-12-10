#!/usr/bin/env node
// Usage: node <apm-package skill>/scripts/import-references.mjs [--force] [--no-input] [--dry-run] [--remove <skill>/<name> ...]
//        node <apm-package skill>/scripts/import-references.mjs --check
//
// Run it from anywhere inside the package's git repo; it works on the repo's .apm/skills/.
//
// For every .apm/skills/*/.import-references.json:
//   { "list": "names" (optional),
//     "references": [ { "repo": "owner/name" | "<git url>",
//                       "skills": ["abc*", { "directory": ".agent/skills", "name": "foo", "rename": "bar", "group": "baz",
//                                            "exclude": ["abc-old", "*-test"] }] } ] }
// fetch the matching skills from each repo's latest commit (when it or the repo's "skills" differ from the
// lockfile, .import-references.lockfile.json:
//   { "layout": 2, "list", "references": { "<repo>": { "sha", "config", "skills": [...], "groups": {...}, "excluded": {...} } } })
// into <skill>/references/<group>/<name>/, or references/<owner>-<repo>/<name>/ for a skill without a group (so
// skills from one group or repo stay side by side), renaming SKILL.md to REFERENCE.md, so installers that search
// subfolders don't install them as skills. A lockfile without "layout": 2 is from when references were flat
// (references/<name>/): every repo is then imported again into the folders above and the flat copies removed. It list everything in references/ inside <references>...</references>
// in SKILL.md (with descriptions, or only names with "list": "names"; grouped by "group"; a change of "list" alone
// rewrites the list without fetching), and write the new SHAs
// and skills to the lockfile. Skills that were imported before but are no longer in the repo are removed after
// asking. In skill patterns "*" matches any characters. "rename" is the replacement for the matched name: with
// "*" in the name, $1, $2, ... are what each "*" matched and $& the whole name ("my-$&"); without, the new name.
// "exclude" lists name patterns (matched against the name in the repo, like "name") to leave out; an excluded skill
// that was imported before is removed without asking. Excluded skills are recorded in the lockfile and, if SKILL.md
// has an <excluded_references></excluded_references> placeholder, listed there (names only).
// Each group line and each ungrouped reference in the lists ends with its repo's URL in brackets.
// Two references with the same name, or a group named like a reference, are an error.
// Writes nothing if any repo or --remove fails.
// --force re-imports every repo, even when its SHA matches the lockfile.
// --no-input never asks (for agents and CI): skills that are no longer in their repo are kept.
// --remove <skill>/<name> (repeatable) removes that no-longer-in-the-repo skill without asking; it is an error
// if it isn't one.
// --dry-run fetches and reports what would change, including skills no longer in their repo, but writes nothing
// and never asks.
// --check fetches nothing: it checks that every skill in each lockfile exists under that skill's references/ and
// exits 1 if one is missing (run it before a release that doesn't update the references).
//
// Output per fetched repo, compared with the lockfile: + added, ✔ updated, = unchanged, - removed,
// ? no longer in the repo (asked about, or kept).
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';

let opts;
try {
  ({ values: opts } = parseArgs({
    options: {
      force: { type: 'boolean' },
      'no-input': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      check: { type: 'boolean' },
      remove: { type: 'string', multiple: true, default: [] },
      help: { type: 'boolean', short: 'h' },
    },
  }));
} catch (err) {
  console.error(`\x1b[31m✘\x1b[0m ${err.message}`);
  process.exit(1);
}
if (opts.help) {
  // The header comment is the help text.
  console.log(fs.readFileSync(import.meta.filename, 'utf8').match(/^#!.*\n((?:\/\/.*\n)+)/)[1].replace(/^\/\/ ?/gm, '').trimEnd());
  process.exit(0);
}

const root = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  } catch {
    console.error('\x1b[31m✘\x1b[0m run this inside the git repo');
    process.exit(1);
  }
})();
const skillsDir = path.join(root, '.apm/skills');

const LAYOUT = 2;
// The folder for skills without a group: "owner/repo" or a git URL's last two path segments, e.g. "bwoty-se-knowledge".
const repoSlug = (repo) =>
  repo.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).slice(-2).join('-').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '');
const refDir = (dir, repo, group, name) => path.join(dir, 'references', group ?? repoSlug(repo), name);
// Where a reference was before folders per group or repo (layout 1), to remove the old copy.
const flatDir = (dir, name) => path.join(dir, 'references', name);

if (opts.check) {
  const problems = [];
  for (const skill of fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir) : []) {
    const lockPath = path.join(skillsDir, skill, '.import-references.lockfile.json');
    if (!fs.existsSync(lockPath)) continue;
    const raw = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (raw.layout !== LAYOUT) {
      problems.push(`${path.relative(root, lockPath)}: references are in the old flat layout (run import-references.mjs to move them into a folder per group or repo)`);
      continue;
    }
    for (const [repo, { skills: imported = [], groups = {} } = {}] of Object.entries(raw.references)) {
      for (const name of imported) {
        if (!fs.existsSync(path.join(refDir(path.join(skillsDir, skill), repo, groups[name], name), 'REFERENCE.md')))
          problems.push(`${path.relative(root, lockPath)}: '${name}' from ${repo} is missing in references/ (run import-references.mjs)`);
      }
    }
  }
  for (const p of problems) console.error(`\x1b[31m✘\x1b[0m ${p}`);
  if (!problems.length) console.log('\x1b[32m✔\x1b[0m imported references match their lockfiles');
  process.exit(problems.length ? 1 : 0);
}
const { force, 'dry-run': dryRun } = opts;
const interactive = process.stdin.isTTY && !opts['no-input'] && !dryRun;
const toRemove = new Set(opts.remove);
// File changes are queued and applied only after every repo was fetched and every --remove matched, so a failure
// (or --dry-run) leaves the working tree untouched.
const writes = [];
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), 'import-references-'));
const git = (...args) =>
  new Promise((resolve, reject) =>
    execFile('git', args, { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, out, errOut) => (err ? reject(new Error(errOut || err.message)) : resolve(out.trim()))),
  );

// Shows "  <spinner> <label>" while work runs (TTY only), then clears the line.
const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const spin = async (label, work) => {
  if (!process.stdout.isTTY) return work();
  let i = 0;
  const draw = () => process.stdout.write(`\r  \x1b[34m${frames[i++ % frames.length]}\x1b[0m ${label}`);
  draw();
  const timer = setInterval(draw, 100);
  try {
    return await work();
  } finally {
    clearInterval(timer);
    process.stdout.write('\r\x1b[K');
  }
};

const toRegex = (pattern) =>
  new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('(.*)') + '$');

const description = (skillMd) => {
  const front = fs.readFileSync(skillMd, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const m = front.match(/^description:[ \t]*(.*)\r?\n?((?:[ \t]+.*(?:\r?\n|$))*)/m);
  if (!m) return '';
  // Single line, or a folded/literal block (">-", "|") or plain continuation lines indented below the key.
  const value = /^[>|][-+]?$/.test(m[1].trim()) ? m[2] : `${m[1]}\n${m[2]}`;
  return value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(' ').replace(/^(["'])(.*)\1$/, '$2');
};

// Asks a y/N question on the terminal; without one (piped/CI) or with --no-input the answer is no.
// Reads answers through one buffered line iterator: rl.question() drops lines typed ahead.
let rl, answers;
const confirm = async (question) => {
  if (!interactive) return false;
  rl ??= readline.createInterface({ input: process.stdin });
  answers ??= rl[Symbol.asyncIterator]();
  process.stdout.write(question);
  const { value = '' } = await answers.next();
  return /^y(es)?$/i.test(value.trim());
};

// Folders (relative to repo) that hold skill folders, e.g. ".agents/skills".
const skillFolders = (repo) => [
  ...new Set(
    fs.readdirSync(repo, { recursive: true })
      .filter((f) => path.basename(f) === 'SKILL.md' && !f.split(path.sep).includes('.git'))
      .map((f) => path.dirname(path.dirname(f)) || '.'),
  ),
];

// Files under dir, recursively, relative to it.
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();

// Whether the imported copy at dest already matches the skill folder at from (SKILL.md is REFERENCE.md in dest).
const unchanged = (from, dest) => {
  if (!fs.existsSync(dest)) return false;
  const want = filesIn(from).map((f) => [f, f === 'SKILL.md' ? 'REFERENCE.md' : f]);
  const have = filesIn(dest);
  return want.length === have.length && want.every(([f, t]) => have.includes(t) && fs.readFileSync(path.join(from, f)).equals(fs.readFileSync(path.join(dest, t))));
};

// Names of the direct subfolders of dir that hold a SKILL.md (or another file name).
const skillsIn = (dir, file = 'SKILL.md') =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, file)))
    : [];
const subfolders = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);

let listed = false; // whether any repo was fetched, so its skills are listed with the marks below
try {
  for (const skill of fs.readdirSync(skillsDir)) {
    const dir = path.join(skillsDir, skill);
    const cfgPath = path.join(dir, '.import-references.json');
    if (!fs.existsSync(cfgPath)) continue;
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const lockPath = path.join(dir, '.import-references.lockfile.json');
    const raw = fs.existsSync(lockPath) ? JSON.parse(fs.readFileSync(lockPath, 'utf8')) : {};
    // Repos are under "references"; lockfiles from before it had them at the top level (a repo is never "references").
    const locked = raw.references ?? raw;
    const lock = { ...locked };
    const relayout = fs.existsSync(lockPath) && raw.layout !== LAYOUT;
    const mdPath = path.join(dir, 'SKILL.md');
    const md = fs.readFileSync(mdPath, 'utf8');
    if (!/<references>[\s\S]*?<\/references>/.test(md)) {
      console.error(`${skill}:\n  \x1b[31m✘\x1b[0m SKILL.md has no <references></references> placeholder to list the imported skills in`);
      process.exitCode = 1;
      continue;
    }
    let changed = false;
    let failed = false;
    console.log(`${skill}:`);
    if (cfg.list !== raw.list) {
      // Only changes how <references> is written, so no repo needs fetching for it.
      changed = true;
      console.log(`  \x1b[32m✔\x1b[0m list: ${cfg.list ?? 'descriptions'}`);
    }

    for (const [i, ref] of cfg.references.entries()) {
      const url = ref.repo.includes(':') ? ref.repo : `https://github.com/${ref.repo}.git`;
      const label = `${ref.repo.includes(':') ? 'Git' : 'GitHub'}: ${ref.repo}`;
      const src = path.join(tmp, `${skill}-${i}`);
      try {
        const { latest, cloned } = await spin(label, async () => {
          const latest = (await git('ls-remote', url, 'HEAD')).split('\t')[0];
          if (!latest) throw new Error(`no HEAD in ${url}`);
          if (!force && !relayout && latest === locked[ref.repo]?.sha && JSON.stringify(ref.skills) === JSON.stringify(locked[ref.repo].config)) return { latest };
          await git('clone', '--quiet', '--depth', '1', url, src);
          return { latest, cloned: true };
        });
        const source = `${label} @ ${latest.slice(0, 7)}`;
        if (!cloned) {
          console.log(`  \x1b[32m✔\x1b[0m ${source} (up to date)`);
          continue;
        }
        // Name in references/ -> { from: its folder in the clone, group }. A string entry is a name pattern in the repo's skills/ folder.
        const found = new Map();
        const excluded = new Map(); // name -> group
        for (const entry of ref.skills) {
          const { directory = 'skills', name, rename, group, exclude = [] } = typeof entry === 'string' ? { name: entry } : entry;
          const re = toRegex(name);
          const skip = exclude.map(toRegex);
          const inDir = skillsIn(path.join(src, directory));
          if (!inDir.length) {
            const where = skillFolders(src);
            throw new Error(
              `No skills in '${directory}/' in the repo` +
                (where.length ? `. Skills were found in: ${where.map((d) => `'${d}'`).join(', ')}` : '. The repo has no SKILL.md files.') +
                (typeof entry === 'string' ? `\nA plain string looks in 'skills/'. Use { "directory": "...", "name": "${name}" } for another folder.` : ''),
            );
          }
          const all = inDir.filter((n) => re.test(n));
          const matched = all.filter((n) => !skip.some((x) => x.test(n)));
          if (!matched.length)
            throw new Error(
              all.length
                ? `Every skill in '${directory}/' that matches '${name}' is excluded: ${all.join(', ')}`
                : `No skill in '${directory}/' matches '${name}'. Available: ${inDir.join(', ')}`,
            );
          for (const n of all) if (!matched.includes(n)) excluded.set(rename ? n.replace(re, rename) : n, group);
          for (const n of matched) {
            const as = rename ? n.replace(re, rename) : n;
            const from = path.join(src, directory, n);
            if (!as || /[\\/]/.test(as) || as.startsWith('.')) throw new Error(`'${n}' renamed to '${as}', which isn't a valid folder name`);
            if (found.has(as) && found.get(as).from !== from) throw new Error(`Two skills would be named '${as}'; give one of them another name with "rename"`);
            found.set(as, { from, group });
          }
        }
        const names = [...found.keys()];
        const before = new Set(locked[ref.repo]?.skills ?? []);
        changed = listed = true;
        console.log(`  \x1b[32m✔\x1b[0m ${source}`);
        for (const [name, { from, group }] of found) {
          const dest = refDir(dir, ref.repo, group, name);
          const old = locked[ref.repo]?.groups?.[name];
          // Moved: the old layout, or a changed group (an ungrouped skill sits in the repo's folder).
          const moved = [flatDir(dir, name), refDir(dir, ref.repo, old, name)].filter((d) => d !== dest && fs.existsSync(path.join(d, 'REFERENCE.md')));
          if (!before.has(name)) console.log(`    \x1b[32m+\x1b[0m ${name}`);
          else if (!moved.length && unchanged(from, dest)) {
            console.log(`    \x1b[2m= ${name}\x1b[0m`);
            continue;
          } else console.log(`    \x1b[32m✔\x1b[0m ${name}${moved.length ? ` (moved to references/${path.relative(path.join(dir, 'references'), dest)})` : ''}`);
          writes.push(() => {
            for (const d of moved) fs.rmSync(d, { recursive: true, force: true });
            fs.rmSync(dest, { recursive: true, force: true });
            fs.cpSync(from, dest, { recursive: true });
            // Renamed so installers that search subfolders for SKILL.md (skillshare) don't install references as skills.
            fs.renameSync(path.join(dest, 'SKILL.md'), path.join(dest, 'REFERENCE.md'));
          });
        }

        // In the lockfile but not found now: remove only if the user agrees, otherwise keep tracking it.
        const kept = [];
        for (const name of before) {
          if (found.has(name)) continue;
          const group = locked[ref.repo]?.groups?.[name];
          const dest = refDir(dir, ref.repo, group, name);
          const flat = flatDir(dir, name);
          const where = fs.existsSync(path.join(flat, 'REFERENCE.md')) ? flat : dest;
          const key = `${skill}/${name}`;
          if (excluded.has(name)) {
            toRemove.delete(key);
            writes.push(() => fs.rmSync(where, { recursive: true, force: true }));
            console.log(`    \x1b[31m-\x1b[0m ${name} (excluded${dryRun ? ', would be removed' : ''})`);
            continue;
          }
          const md = path.join(where, 'REFERENCE.md');
          console.log(`    \x1b[33m?\x1b[0m ${name} is no longer in the repo`);
          console.log(`      ${(fs.existsSync(md) && description(md)) || '(no description)'}`);
          if (toRemove.delete(key) || (await confirm('      Remove it? [y/N] '))) {
            writes.push(() => fs.rmSync(where, { recursive: true, force: true }));
            console.log(`    \x1b[31m-\x1b[0m ${name}${dryRun ? ' (would be removed)' : ''}`);
          } else {
            if (!interactive) console.log(`      ${dryRun ? 'would be kept' : 'kept'} (to remove it, run with --remove ${key})`);
            kept.push(name);
            // Kept from the old flat layout: move it into its folder.
            if (where !== dest) writes.push(() => {
              fs.mkdirSync(path.dirname(dest), { recursive: true });
              fs.renameSync(where, dest);
            });
          }
        }
        const groups = Object.fromEntries([
          ...kept.map((n) => [n, locked[ref.repo]?.groups?.[n]]),
          ...[...found].map(([n, { group }]) => [n, group]),
        ].filter(([, g]) => g).sort());
        const excludedGroups = Object.fromEntries([...excluded].filter(([n]) => !found.has(n)).map(([n, g]) => [n, g ?? null]).sort());
        lock[ref.repo] = {
          sha: latest,
          config: ref.skills,
          skills: [...names, ...kept].sort(),
          ...(Object.keys(groups).length && { groups }),
          ...(Object.keys(excludedGroups).length && { excluded: excludedGroups }),
        };
      } catch (err) {
        console.log(`  \x1b[31m✘\x1b[0m ${label}`);
        console.error(err.message.trim().replace(/^/gm, '    '));
        failed = true;
        break;
      }
    }
    if (failed) {
      process.exitCode = 1;
      continue;
    }
    if (!changed) continue;

    // Names must be unique across repos, since they share references/, and differ from the group names in the list.
    const owners = new Map();
    const clashes = [];
    for (const [repo, { skills = [] }] of Object.entries(lock)) {
      for (const n of skills) {
        if (owners.has(n)) clashes.push(`'${n}' comes from both ${owners.get(n)} and ${repo}; rename one of them`);
        owners.set(n, repo);
      }
    }
    const groupOf = Object.assign({}, ...Object.values(lock).map((l) => l.groups ?? {}));
    for (const g of new Set(Object.values(groupOf))) if (owners.has(g)) clashes.push(`group '${g}' has the same name as a reference; rename one of them`);
    if (clashes.length) {
      for (const c of clashes) console.error(`  \x1b[31m✘\x1b[0m ${c}`);
      process.exitCode = 1;
      continue;
    }

    // Runs after this skill's copies and removals, so the list matches what ends up in references/.
    writes.push(() => {
      const refsDir = path.join(dir, 'references');
      // Folders left empty by moves and removals.
      for (const f of subfolders(refsDir).filter((f) => !fs.readdirSync(path.join(refsDir, f)).length)) fs.rmdirSync(path.join(refsDir, f));
      // name -> its folder under references/, e.g. "pstack/tdd".
      const pathOf = Object.fromEntries(
        subfolders(refsDir).flatMap((f) => skillsIn(path.join(refsDir, f), 'REFERENCE.md').map((n) => [n, `${f}/${n}`])),
      );
      const all = Object.keys(pathOf).sort((a, b) => a.localeCompare(b));
      const namesOnly = cfg.list === 'names';
      const item = (name) => (namesOnly ? name : `[${name}](references/${pathOf[name]}/REFERENCE.md): ${description(path.join(refsDir, pathOf[name], 'REFERENCE.md'))}`);
      const repoUrl = (repo) => (repo.includes(':') ? repo : `https://github.com/${repo}`);
      const repoOf = {};
      for (const [repo, l] of Object.entries(lock)) for (const n of [...(l.skills ?? []), ...Object.keys(l.excluded ?? {})]) repoOf[n] = repoUrl(repo);
      const urls = (names) => {
        const u = [...new Set(names.map((n) => repoOf[n]).filter(Boolean))];
        return u.length ? ` (${u.join(', ')})` : '';
      };
      // Ungrouped first, each with its repo URL, then "- <group> (<repo URL>)" with its names indented below.
      const render = (names, groupOf, item) => {
        let out = '';
        for (const n of names.filter((n) => !groupOf[n])) {
          const line = item(n);
          const colon = line.indexOf(': ');
          out += `- ${colon < 0 ? line + urls([n]) : line.slice(0, colon) + urls([n]) + line.slice(colon)}\n`;
        }
        for (const g of [...new Set(names.map((n) => groupOf[n]).filter(Boolean))].sort((a, b) => a.localeCompare(b))) {
          const members = names.filter((n) => groupOf[n] === g);
          out += `- ${g}${urls(members)}\n` + members.map((n) => `  - ${item(n)}\n`).join('');
        }
        return out;
      };
      const intro = namesOnly ? '' : 'Read the matching reference when the task fits its description (Note: references/SKILL.md has been renamed to references/REFERENCE.md):\n';
      const excludedOf = Object.assign({}, ...Object.values(lock).map((l) => l.excluded ?? {}));
      const excludedNames = Object.keys(excludedOf).sort((a, b) => a.localeCompare(b));
      fs.writeFileSync(
        mdPath,
        md
          .replace(/<references>[\s\S]*?<\/references>/, () => `<references>\n${intro}${render(all, groupOf, item)}</references>`)
          .replace(/<excluded_references>[\s\S]*?<\/excluded_references>/, () => `<excluded_references>\n${render(excludedNames, excludedOf, (n) => n)}</excluded_references>`),
      );
      fs.writeFileSync(lockPath, JSON.stringify({ layout: LAYOUT, ...(cfg.list && { list: cfg.list }), references: lock }, null, 2) + '\n');
    });
  }
  if (listed) console.log('\x1b[2mSkills: + added, ✔ updated, = unchanged, ? no longer in the repo, - removed\x1b[0m');
  for (const key of toRemove) {
    console.error(`\x1b[31m✘\x1b[0m --remove ${key}: not a skill that is no longer in its repo (or its repo was up to date and not fetched; add --force)`);
    process.exitCode = 1;
  }
  if (process.exitCode) console.error('Nothing written: fix the errors above and rerun.');
  else if (dryRun) console.log('Dry run: nothing written.');
  else writes.forEach((write) => write());
} catch (err) {
  console.error(`\x1b[31m✘\x1b[0m ${err.message}`);
  process.exitCode = 1;
} finally {
  rl?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
