#!/usr/bin/env node
// Usage: node <load skill>/scripts/load.mjs <name> [<name> ...]
//
// Each name is a reference in this skill's references/ or a group of them (from the <references> block in
// SKILL.md). Prints the front matter of each matching reference, followed by the path of the file with its
// full instructions. Without a name, lists the references and groups. Exits 1 on an unknown name.
import { refs, groups, unknownNames, expand, refFile, frontMatter } from './references.mjs';

const names = process.argv.slice(2);
if (!names.length || names.includes('--help') || names.includes('-h')) {
  console.log(`References: ${refs.join(', ') || '(none)'}`);
  for (const [g, members] of groups) console.log(`Group ${g}: ${members.join(', ')}`);
  process.exit(0);
}

const unknown = unknownNames(names);
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(', ')}. References: ${refs.join(', ')}${groups.size ? `. Groups: ${[...groups.keys()].join(', ')}` : ''}`);
  process.exit(1);
}

for (const name of expand(names)) {
  console.log(`# ${name}\n${frontMatter(name) ?? '(no front matter)'}\nTo load the instructions for ${name}, read ${refFile(name)}\n`);
}
