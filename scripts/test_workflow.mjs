#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { lintN8nWorkflow, swapLlmProvider, migrateN8nV3 } from './linter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const workflow = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows/gmail-invoice-extractor-to-sheets.json'), 'utf8'));
const csvHeader = fs.readFileSync(path.join(ROOT, 'templates/01_invoices_tracker_template.csv'), 'utf8').trim().split(',');
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/sample_invoice_email.json'), 'utf8'));

// 1. Clean workflow passes all 14 linter rules with 0 findings
const cleanFindings = lintN8nWorkflow(workflow);
assert.equal(cleanFindings.length, 0, `Expected 0 findings on shipped workflow, got: ${JSON.stringify(cleanFindings)}`);
console.log('PASS 1: Shipped workflow passes all 14 static audit checks including n8n 3.0 readiness (0 issues).');

// 2. Execute HTTP jsonBody expression and verify email payload is intact
const setNode = workflow.nodes.find((n) => n.name === 'Set Config');
const httpNode = workflow.nodes.find((n) => n.name === 'AI Extract Invoice JSON');
const codeNode = workflow.nodes.find((n) => n.name === 'Parse & Normalize Fields');
const cfg = Object.fromEntries(setNode.parameters.assignments.assignments.map((a) => [a.name, a.value]));

const makeDollar = (map, batchMode = false) => (name) => ({
  all: () => map[name],
  first: () => map[name][0],
  get item() {
    if (batchMode && map[name].length > 1) throw new Error('Batch item ambiguity');
    return map[name][0];
  },
});

const exprCode = httpNode.parameters.jsonBody.slice(3, -2).trim();
const reqBody = JSON.parse(vm.runInNewContext(`(${exprCode})`, {
  $json: cfg,
  $: makeDollar({ 'Set Config': [{ json: cfg }], 'Gmail Trigger (Invoices)': [{ json: fixture.input_pin_data }] }),
}));
assert.ok(reqBody.messages[1].content.includes('INV-2026-4418'));
assert.equal(reqBody.temperature, 0);
assert.equal(reqBody.max_tokens, 600);
console.log('PASS 2: HTTP Request expression preserves subject/from/body after Set Config.');

// 3. Execute Code node on 4-item batch (clean US, US math mismatch, EU comma-decimal, and empty 0+0=0 failure)
const batchMails = [
  fixture.input_pin_data,
  { id: 'msg_mismatch_002', subject: 'Invoice #99', from: { text: 'ar@vendor.test' }, text: 'Subtotal 100, Tax 10, Total 125' },
  { id: 'msg_eu_003', subject: 'Rechnung 0042', from: { text: 'buchhaltung@firma.de' }, text: 'Netto 1.234,55 EUR, MwSt 234,56 EUR, Gesamt 1.469,11 EUR' },
  { id: 'msg_zero_004', subject: 'Unreadable Scan', from: { text: 'scan@vendor.test' }, text: '' },
];
const batchResponses = [
  { json: { choices: [{ message: { content: '```json\n{"vendor":"Cloudflare Inc.","invoice_number":"INV-2026-4418","invoice_date":"2026-12-02","due_date":"2026-12-16","currency":"USD","subtotal":20,"tax":0,"total":20,"category":"Infrastructure","summary":"Pro Plan"}\n```' } }], usage: { total_tokens: 198 } } },
  { json: { choices: [{ message: { content: '{"vendor":"Vendor Test","invoice_number":"99","invoice_date":"2026-12-03","due_date":"2026-12-17","currency":"USD","subtotal":"$100.00","tax":"$10.00","total":"$125.00","category":"Software","summary":"Mismatch"}' } }], usage: { total_tokens: 210 } } },
  { json: { choices: [{ message: { content: '{"vendor":"Firma GmbH","invoice_number":"0042","invoice_date":"2026-12-04","due_date":"2026-12-18","currency":"EUR","subtotal":"1.234,55 €","tax":"234,56 €","total":"1.469,11 €","category":"Hosting","summary":"EU format"}' } }], usage: { total_tokens: 205 } } },
  { json: { choices: [{ message: { content: '{"vendor":"Unknown","invoice_number":"","invoice_date":"","due_date":"","currency":"USD","subtotal":0,"tax":0,"total":0,"category":"Uncategorized","summary":"Empty"}' } }], usage: { total_tokens: 90 } } },
];
const fn = new Function('$input', '$', '$json', codeNode.parameters.jsCode);
const rows = fn(
  { all: () => batchResponses, first: () => batchResponses[0] },
  makeDollar({ 'Gmail Trigger (Invoices)': batchMails.map((m) => ({ json: m })) }, true),
  batchResponses[0].json,
);
assert.equal(rows.length, 4);
assert.deepEqual(Object.keys(rows[0].json), csvHeader);
assert.equal(rows[0].json.math_mismatch, false);
assert.equal(rows[0].json.math_diff, 0);
assert.equal(rows[1].json.email_id, 'msg_mismatch_002');
assert.equal(rows[1].json.math_mismatch, true);
assert.equal(rows[1].json.math_diff, 15);
assert.equal(rows[2].json.invoice_number, '0042');
assert.equal(rows[2].json.subtotal, 1234.55);
assert.equal(rows[2].json.tax, 234.56);
assert.equal(rows[2].json.total, 1469.11);
assert.equal(rows[2].json.math_mismatch, false);
assert.equal(rows[3].json.math_mismatch, true, 'Empty 0+0=0 extraction must flag math_mismatch=true');
console.log('PASS 3: Code node handles multi-item batches, markdown fences, EU comma decimals, leading-zero IDs, 0+0=0 guard, and 17-column CSV parity.');

// 4. Linter catches buggy workflow across 12 injected bugs (including n8n 3.0 removed nodes/modes/helpers)
const buggy = {
  name: 'Buggy Legacy Pre-3.0 Invoice Flow',
  nodes: [
    { name: 'Morning Cron', type: 'n8n-nodes-base.cron', typeVersion: 1, parameters: {} },
    { name: 'Legacy Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 1, parameters: { agent: 'reActAgent' } },
    { name: 'Legacy Fn', type: 'n8n-nodes-base.function', typeVersion: 1, parameters: { functionCode: 'return items;' } },
    { name: 'Read Attachment', type: 'n8n-nodes-base.readBinaryFile', typeVersion: 1, parameters: { filePath: '/tmp/a.pdf' } },
    { name: 'Subflow', type: 'n8n-nodes-base.executeWorkflow', typeVersion: 1, parameters: { source: 'localFile' } },
    { name: 'Set Config', type: 'n8n-nodes-base.set', typeVersion: 3.4, parameters: { assignments: { assignments: [{ name: 'llm_model', value: 'gpt-4o-mini' }] } } },
    { name: 'Call LLM', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, parameters: { url: 'https://api.openai.com/v1/chat/completions', jsonBody: '={{ JSON.stringify({ model: $json.llm_model, prompt: "extract json: " + $json.subject }) }}' } },
    { name: 'Parse', type: 'n8n-nodes-base.code', typeVersion: 2, parameters: { jsCode: 'const items = $input.all(); return items.map((i) => { const x = $evaluateExpression("{{$json.id}}"); const p = JSON.parse(i.json.raw); const n = Number(String(p.total).replace(/[^0-9.-]/g, "")); return { json: { ...$("Gmail").item.json, n, x } }; });' } },
    { name: 'Sheets', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.5, parameters: { operation: 'append' } },
  ],
  connections: { 'Set Config': { main: [[{ node: 'Call LLM', type: 'main', index: 0 }]] } },
};
const bugIds = new Set(lintN8nWorkflow(buggy).map((f) => f.id));
for (const expected of [
  'N8N_V3_REMOVED_NODE',
  'N8N_V3_REMOVED_MODE_OR_VERSION',
  'N8N_V3_REMOVED_EXPRESSION_HELPER',
  'SET_DROPS_TRIGGER_FIELDS',
  'HTTP_MISSING_TIMEOUT',
  'LLM_MISSING_MAX_TOKENS',
  'LLM_NONZERO_EXTRACTION_TEMP',
  'HTTP_MISSING_HOSTED_AUTH',
  'CODE_NODE_ITEM_IN_BATCH',
  'CODE_NAIVE_NUMBER_PARSE',
  'CODE_UNSAFE_JSON_PARSE',
  'SHEETS_APPEND_NO_DEDUPE',
]) {
  assert.ok(bugIds.has(expected), `Linter missed expected rule: ${expected}`);
}

const migRes = migrateN8nV3(buggy);
assert.equal(migRes.migrated_count, 2, 'Expected Function and ReadBinaryFile to auto-migrate');
assert.equal(migRes.manual_blocker_count, 3, 'Expected Cron, AI Agent v1, and Subflow localFile to be flagged as manual blockers');
assert.equal(migRes.workflow.nodes.find((n) => n.name === 'Legacy Fn').type, 'n8n-nodes-base.code');
assert.equal(migRes.workflow.nodes.find((n) => n.name === 'Read Attachment').type, 'n8n-nodes-base.readWriteFile');
console.log('PASS 4: Linter catches all 12 injected runtime + n8n 3.0 bugs and migrateN8nV3 converts deterministic nodes cleanly.');

// 5. Provider swapper rewrites endpoint & model cleanly (local Ollama + Docker Ollama)
const swapped = swapLlmProvider(workflow, 'ollama', 'llama3.2:latest');
assert.equal(swapped.changes, 2);
const swappedCfg = Object.fromEntries(swapped.workflow.nodes.find((n) => n.name === 'Set Config').parameters.assignments.assignments.map((a) => [a.name, a.value]));
assert.equal(swappedCfg.llm_endpoint, 'http://localhost:11434/v1/chat/completions');
assert.equal(swappedCfg.llm_model, 'llama3.2:latest');

const swappedDocker = swapLlmProvider(workflow, 'ollama-docker');
assert.equal(swappedDocker.changes, 2);
const dockerCfg = Object.fromEntries(swappedDocker.workflow.nodes.find((n) => n.name === 'Set Config').parameters.assignments.assignments.map((a) => [a.name, a.value]));
assert.equal(dockerCfg.llm_endpoint, 'http://host.docker.internal:11434/v1/chat/completions');
assert.equal(dockerCfg.llm_model, 'qwen2.5:7b');
console.log('PASS 5: Provider swapper rewrites Set Config to local Ollama and Docker Ollama cleanly.');

// 6. GitHub Pages SEO guides, n8n 3.0 migration checker, sitemap.xml, robots.txt, and $9 FIRST10 CTA parity
const indexHtml = fs.readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
const migHtml = fs.readFileSync(path.join(ROOT, 'docs/n8n-3-migration-checker.html'), 'utf8');
const ollamaGuide = fs.readFileSync(path.join(ROOT, 'docs/guides/n8n-ollama-docker-groq-openai.html'), 'utf8');
const bugsGuide = fs.readFileSync(path.join(ROOT, 'docs/guides/4-bugs-gmail-invoice-n8n.html'), 'utf8');
const sitemapXml = fs.readFileSync(path.join(ROOT, 'docs/sitemap.xml'), 'utf8');
const robotsTxt = fs.readFileSync(path.join(ROOT, 'docs/robots.txt'), 'utf8');
const readmeMd = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

assert.ok(indexHtml.includes('n8n-3-migration-checker.html'));
assert.ok(indexHtml.includes('guides/n8n-ollama-docker-groq-openai.html'));
assert.ok(indexHtml.includes('guides/4-bugs-gmail-invoice-n8n.html'));
assert.ok(indexHtml.includes('talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10'));
assert.ok(migHtml.includes('talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10'));
assert.ok(migHtml.includes('tools/n8n-setup.html'));
assert.ok(!readmeMd.toLowerCase().includes('n8n v1.x'), 'README must not advertise obsolete n8n v1.x');
assert.ok(!indexHtml.toLowerCase().includes('n8n v1.x'), 'docs/index.html must not advertise obsolete n8n v1.x');
assert.ok(readmeMd.includes('talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10'));
assert.ok(readmeMd.includes('https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor'));
assert.ok(ollamaGuide.includes('host.docker.internal') && ollamaGuide.includes('talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10'));
assert.ok(bugsGuide.includes('includeOtherFields') && bugsGuide.includes('talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10'));
assert.ok(sitemapXml.includes('n8n-3-migration-checker.html'));
assert.ok(sitemapXml.includes('guides/n8n-ollama-docker-groq-openai.html') && sitemapXml.includes('guides/4-bugs-gmail-invoice-n8n.html'));
assert.ok(robotsTxt.includes('https://talyami.github.io/n8n-invoice-extractor/sitemap.xml'));
console.log('PASS 6: GitHub Pages n8n 3.0 migration checker, technical guides, $9 FIRST10 CTAs, Glama badge, sitemap.xml, and robots.txt verified.');

// 7. 5-Workflow Previewer, Cost Calculator page, Migration Checker JS compilation, and exact math
const calcHtml = fs.readFileSync(path.join(ROOT, 'docs/cost-calculator.html'), 'utf8');
assert.ok(calcHtml.includes('talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10'));
assert.ok(sitemapXml.includes('cost-calculator.html'));
assert.ok(indexHtml.includes('id="packPreviewer"') && indexHtml.includes('id="costCalcCard"'));
for (const wfTitle of [
  '01 - Gmail Invoice & Receipt Extractor (v1.1)',
  '02 - AI Lead Scorer & Outreach Drafter (v1.1)',
  '03 - AI Support Inbox Triage & Reply Drafter (v1.1)',
  '04 - 1-to-4 AI Content Repurposing Engine (v1.1)',
  '05 - Daily Competitor & Industry Briefing (v1.1)',
]) {
  assert.ok(indexHtml.includes(wfTitle), `Missing workflow preview: ${wfTitle}`);
}

for (const [label, html] of [
  ['docs/index.html', indexHtml],
  ['docs/n8n-3-migration-checker.html', migHtml],
  ['docs/cost-calculator.html', calcHtml],
]) {
  const matches = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const jsBlocks = matches.filter((m) => !/application\/ld\+json/i.test(m[0]));
  assert.ok(jsBlocks.length > 0, `No JS script block found in ${label}`);
  for (const m of jsBlocks) {
    new vm.Script(m[1], { filename: label });
  }
}

const calcMatch = calcHtml.match(/function calcMonthlyCost[\s\S]*?\n\s*\}/);
assert.ok(calcMatch, 'calcMonthlyCost function not found');
const sandbox = {};
vm.runInNewContext(calcMatch[0] + '; this.fn = calcMonthlyCost;', sandbox);
assert.equal(sandbox.fn(1000, 1100, 220, 0, 0), 0);
assert.ok(Math.abs(sandbox.fn(1000, 1100, 220, 0.15, 0.60) - 0.297) < 1e-9);
assert.ok(Math.abs(sandbox.fn(1000, 1100, 220, 2.50, 10.00) - 4.95) < 1e-9);
console.log('PASS 7: 5-workflow previewer, n8n 3.0 migration checker, cost calculator, script compilation, and USD math verified.');

// 8. Validate Agent Plugins v1.0.0 (plugin.json + mcp.json), Claude Code (.claude-plugin/), and SKILL.md
const pluginJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
const allowedPluginKeys = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions']);
for (const k of Object.keys(pluginJson)) {
  assert.ok(allowedPluginKeys.has(k), `Disallowed top-level key in plugin.json: ${k}`);
}
assert.equal(pluginJson.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
assert.match(pluginJson.name, /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/);
assert.equal(pluginJson.version, '1.6.0');
assert.equal(pluginJson.license, 'MIT');

const mcpJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'mcp.json'), 'utf8'));
assert.equal(mcpJson.$schema, 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json');
assert.equal(mcpJson.mcpServers['n8n-workflow-linter'].type, 'stdio');
assert.equal(mcpJson.mcpServers['n8n-workflow-linter'].command, 'node');

const claudePlugin = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin/plugin.json'), 'utf8'));
const claudeMkt = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin/marketplace.json'), 'utf8'));
assert.equal(claudePlugin.name, 'n8n-invoice-extractor');
assert.equal(claudePlugin.version, '1.6.0');
assert.equal(claudeMkt.plugins[0].name, 'n8n-invoice-extractor');

const skillMd = fs.readFileSync(path.join(ROOT, 'skills/n8n-workflow-audit/SKILL.md'), 'utf8');
assert.match(skillMd, /^---\nname:\s*n8n-workflow-audit\ndescription:\s*.+\n---/);
console.log('PASS 8: Agent Plugins v1.0.0 (plugin.json, mcp.json), Claude Code (.claude-plugin/), and SKILL.md verified.');

console.log('\nAll 8 test suites passed.');
