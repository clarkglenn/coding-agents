#!/usr/bin/env node
// Usage: node <apm-package skill>/scripts/update-notice.mjs <owner>/<repo> [--name <name>] [--changelog-url <url>|none]
//          [--compare-url <url with {old} and {new}>|none]
//
// Writes .apm/hooks/check-updates.json: a SessionStart hook (tagged apm-specific) that runs `apm outdated -g` at
// startup and, only when <owner>/<repo> is outdated, shows the user both versions, the update command and links to
// the changelog and to the changes between the two tags. Rerun it to change the hook; don't edit the file by hand.
//
//   command          POSIX shell: macOS, Linux, WSL, and Claude Code on Windows (which runs hooks in Git Bash).
//   commandWindows   Codex on Windows runs this instead, through cmd.exe: it runs the same check in Git Bash
//                    (Program Files or the per-user install), and without Git Bash tells the user to install Git for
//                    Windows or run the agent in WSL. The bash command is passed base64-encoded, so no quoting
//                    survives cmd.exe.
//
// --name           name shown in the notice (default: <repo>)
// --changelog-url  default https://github.com/<owner>/<repo>/blob/main/CHANGELOG.md if the repo has a CHANGELOG.md,
//                  otherwise none
// --compare-url    default https://github.com/<owner>/<repo>/compare/{old}...{new}; for Azure DevOps use
//                  https://dev.azure.com/<org>/<project>/_git/<repo>/branchCompare?baseVersion=GT{old}&targetVersion=GT{new}
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const fail = (msg) => {
  console.error(`\x1b[31m✘\x1b[0m ${msg}`);
  process.exit(1);
};
let opts, positionals;
try {
  ({ values: opts, positionals } = parseArgs({
    allowPositionals: true,
    options: { name: { type: 'string' }, 'changelog-url': { type: 'string' }, 'compare-url': { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  }));
} catch (err) {
  fail(err.message);
}
if (opts.help) {
  // The header comment is the help text.
  console.log(fs.readFileSync(import.meta.filename, 'utf8').match(/^#!.*\n((?:\/\/.*\n)+)/)[1].replace(/^\/\/ ?/gm, '').trimEnd());
  process.exit(0);
}
const [pkg] = positionals;
if (!/^[\w.-]+\/[\w.-]+$/.test(pkg ?? '')) fail('usage: update-notice.mjs <owner>/<repo> [--name <name>] [--changelog-url <url>|none] [--compare-url <url>|none]');
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const repo = pkg.split('/')[1];
const name = opts.name ?? repo;
const pick = (value, fallback) => (value === 'none' ? null : (value ?? fallback));
const changelog = pick(opts['changelog-url'], fs.existsSync(path.join(root, 'CHANGELOG.md')) ? `https://github.com/${pkg}/blob/main/CHANGELOG.md` : null);
const compare = pick(opts['compare-url'], `https://github.com/${pkg}/compare/{old}...{new}`);

// Text inside an awk string literal that prints JSON: escape for JSON, then for awk; no single quotes (shell).
const lit = (text) => {
  if (/['\n]/.test(text)) fail(`can't put ${JSON.stringify(text)} in the hook`);
  return JSON.stringify(text).slice(1, -1).replaceAll('\\', '\\\\').replaceAll('"', '\\"');
};
const nl = '\\\\n'; // JSON newline escape, as written in awk source
let message = `"${lit(`⚠️ ${name} APM package is outdated: `)}" $3 "${lit(' → ')}" $4 "${nl}${lit('To update, run:')}${nl}${lit('    ! ')}" cmd "`;
if (changelog) message += `${nl}${lit(`Changelog: ${changelog}`)}`;
if (compare) message += `${nl}${lit('All changes: ')}" ${compare.split(/(\{old\}|\{new\})/).map((part) => (part === '{old}' ? '$3' : part === '{new}' ? '$4' : `"${lit(part)}"`)).join(' ')} "`;
message += '"';
// `-y`: a `!` command in the agent can't answer apm update's confirmation prompt.
// A new major is outside the user's ^range, so `apm update` won't fetch it: show a reinstall with the new range.
// Compares majors only; a 0.x minor bump (also outside ^0.y) still shows `apm update`.
const pick_cmd = `m3 = $3; m4 = $4; sub(/^v/, "", m3); sub(/^v/, "", m4); sub(/\\..*/, "", m3); sub(/\\..*/, "", m4); `
  + `cmd = (m3 == m4) ? "${lit(`apm update ${pkg} -g -y`)}" : "${lit(`apm install -g "${pkg}#^`)}" m4 "${lit('.0.0"')}";`;
const regex = pkg.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const command = `COLUMNS=250 apm outdated -g 2>/dev/null | awk -F'|' '$2 ~ /^ *${regex} *$/ && $5 ~ /outdated/ { gsub(/ /, "", $3); gsub(/ /, "", $4); ${pick_cmd} print "{\\"systemMessage\\": \\"" ${message} "\\"}" }'; exit 0`;

// cmd.exe: quoted strings protect | and &; the message has no parentheses, which would end the if/else block.
const b64 = Buffer.from(command).toString('base64');
const bashes = ['%ProgramFiles%\\Git\\bin\\bash.exe', '%LOCALAPPDATA%\\Programs\\Git\\bin\\bash.exe'];
const runIn = (bash) => `"${bash}" -c "echo ${b64} | base64 -d | bash"`;
const noBash = `echo {"systemMessage": "${JSON.stringify(`The ${name} update check needs Git Bash or WSL on Windows: install Git for Windows, or run the agent in WSL.`).slice(1, -1)}"}`;
const commandWindows = `if exist "${bashes[0]}" (${runIn(bashes[0])}) else if exist "${bashes[1]}" (${runIn(bashes[1])}) else (${noBash})`;

const hook = {
  metadata: { tags: 'apm-specific' },
  hooks: {
    SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', timeout: 30, statusMessage: `Check for ${name} updates`, command, commandWindows }] }],
  },
};
const file = path.join(root, '.apm', 'hooks', 'check-updates.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `${JSON.stringify(hook, null, 2)}\n`);
console.log(`\x1b[32m✔\x1b[0m wrote ${path.relative(root, file)} for ${pkg}`);
