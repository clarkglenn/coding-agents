// Run: node --test .apm/skills/load/scripts/mcp.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { refs, groups, description, refFile } from './references.mjs';

test('load names the instructions file and adds a prompt per reference', async () => {
  const server = spawn(process.execPath, [new URL('./mcp.mjs', import.meta.url).pathname]);
  const lines = readline.createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  const next = async () => JSON.parse((await lines.next()).value);
  const req = async (id, method, params) => {
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    return next();
  };
  try {
    const init = await req(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.equal(init.result.capabilities.prompts.listChanged, true);
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

    assert.deepEqual((await req(2, 'tools/list')).result.tools.map((t) => t.name), ['load']);

    const name = refs[0];
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'load', arguments: { names: [name] } } }) + '\n');
    assert.equal((await next()).method, 'notifications/prompts/list_changed');
    const loaded = await next();
    assert.equal(loaded.id, 3);
    assert.match(loaded.result.content[0].text, new RegExp(`# ${name}`));
    assert.ok(loaded.result.content[0].text.includes(`Instructions: ${refFile(name)}`));

    assert.deepEqual((await req(4, 'tools/list')).result.tools.map((t) => t.name), ['load']);
    assert.equal((await req(5, 'tools/call', { name, arguments: {} })).result.isError, true);

    assert.deepEqual((await req(9, 'prompts/list')).result.prompts.map((p) => p.name), [name]);
    const prompt = (await req(10, 'prompts/get', { name })).result;
    assert.equal(prompt.description, description(name));
    assert.equal(prompt.messages[0].role, 'user');
    assert.match(prompt.messages[0].content.text, /^Files this skill links to are relative to /);
    assert.equal((await req(11, 'prompts/get', { name: 'nope' })).error.code, -32602);

    assert.equal((await req(6, 'tools/call', { name: 'load', arguments: { names: ['nope'] } })).result.isError, true);
    assert.equal((await req(7, 'server/discover', {})).error.code, -32601);
    assert.equal((await req(8, 'initialize', { protocolVersion: '2099-01-01' })).result.protocolVersion, '2025-11-25');
  } finally {
    server.kill();
  }
});

test('every reference has a one-line description and every group member exists', () => {
  for (const r of refs) assert.ok(description(r) && !description(r).includes('\n'), r);
  for (const [g, members] of groups) for (const m of members) assert.ok(refs.includes(m), `${g}: ${m}`);
});
