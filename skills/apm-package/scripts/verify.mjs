#!/usr/bin/env node
// Usage: node <apm-package skill>/scripts/verify.mjs   (from anywhere inside the package's git repo)
//
// Checks an APM package before a release, without changing anything:
//   - every file under .apm/ passes `apm audit --file` (hidden Unicode); needs `apm` on PATH
//   - every skill's SKILL.md and every agent has front matter whose name matches its folder/file, and a description
//   - every hook file in .apm/hooks/ is valid JSON, and every base64 command in a commandWindows (written by
//     update-notice.mjs) decodes to that handler's command, so the unreadable copy can't drift from the readable one
// Exits 1 if anything fails.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  // The header comment is the help text.
  console.log(fs.readFileSync(import.meta.filename, 'utf8').match(/^#!.*\n((?:\/\/.*\n)+)/)[1].replace(/^\/\/ ?/gm, '').trimEnd());
  process.exit(0);
}

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const apmDir = path.join(root, '.apm');
const rel = (p) => path.relative(root, p);
const problems = [];

const audit = (file) =>
  new Promise((resolve) =>
    // On Windows apm may be a .cmd shim, which needs a shell.
    process.platform === 'win32'
      ? execFile('apm', ['audit', '--file', `"${file}"`], { shell: true }, (err, out) => resolve(err ? `${out}`.trim() || err.message : null))
      : execFile('apm', ['audit', '--file', file], (err, out) => resolve(err ? `${out}`.trim() || err.message : null)),
  );

const frontMatter = (file) => {
  const front = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (front === undefined) return null;
  return { name: front.match(/^name:[ \t]*(.*)$/m)?.[1].trim(), description: front.match(/^description:[ \t]*\S/m) };
};

const checkFrontMatter = (file, expectedName) => {
  const fm = frontMatter(file);
  if (!fm) return problems.push(`${rel(file)}: no front matter`);
  if (fm.name !== expectedName) problems.push(`${rel(file)}: name is '${fm.name ?? ''}', expected '${expectedName}'`);
  if (!fm.description) problems.push(`${rel(file)}: no description`);
};

// 1. Hidden Unicode in everything that ships.
const files = fs
  .readdirSync(apmDir, { recursive: true })
  .map((f) => path.join(apmDir, f))
  .filter((f) => fs.statSync(f).isFile());
// Each `apm audit` is a ~40 MB Python process. Starting one per file at once (hundreds with imported
// references) exhausted memory and froze the machine, so run at most 8 at a time.
const findings = [];
let next = 0;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (next < files.length) {
      const i = next++;
      findings[i] = await audit(files[i]);
    }
  }),
);
files.forEach((file, i) => {
  if (findings[i]) problems.push(`${rel(file)}: apm audit found an issue\n${findings[i].replace(/^/gm, '    ')}`);
});

// 2. Skills and agents.
const skillsDir = path.join(apmDir, 'skills');
const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir) : [];
for (const skill of skills) {
  const dir = path.join(skillsDir, skill);
  const md = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(md)) {
    problems.push(`${rel(dir)}: no SKILL.md`);
    continue;
  }
  checkFrontMatter(md, skill);
}
const agentsDir = path.join(apmDir, 'agents');
const agents = fs.existsSync(agentsDir) ? fs.readdirSync(agentsDir).filter((f) => f.endsWith('.agent.md')) : [];
for (const agent of agents) checkFrontMatter(path.join(agentsDir, agent), agent.replace(/\.agent\.md$/, ''));

// 3. Hooks parse, and their Windows copies match.
const hooksDir = path.join(apmDir, 'hooks');
const hooks = fs.existsSync(hooksDir) ? fs.readdirSync(hooksDir).filter((f) => f.endsWith('.json')) : [];
for (const hook of hooks) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(hooksDir, hook), 'utf8'));
    const handlers = Object.values(data.hooks ?? {}).flat().flatMap((group) => group.hooks ?? []);
    for (const { command, commandWindows } of handlers) {
      for (const [, b64] of `${commandWindows ?? ''}`.matchAll(/echo ([A-Za-z0-9+/=]+) \| base64 -d/g)) {
        if (Buffer.from(b64, 'base64').toString('utf8') !== command)
          problems.push(`${rel(path.join(hooksDir, hook))}: the base64 command in commandWindows doesn't match command; rerun the script that wrote it`);
      }
    }
  } catch (err) {
    problems.push(`${rel(path.join(hooksDir, hook))}: not valid JSON (${err.message})`);
  }
}

if (problems.length) {
  for (const p of problems) console.error(`\x1b[31m✘\x1b[0m ${p}`);
  process.exitCode = 1;
} else {
  console.log(`\x1b[32m✔\x1b[0m ${files.length} files audited, ${skills.length} skills, ${agents.length} agents and ${hooks.length} hooks checked`);
}
