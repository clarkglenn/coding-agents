// Shared by load.mjs and mcp.mjs: the references in this skill's references/ and the groups from the
// <references> block in SKILL.md (a group is "- <group>:" with its references indented below).
import fs from 'node:fs';
import path from 'node:path';

export const skillDir = path.dirname(import.meta.dirname);
export const refsDir = path.join(skillDir, 'references');

// References sit in a folder per group or source repo: references/<folder>/<name>/REFERENCE.md.
const dirs = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);
const pathOf = new Map(
  dirs(refsDir).flatMap((f) => dirs(path.join(refsDir, f)).filter((n) => fs.existsSync(path.join(refsDir, f, n, 'REFERENCE.md'))).map((n) => [n, path.join(refsDir, f, n)])),
);
export const refs = [...pathOf.keys()].sort();

// A top-level "- <name>" line, optionally followed by " (<repo URL>)" and ":", is a group when indented
// "- <reference>" lines follow it; otherwise it's an ungrouped reference.
export const groups = new Map();
let top;
const block = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8').match(/<references>([\s\S]*?)<\/references>/)?.[1] ?? '';
for (const line of block.split(/\r?\n/)) {
  const m = line.match(/^- (\S+?):?(?: \(.*\))?:?$/);
  if (m) top = m[1];
  else if (top && /^\s+- \S+$/.test(line)) {
    if (!groups.has(top)) groups.set(top, []);
    groups.get(top).push(line.trim().slice(2));
  }
}

export const unknownNames = (names) => names.filter((n) => !groups.has(n) && !refs.includes(n));
export const expand = (names) => [...new Set(names.flatMap((n) => groups.get(n) ?? [n]))];
export const refFile = (name) => path.join(pathOf.get(name), 'REFERENCE.md');
export const frontMatter = (name) => fs.readFileSync(refFile(name), 'utf8').match(/^---\r?\n[\s\S]*?\r?\n---/)?.[0];

// The description from a reference's front matter: plain, quoted, or folded (>- or |) over indented lines.
export function description(name) {
  const lines = (frontMatter(name) ?? '').split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith('description:'));
  if (i < 0) return '';
  let value = lines[i].slice('description:'.length).trim();
  if (/^[>|][-+]?$/.test(value)) {
    const rest = [];
    for (const l of lines.slice(i + 1)) {
      if (!/^\s+\S/.test(l)) break;
      rest.push(l.trim());
    }
    return rest.join(' ');
  }
  if (/^".*"$/.test(value)) return JSON.parse(value);
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replaceAll("''", "'");
  return value;
}
