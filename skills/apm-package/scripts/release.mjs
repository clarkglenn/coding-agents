#!/usr/bin/env node
// Releases a new version of an APM package: a version bump in apm.yml and an annotated tag v<version>.
// Run it from anywhere inside the package's git repo, starting on the default branch with a clean working tree.
//
//   release.mjs patch|minor|major|<x.y.z>
//     On a release/v<version> branch: run the --prepare command (if any), rebuild generic/skills/, generic/agents/ and generic/hooks/ (only those the repo has)
//     and run verify.mjs, and commit what changed. Then turn "## Unreleased" in CHANGELOG.md (if the repo has one)
//     into the version's heading, bump version: in apm.yml and the "#v<old>" and "#^<old>" install refs in README.md (if any),
//     commit, push the branch and open a pull request: with gh on GitHub, with `az repos pr create` on Azure DevOps
//     (needs the azure-devops extension), and on other hosts it only pushes and tells you to open one.
//
//   release.mjs tag
//     After that pull request is merged: tag its merge commit v<version> (looked up with gh or az; it must be on the
//     remote default branch) and push the tag.
//
//   release.mjs patch|minor|major|<x.y.z> --direct
//     For repos where you push to the default branch yourself: do all of the above on the default branch instead of a
//     release branch, tag the bump commit, and push the branch and the tag. No pull request.
//
//   release.mjs
//     Shows a menu of the above, with the versions each choice gives (needs a terminal).
//
//   --prepare "<command>"   Shell command run on the release branch before the build and verify, for repo-specific
//                           steps (refreshing vendored files, generating docs, ...). What it changes is committed.
//   --no-input              Never asks (for agents and CI): no menu, so a bump or tag argument is required.
//
// Stops before creating the branch if CHANGELOG.md exists and has nothing under "## Unreleased".
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';

let opts, positionals;
try {
  ({ values: opts, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'no-input': { type: 'boolean' },
      direct: { type: 'boolean' },
      prepare: { type: 'string' },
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

const fail = (msg) => {
  console.error(`\x1b[31m✘\x1b[0m ${msg}`);
  process.exit(1);
};
let root;
try {
  root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
} catch {
  fail('run this inside the package\'s git repo');
}
// On Windows, tools installed as .cmd shims (az, often apm and gh) can't be spawned without a shell, so go through
// cmd.exe there and quote the arguments for it.
const win = process.platform === 'win32';
const spawn = (cmd, args, options) =>
  win
    ? execFileSync(cmd, args.map((a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replaceAll('"', '""')}"` : a)), { ...options, shell: true })
    : execFileSync(cmd, args, options);
const run = (cmd, ...args) => spawn(cmd, args, { cwd: root, stdio: 'inherit' });
const out = (cmd, ...args) => spawn(cmd, args, { cwd: root, encoding: 'utf8' }).trim();
// Text files keep their line endings (CRLF in a Windows checkout); the parsing below works on LF.
const readText = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const writeText = (file, text) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').includes('\r\n') ? text.replaceAll('\n', '\r\n') : text);
const script = (name) => path.join(import.meta.dirname, name);
const apmYml = path.join(root, 'apm.yml');
const readme = path.join(root, 'README.md');
const changelog = path.join(root, 'CHANGELOG.md');
if (!fs.existsSync(apmYml)) fail('no apm.yml at the repo root');
const version = () => readText(apmYml).match(/^version:[ \t]*(\d+\.\d+\.\d+)[ \t]*$/m)?.[1] ?? fail('no x.y.z version: in apm.yml');

// The "## Unreleased" section of CHANGELOG.md: the text around it and its trimmed body.
const unreleased = () => {
  const text = readText(changelog);
  const start = text.indexOf('## Unreleased\n');
  if (start < 0) fail('no "## Unreleased" section in CHANGELOG.md; add one above the newest version, with what changed');
  const next = text.indexOf('\n## ', start);
  const end = next < 0 ? text.length : next + 1;
  return { before: text.slice(0, start), body: text.slice(start + '## Unreleased\n'.length, end).trim(), after: text.slice(end) };
};

// Where pull requests are opened, from the origin URL.
const originUrl = out('git', 'remote', 'get-url', 'origin');
const host = /github\.com/.test(originUrl) ? 'github' : /dev\.azure\.com|visualstudio\.com/.test(originUrl) ? 'azure' : 'other';
const base = (() => {
  try {
    return out('git', 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '');
  } catch {
    return 'main'; // origin/HEAD not set (fix with `git remote set-head origin -a`); main is the usual default
  }
})();

const usage = 'usage: release.mjs patch|minor|major|<x.y.z>|tag [--direct] [--prepare "<command>"] [--no-input]';
const interactive = process.stdin.isTTY && !opts['no-input'];
const ask = async (question) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim();
  rl.close();
  return answer;
};
let [arg] = positionals;
if (!arg && !interactive) fail(usage);

// Both steps start from a clean default branch that matches origin.
if (out('git', 'branch', '--show-current') !== base) fail(`switch to ${base} first`);
if (out('git', 'status', '--porcelain')) fail('working tree is not clean');
run('git', 'pull', '--rebase', '--quiet');

const current = version();
const [major, minor, patch] = current.split('.').map(Number);
const bumps = { patch: `${major}.${minor}.${patch + 1}`, minor: `${major}.${minor + 1}.0`, major: `${major + 1}.0.0` };

// No argument: pick from a menu (after the pull, so the versions shown are current).
if (!arg) {
  const choices = [...Object.entries(bumps).map(([k, v]) => [k, `${k.padEnd(5)}  ${current} → ${v}`]), ['tag', `tag    v${current} (after the release pull request is merged)`]];
  choices.forEach(([, label], i) => console.log(`  ${i + 1}) ${label}`));
  const answer = await ask(`Release [1-${choices.length}, or x.y.z]: `);
  arg = choices[Number(answer) - 1]?.[0] ?? answer;
  if (!arg) fail(usage);
}

const tagExists = (tag) => out('git', 'tag', '--list', tag) || out('git', 'ls-remote', '--tags', 'origin', tag);

if (arg === 'tag') {
  const tag = `v${version()}`;
  if (tagExists(tag)) fail(`${tag} already exists; run the bump step first`);
  // Tag the release pull request's merge commit, not HEAD: later merges and unpushed local commits stay out.
  const branch = `release/${tag}`;
  let pr;
  if (host === 'github') {
    const [found] = JSON.parse(out('gh', 'pr', 'list', '--head', branch, '--state', 'merged', '--json', 'number,mergeCommit'));
    pr = found && { id: found.number, sha: found.mergeCommit?.oid };
  } else if (host === 'azure') {
    pr = JSON.parse(out('az', 'repos', 'pr', 'list', '--detect', 'true', '--source-branch', branch, '--status', 'completed', '--query', '[0].{id: pullRequestId, sha: lastMergeCommit.commitId}', '--output', 'json') || 'null');
  } else {
    fail(`can't look up pull requests on ${originUrl}; tag the merge commit by hand: git tag -a ${tag} -m ${tag} <sha> && git push origin ${tag}`);
  }
  if (!pr?.sha) fail(`no merged pull request from ${branch}; merge it first`);
  try {
    out('git', 'merge-base', '--is-ancestor', pr.sha, `origin/${base}`);
  } catch {
    fail(`the merge commit ${pr.sha.slice(0, 7)} of #${pr.id} is not on origin/${base}`);
  }
  run('git', 'tag', '-a', tag, '-m', tag, pr.sha);
  run('git', 'push', 'origin', tag);
  console.log(`\x1b[32m✔\x1b[0m released ${tag} at ${pr.sha.slice(0, 7)} (merge of #${pr.id})`);
  process.exit(0);
}

const next = bumps[arg] ?? (/^\d+\.\d+\.\d+$/.test(arg) ? arg : fail(`'${arg}' is not patch, minor, major, x.y.z or tag`));
// Numeric triple compare, no pre-release/build metadata; add when a release needs them.
const cmp = (a, b) => a.split('.').map(Number).reduce((r, n, i) => r || n - b.split('.').map(Number)[i], 0);
if (cmp(next, current) <= 0) fail(`${next} is not newer than ${current}`);
const tag = `v${next}`;
if (tagExists(tag)) fail(`${tag} already exists`);
if (fs.existsSync(changelog) && !unreleased().body) fail('nothing under "## Unreleased" in CHANGELOG.md; add what changed first');

const branch = opts.direct ? base : `release/${tag}`;
if (!opts.direct) run('git', 'switch', '--quiet', '-c', branch);
const undo = opts.direct ? `git reset --hard origin/${base}` : `switch back to ${base} and delete ${branch}`;

try {
  if (opts.prepare) execSync(opts.prepare, { cwd: root, stdio: 'inherit' });
  run(process.execPath, script('build.mjs'));
  run(process.execPath, script('verify.mjs'));
} catch {
  fail(`prepare, build or verify failed; fix it and finish by hand, or ${undo}`);
}
if (out('git', 'status', '--porcelain')) {
  run('git', 'add', '-A');
  run('git', 'commit', '--quiet', '-m', `chore: prepare ${tag}`);
}

const changed = ['apm.yml'];
let notes = '';
if (fs.existsSync(changelog)) {
  const { before, body, after } = unreleased();
  notes = body;
  const date = new Date().toISOString().slice(0, 10);
  writeText(changelog, `${before}## ${tag} - ${date}\n\n${body}\n\n${after}`.replace(/\n+$/, '\n'));
  changed.push('CHANGELOG.md');
}
writeText(apmYml, readText(apmYml).replace(/^(version:[ \t]*)\d+\.\d+\.\d+/m, `$1${next}`));
if (fs.existsSync(readme)) {
  writeText(readme, readText(readme).replaceAll(`#v${current}"`, `#${tag}"`).replaceAll(`#^${current}"`, `#^${next}"`));
  changed.push('README.md');
}
run('git', 'add', ...changed);
run('git', 'commit', '--quiet', '-m', `chore: release ${tag}`);

if (opts.direct) {
  run('git', 'tag', '-a', tag, '-m', tag);
  run('git', 'push', '--quiet', 'origin', base, tag);
  console.log(`\x1b[32m✔\x1b[0m released ${tag} on ${base}`);
  process.exit(0);
}

run('git', 'push', '--quiet', '-u', 'origin', branch);
const title = `chore: release ${tag}`;
const body = [
  `Releases ${tag} (${current} → ${next}). After merging, tag it from ${base} with \`release.mjs tag\`.`,
  notes && `## What's in ${tag}\n\n${notes}`,
].filter(Boolean).join('\n\n');
try {
  if (host === 'github') run('gh', 'pr', 'create', '--base', base, '--title', title, '--body', body);
  else if (host === 'azure') run('az', 'repos', 'pr', 'create', '--detect', 'true', '--source-branch', branch, '--target-branch', base, '--title', title, '--description', body, '--output', 'table');
  else {
    console.log(`\x1b[33m!\x1b[0m pushed ${branch}; open a pull request from it to ${base} by hand, then run release.mjs tag after the merge`);
    process.exit(0);
  }
} catch {
  fail(`pushed ${branch}, but opening the pull request failed; open it by hand (or fix the CLI login and rerun only that command)`);
}
console.log(`\x1b[32m✔\x1b[0m opened the release pull request; after it is merged, run release.mjs tag on ${base}`);
