#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const server = spawn(process.execPath, [path.join(__dirname, 'mcp-server.mjs')], {
  stdio: ['pipe', 'pipe', 'pipe'],
});

const responses = new Map();
let buffer = '';
server.stdout.on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  let nl;
  while ((nl = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && responses.has(msg.id)) {
      responses.get(msg.id)(msg);
      responses.delete(msg.id);
    }
  }
});

let nextId = 1;
function rpc(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`RPC timeout for ${method}`)), 5000);
    responses.set(id, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

try {
  // 1. Initialize handshake
  const init = await rpc('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'test-client', version: '1.0.0' },
  });
  assert.equal(init.result.serverInfo.name, 'n8n-workflow-linter-mcp');
  assert.equal(init.result.serverInfo.version, '1.6.0');
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  console.log('PASS MCP 1: initialize handshake OK (v1.6.0).');

  // 2. List tools
  const list = await rpc('tools/list');
  const names = list.result.tools.map((t) => t.name);
  assert.deepEqual(names, [
    'lint_n8n_workflow',
    'migrate_n8n_v3_workflow',
    'swap_n8n_llm_provider',
    'get_invoice_extractor_template',
  ]);
  console.log('PASS MCP 2: tools/list returned all 4 tools.');

  // 3. Lint clean workflow
  const cleanJson = fs.readFileSync(path.join(ROOT, 'workflows/gmail-invoice-extractor-to-sheets.json'), 'utf8');
  const lintClean = await rpc('tools/call', {
    name: 'lint_n8n_workflow',
    arguments: { workflow_json: cleanJson },
  });
  const cleanPayload = JSON.parse(lintClean.result.content[0].text);
  assert.equal(cleanPayload.passed, true);
  assert.equal(cleanPayload.n8n_v3_ready, true);
  assert.equal(cleanPayload.findings.length, 0);
  console.log('PASS MCP 3: lint_n8n_workflow passed clean workflow (0 findings, n8n_v3_ready=true).');

  // 4. Migrate legacy pre-3.0 workflow
  const legacyWf = JSON.stringify({
    name: 'Legacy Pre-3.0',
    nodes: [
      { name: 'Old Fn', type: 'n8n-nodes-base.function', typeVersion: 1, parameters: { functionCode: 'return items;' } },
      { name: 'Old Cron', type: 'n8n-nodes-base.cron', typeVersion: 1, parameters: {} },
    ],
    connections: {},
  });
  const migRes = await rpc('tools/call', {
    name: 'migrate_n8n_v3_workflow',
    arguments: { workflow_json: legacyWf },
  });
  const migPayload = JSON.parse(migRes.result.content[0].text);
  assert.equal(migPayload.migrated_count, 1);
  assert.equal(migPayload.manual_blocker_count, 1);
  assert.equal(migPayload.n8n_v3_ready, false);
  console.log('PASS MCP 4: migrate_n8n_v3_workflow converted Function -> Code v2 and flagged Cron blocker.');

  // 5. Swap provider to ollama-docker
  const swapRes = await rpc('tools/call', {
    name: 'swap_n8n_llm_provider',
    arguments: { workflow_json: cleanJson, provider: 'ollama-docker', model_override: 'qwen2.5:14b' },
  });
  const swapPayload = JSON.parse(swapRes.result.content[0].text);
  assert.equal(swapPayload.changes, 2);
  assert.equal(swapPayload.provider.endpoint, 'http://host.docker.internal:11434/v1/chat/completions');
  assert.equal(swapPayload.provider.model, 'qwen2.5:14b');
  console.log('PASS MCP 5: swap_n8n_llm_provider rewrote to ollama-docker.');

  // 6. Get pre-configured template
  const tplRes = await rpc('tools/call', {
    name: 'get_invoice_extractor_template',
    arguments: { provider: 'groq' },
  });
  const tplPayload = JSON.parse(tplRes.result.content[0].text);
  assert.equal(tplPayload.provider.label, 'Groq');
  assert.ok(tplPayload.csv_header.includes('math_mismatch'));
  console.log('PASS MCP 6: get_invoice_extractor_template returned Groq-configured workflow + 17-col CSV.');

  console.log('\nAll 6 MCP stdio server tests passed.');
} finally {
  server.kill();
}
