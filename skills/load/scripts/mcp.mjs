#!/usr/bin/env node
// MCP server (stdio) for the load skill. It has one tool, `load`, which returns each reference's front matter and
// the file with its instructions, for the agent to read when a task fits. Loading also adds a prompt per reference
// (a slash command in Claude Code, `/cs:<name>`) that returns the instructions, and tells the client the prompt list
// changed. No tool per reference: Claude Code doesn't offer tools added during a session to the model.
// What is loaded lives only in this process: the prompts are gone when the client restarts the server (also on a
// resumed chat), and nothing is written.
//
// Speaks the handshake-based MCP protocol (2025-11-25 and earlier), where state is scoped to the stdio process.
// Clients on the stateless 2026-07-28 revision fall back to it when server/discover isn't found.
// No dependencies: APM doesn't run npm install, so the protocol is written out here.
import path from 'node:path';
import fs from 'node:fs';
import readline from 'node:readline';
import { refs, groups, unknownNames, expand, refFile, frontMatter, description } from './references.mjs';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const loaded = new Set();

const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], isError });

const loadTool = {
  name: 'load',
  description:
    'Loads skills kept as references: returns the front matter of each and the file with its instructions, and adds ' +
    `a slash command for each. Use when the user asks to load a skill or one of these. Groups: ${[...groups.keys()].join(', ') || '(none)'}. ` +
    `References: ${refs.join(', ')}.`,
  inputSchema: {
    type: 'object',
    properties: { names: { type: 'array', items: { type: 'string' }, description: 'References or groups to load.' } },
    required: ['names'],
  },
};

function callLoad(names) {
  if (!Array.isArray(names) || !names.length) return text('Pass names: one or more references or groups.', true);
  const unknown = unknownNames(names);
  if (unknown.length) return text(`Unknown: ${unknown.join(', ')}. ${loadTool.description}`, true);
  const added = expand(names).filter((n) => !loaded.has(n));
  added.forEach((n) => loaded.add(n));
  if (added.length) send({ method: 'notifications/prompts/list_changed' });
  const out = expand(names).map((n) => `# ${n}\n${frontMatter(n) ?? '(no front matter)'}\nInstructions: ${refFile(n)}`);
  return text(`${out.join('\n\n')}\n\nWhen a task fits one's description, read its instructions file and follow it. Don't read it before that.`);
}

const refText = (name) =>
  `Files this skill links to are relative to ${path.dirname(refFile(name))}. If it says to use another skill that is one of ` +
  `these references (${refs.join(', ')}), load it first.\n\n${fs.readFileSync(refFile(name), 'utf8')}`;

function handle({ id, method, params }) {
  switch (method) {
    case 'initialize': {
      const v = VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0];
      return { protocolVersion: v, capabilities: { tools: {}, prompts: { listChanged: true } }, serverInfo: { name: 'cs', version: '1' } };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: [loadTool] };
    case 'prompts/list':
      return { prompts: [...loaded].map((name) => ({ name, description: description(name) })) };
    case 'prompts/get': {
      const name = params?.name;
      if (!loaded.has(name)) throw Object.assign(new Error(`Unknown prompt: ${name}`), { code: -32602 });
      return { description: description(name), messages: [{ role: 'user', content: { type: 'text', text: refText(name) } }] };
    }
    case 'tools/call': {
      const name = params?.name;
      if (name === 'load') return callLoad(params?.arguments?.names);
      return text(`Unknown tool: ${name}`, true);
    }
    default:
      if (id === undefined) return; // notifications (initialized, cancelled, ...) need no answer
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: 'Parse error' } });
  }
  try {
    const result = handle(msg);
    if (msg.id !== undefined && result !== undefined) send({ id: msg.id, result });
  } catch (e) {
    if (msg.id !== undefined) send({ id: msg.id, error: { code: e.code ?? -32603, message: e.message } });
  }
});
