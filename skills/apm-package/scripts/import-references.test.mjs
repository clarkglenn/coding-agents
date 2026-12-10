// node --test <apm-package skill>/scripts/import-references.test.mjs
// Runs import-references.mjs against local git repos (file:// URLs), so it needs git but no network.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const script = path.join(import.meta.dirname, 'import-references.mjs');
const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

// A source repo with skills a, b-test and c, and a package whose skill "x" imports from it.
function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'import-references-'));
  const src = path.join(tmp, 'src');
  for (const n of ['a', 'b-test', 'c']) write(path.join(src, 'skills', n, 'SKILL.md'), `---\nname: ${n}\ndescription: Skill ${n}.\n---\n`);
  git(src, 'init', '-q');
  git(src, 'add', '.');
  git(src, 'commit', '-qm', 'skills');
  const pkg = path.join(tmp, 'pkg');
  write(path.join(pkg, '.apm/skills/x/SKILL.md'), '---\nname: x\ndescription: X.\n---\n\n<references></references>\n\n<excluded_references></excluded_references>\n');
  git(pkg, 'init', '-q');
  // Skills without a group go into a folder named after the repo's last two path segments.
  return { url: `file://${src}`, slug: `${path.basename(tmp).toLowerCase()}-src`, pkg, x: path.join(pkg, '.apm/skills/x') };
}
const configure = ({ url, x }, exclude, group) =>
  write(path.join(x, '.import-references.json'), JSON.stringify({ list: 'names', references: [{ repo: url, skills: [{ name: '*', exclude, group }] }] }));
const skillMd = ({ x }) => fs.readFileSync(path.join(x, 'SKILL.md'), 'utf8');
const run = ({ pkg }, ...args) => spawnSync('node', [script, '--no-input', ...args], { cwd: pkg, encoding: 'utf8' });
// "<folder>/<name>" for every imported reference.
const imported = ({ x }) =>
  fs.readdirSync(path.join(x, 'references'), { recursive: true })
    .filter((f) => path.basename(f) === 'REFERENCE.md')
    .map((f) => path.dirname(f))
    .sort();
const lockfile = ({ x }) => JSON.parse(fs.readFileSync(path.join(x, '.import-references.lockfile.json'), 'utf8'));

test('exclude leaves matching skills out, and removes them once excluded later', () => {
  const t = setup();
  configure(t, ['*-test']);
  assert.equal(run(t).status, 0);
  assert.deepEqual(imported(t), [`${t.slug}/a`, `${t.slug}/c`]);

  configure(t, ['*-test', 'c']);
  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, / c \(excluded\)/);
  assert.deepEqual(imported(t), [`${t.slug}/a`]);
  assert.deepEqual(lockfile(t).references[t.url].skills, ['a']);
  assert.match(skillMd(t), new RegExp(`<references>\\n- a \\(${t.url}\\)\\n</references>`));
  assert.match(skillMd(t), new RegExp(`<excluded_references>\\n- b-test \\(${t.url}\\)\\n- c \\(${t.url}\\)\\n</excluded_references>`));
});

test('groups carry the repo URL, in both lists', () => {
  const t = setup();
  configure(t, ['c'], 'g');
  assert.equal(run(t).status, 0);
  const md = skillMd(t);
  assert.ok(md.includes(`<references>\n- g (${t.url})\n  - a\n  - b-test\n</references>`), md);
  assert.ok(md.includes(`<excluded_references>\n- g (${t.url})\n  - c\n</excluded_references>`), md);
  assert.deepEqual(imported(t), ['g/a', 'g/b-test']);
});

test('links in the description list point into the folders, and a regrouped skill moves', () => {
  const t = setup();
  write(path.join(t.x, '.import-references.json'), JSON.stringify({ references: [{ repo: t.url, skills: [{ name: 'a', group: 'g' }, 'b-test'] }] }));
  assert.equal(run(t).status, 0);
  assert.deepEqual(imported(t), ['g/a', `${t.slug}/b-test`]);
  assert.ok(skillMd(t).includes(`[a](references/g/a/REFERENCE.md): Skill a.`), skillMd(t));
  assert.ok(skillMd(t).includes(`[b-test](references/${t.slug}/b-test/REFERENCE.md) (${t.url}): Skill b-test.`), skillMd(t));

  write(path.join(t.x, '.import-references.json'), JSON.stringify({ references: [{ repo: t.url, skills: ['a', 'b-test'] }] }));
  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /a \(moved to references\//);
  assert.deepEqual(imported(t), [`${t.slug}/a`, `${t.slug}/b-test`]);
  assert.ok(!fs.existsSync(path.join(t.x, 'references', 'g')), 'empty group folder is removed');
});

test('a lockfile from the flat layout moves every reference into its folder', () => {
  const t = setup();
  configure(t, ['c']);
  write(path.join(t.x, 'references', 'a', 'REFERENCE.md'), '---\nname: a\ndescription: Old a.\n---\n');
  write(path.join(t.x, 'references', 'gone', 'REFERENCE.md'), '---\nname: gone\ndescription: Removed upstream.\n---\n');
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: t.url.slice('file://'.length), encoding: 'utf8' }).trim();
  write(path.join(t.x, '.import-references.lockfile.json'), JSON.stringify({ list: 'names', references: { [t.url]: { sha, config: [{ name: '*', exclude: ['c'] }], skills: ['a', 'gone'] } } }));

  const check = run(t, '--check');
  assert.equal(check.status, 1);
  assert.match(check.stderr, /old flat layout/);

  const r = run(t);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(imported(t), [`${t.slug}/a`, `${t.slug}/b-test`, `${t.slug}/gone`]);
  assert.ok(!fs.existsSync(path.join(t.x, 'references', 'a')) && !fs.existsSync(path.join(t.x, 'references', 'gone')), 'flat copies are gone');
  assert.equal(lockfile(t).layout, 2);
  assert.equal(run(t, '--check').status, 0);
});

test('excluding every match is an error', () => {
  const t = setup();
  configure(t, ['*']);
  const r = run(t);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is excluded: a, b-test, c/);
});
