#!/usr/bin/env node
// Usage: node <apm-package skill>/scripts/build.mjs   (from anywhere inside the package's git repo)
//
// Copies what other installers can use into plain folders under generic/, but only into folders that already exist
// (create one to opt in; leave it out to opt out):
//   generic/skills/  every skill in .apm/skills/, for `npx skills add` and skillshare. Skills tagged team-specific
//            (`metadata: tags: team-specific` in the front matter) are left out, and so are dotfiles (import config,
//            lockfiles).
//   generic/agents/  every agent in .apm/agents/<name>.agent.md, as generic/agents/<name>.md, for skillshare
//            (`skillshare install <owner>/<repo>/generic/agents --kind agent`). Agents tagged team-specific are left out, as for skills.
//   generic/hooks/   every hook file in .apm/hooks/ (Claude Code format), for tools that import hooks, such as
//            `skillshare hooks import --from claude --file generic/hooks/<name>.json`. Hooks tagged apm-specific
//            (`"metadata": { "tags": "apm-specific" }` at the top level of the file) are left out.
// They are build artifacts: their contents are deleted and recreated on every run.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  // The header comment is the help text.
  console.log(fs.readFileSync(import.meta.filename, 'utf8').match(/^#!.*\n((?:\/\/.*\n)+)/)[1].replace(/^\/\/ ?/gm, '').trimEnd());
  process.exit(0);
}

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const split = (value) => (value ?? '').split(',').map((t) => t.trim());
// Empties an existing output folder; returns false (build nothing) when it doesn't exist.
const reset = (dir) => {
  if (!fs.existsSync(dir)) return false;
  for (const entry of fs.readdirSync(dir)) fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
  return true;
};

// Regex, not a YAML parser; reads only `tags:` inside the front matter (comma-separated string per the spec).
const skillTags = (md) => {
  const front = fs.readFileSync(md, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  return split(front.match(/^[ \t]+tags:[ \t]*["']?([^"'\n]*)/m)?.[1]);
};

// Packages built before generic/ had these at the root; they are no longer rebuilt.
for (const old of ['skills', 'agents', 'hooks']) {
  if (fs.existsSync(path.join(root, old)) && !fs.existsSync(path.join(root, 'generic', old)))
    console.warn(`warning: ${old}/ is no longer built; move it to generic/${old}/ (git mv ${old} generic/${old}) and update the install commands in the README`);
}

const skillsSrc = path.join(root, '.apm', 'skills');
const skillsOut = path.join(root, 'generic', 'skills');
if (reset(skillsOut) && fs.existsSync(skillsSrc)) {
  for (const skill of fs.readdirSync(skillsSrc)) {
    const md = path.join(skillsSrc, skill, 'SKILL.md');
    if (!fs.existsSync(md)) continue;
    if (skillTags(md).includes('team-specific')) {
      console.log(`skip generic/skills/${skill} (team-specific)`);
      continue;
    }
    fs.cpSync(path.join(skillsSrc, skill), path.join(skillsOut, skill), { recursive: true, filter: (p) => !path.basename(p).startsWith('.') });
    console.log(`generic/skills/${skill}`);
  }
}

const agentsSrc = path.join(root, '.apm', 'agents');
const agentsOut = path.join(root, 'generic', 'agents');
if (reset(agentsOut) && fs.existsSync(agentsSrc)) {
  for (const agent of fs.readdirSync(agentsSrc).filter((f) => f.endsWith('.agent.md'))) {
    const name = agent.replace(/\.agent\.md$/, '');
    if (skillTags(path.join(agentsSrc, agent)).includes('team-specific')) {
      console.log(`skip generic/agents/${name}.md (team-specific)`);
      continue;
    }
    fs.copyFileSync(path.join(agentsSrc, agent), path.join(agentsOut, `${name}.md`));
    console.log(`generic/agents/${name}.md`);
  }
}

const hooksSrc = path.join(root, '.apm', 'hooks');
const hooksOut = path.join(root, 'generic', 'hooks');
if (reset(hooksOut) && fs.existsSync(hooksSrc)) {
  for (const hook of fs.readdirSync(hooksSrc).filter((f) => f.endsWith('.json'))) {
    const file = path.join(hooksSrc, hook);
    if (split(JSON.parse(fs.readFileSync(file, 'utf8')).metadata?.tags).includes('apm-specific')) {
      console.log(`skip generic/hooks/${hook} (apm-specific)`);
      continue;
    }
    fs.copyFileSync(file, path.join(hooksOut, hook));
    console.log(`generic/hooks/${hook}`);
  }
}
