#!/usr/bin/env node
// Usage: node <apm-package skill>/scripts/check-dependencies.mjs
//
// Checks every entry under dependencies.apm in apm.yml for a newer version, without running `apm install`. It asks the
// source repo with git, so it works for any host git can reach with your credentials (GitHub, Azure DevOps, ...).
//
//   #<x.y.z tag>   compares with the newest x.y.z tag in the repo, and the newest within the same major version.
//   #<commit sha>  compares with the tip of the default branch and counts the commits since the pin that touch the
//                  dependency's subdirectory (all commits for a whole-repo dependency). Fetches the history without
//                  file contents into a temporary folder.
//   #<branch>, no ref, local path   nothing to compare: APM follows the branch (or the folder) on every install.
//
// For each dependency that can be updated, prints the entry to put in apm.yml instead. Changes nothing.
// Exits 1 when a dependency can be updated or couldn't be checked, so CI can use it; otherwise 0.
//
// Limits: only the string form of an entry (`- owner/repo[/path][#ref]`, a host prefix or a clone URL); object-form
// entries (`- git: ...`) are listed as not checked. On hosts other than GitHub and Azure DevOps, the first two path
// segments are taken as the repo, so a nested GitLab group with a subdirectory is misread.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) {
  // The header comment is the help text.
  console.log(fs.readFileSync(import.meta.filename, 'utf8').match(/^#!.*\n((?:\/\/.*\n)+)/)[1].replace(/^\/\/ ?/gm, '').trimEnd());
  process.exit(0);
}
const fail = (msg) => {
  console.error(`\x1b[31m✘\x1b[0m ${msg}`);
  process.exit(1);
};
// No credential prompts: a repo git can't read fails as "couldn't check" instead of hanging.
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const root = git('rev-parse', '--show-toplevel');
const apmYml = path.join(root, 'apm.yml');
if (!fs.existsSync(apmYml)) fail('no apm.yml at the repo root');

// The list items under `dependencies:` > `apm:`, up to the next key at the same or a lower indent.
const lines = fs.readFileSync(apmYml, 'utf8').replace(/\r\n/g, '\n').split('\n');
const entries = [];
let inDeps = false, apmIndent = -1;
for (const line of lines) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  const indent = line.length - line.trimStart().length;
  if (indent === 0) { inDeps = /^dependencies:\s*$/.test(line); apmIndent = -1; continue; }
  if (!inDeps) continue;
  if (apmIndent < 0) { if (/^\s*apm:\s*$/.test(line)) apmIndent = indent; continue; }
  if (indent <= apmIndent && !line.trimStart().startsWith('- ')) { apmIndent = -1; continue; }
  const item = line.match(/^\s*-\s+(.*?)\s*(?:\s#\s.*)?$/);
  if (item) entries.push(item[1].replace(/^(['"])(.*)\1$/, '$2'));
}
if (!entries.length) { console.log('No dependencies.apm entries in apm.yml.'); process.exit(0); }

// Splits an entry into the clone URL, the subdirectory inside the repo and the ref.
const parse = (entry) => {
  const [spec, ref = ''] = entry.split('#');
  if (/^(\.{1,2}|~)?[\\/]/.test(spec)) return { kind: 'local' };
  if (/^(https?|ssh):\/\/|^git@/.test(spec)) return { url: spec, sub: '', ref };
  let segs = spec.split('/');
  const host = segs[0].includes('.') ? segs.shift() : 'github.com';
  const gitAt = segs.indexOf('_git');
  const repoLen = gitAt >= 0 ? gitAt + 2 : 2;
  if (segs.length < repoLen) return { kind: 'unknown' };
  return { url: `https://${host}/${segs.slice(0, repoLen).join('/')}${gitAt >= 0 ? '' : '.git'}`, sub: segs.slice(repoLen).join('/'), ref };
};

const semver = (tag) => tag.match(/^v?(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number);
const newer = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

let attention = 0;
for (const entry of entries) {
  const dep = entry.startsWith('git:') ? { kind: 'object' } : parse(entry);
  const say = (mark, text) => console.log(`${mark} ${entry}\n    ${text}`);
  try {
    if (dep.kind === 'local') { say('·', 'local path, nothing to check'); continue; }
    if (dep.kind === 'object') { say('?', 'object form, not checked: check its ref by hand'); attention++; continue; }
    if (dep.kind === 'unknown') { say('?', "can't tell the repo from this entry"); attention++; continue; }
    const base = entry.split('#')[0];

    if (semver(dep.ref)) {
      const tags = git('ls-remote', '--tags', '--refs', dep.url).split('\n').map((l) => l.split('refs/tags/')[1]).filter((t) => t && semver(t));
      const current = semver(dep.ref);
      const sorted = tags.sort((a, b) => newer(semver(b), semver(a)));
      const latest = sorted[0];
      const sameMajor = sorted.find((t) => semver(t)[0] === current[0]);
      if (!latest || newer(semver(latest), current) <= 0) { say('\x1b[32m✔\x1b[0m', `${dep.ref} is the newest tag`); continue; }
      attention++;
      let text = `newest tag: ${latest} → ${base}#${latest}`;
      if (sameMajor && sameMajor !== latest && newer(semver(sameMajor), current) > 0) text += `\n    newest ${current[0]}.x: ${sameMajor} → ${base}#${sameMajor}`;
      say('\x1b[33m↑\x1b[0m', text);
      continue;
    }

    if (/^[0-9a-f]{7,40}$/.test(dep.ref)) {
      const head = git('ls-remote', dep.url, 'HEAD').split(/\s/)[0];
      if (head.startsWith(dep.ref)) { say('\x1b[32m✔\x1b[0m', 'pinned to the tip of the default branch'); continue; }
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-deps-'));
      try {
        git('-C', tmp, 'init', '-q');
        git('-C', tmp, 'fetch', '-q', '--filter=blob:none', dep.url, 'HEAD');
        const range = `${dep.ref}..FETCH_HEAD`;
        const log = git('-C', tmp, 'log', '--format=%h %ad %s', '--date=short', range, ...(dep.sub ? ['--', dep.sub] : []));
        if (!log) { say('\x1b[32m✔\x1b[0m', `no changes in ${dep.sub || 'the repo'} since the pin (tip is ${head.slice(0, 7)})`); continue; }
        attention++;
        const commits = log.split('\n');
        say('\x1b[33m↑\x1b[0m', `${commits.length} commit(s) touching ${dep.sub || 'the repo'} since the pin → ${base}#${head}\n      ${commits.slice(0, 5).join('\n      ')}${commits.length > 5 ? '\n      ...' : ''}`);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
      continue;
    }

    say('·', dep.ref ? `follows branch ${dep.ref}, nothing to compare` : 'no ref: follows the default branch, nothing to compare');
  } catch (err) {
    attention++;
    say('\x1b[31m✘\x1b[0m', `couldn't check: ${(err.stderr?.toString() || err.message).trim().split('\n')[0]}`);
  }
}
process.exit(attention ? 1 : 0);
