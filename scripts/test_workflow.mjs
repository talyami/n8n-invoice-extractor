#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { lintN8nWorkflow, swapLlmProvider } from './linter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const workflow = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows/gmail-invoice-extractor-to-sheets.json'), 'utf8'));
const csvHeader = fs.readFileSync(path.join(ROOT, 'templates/01_invoices_tracker_template.csv'), 'utf8').trim().split(',');
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/sample_invoice_email.json'), 'utf8'));

// 1. Clean workflow passes all 9 linter rules with 0 findings
const cleanFindings = lintN8nWorkflow(workflow);
assert.equal(cleanFindings.length, 0, `Expected 0 findings on shipped workflow, got: ${JSON.stringify(cleanFindings)}`);
console.log('PASS 1: Shipped workflow passes all 9 static audit checks (0 issues).');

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

// 3. Execute Code node on 2-item batch (clean + math mismatch)
const batchMails = [
  fixture.input_pin_data,
  { id: 'msg_mismatch_002', subject: 'Invoice #99', from: { text: 'ar@vendor.test' }, text: 'Subtotal 100, Tax 10, Total 125' },
];
const batchResponses = [
  { json: { choices: [{ message: { content: '```json\n{"vendor":"Cloudflare Inc.","invoice_number":"INV-2026-4418","invoice_date":"2026-12-02","due_date":"2026-12-16","currency":"USD","subtotal":20,"tax":0,"total":20,"category":"Infrastructure","summary":"Pro Plan"}\n```' } }], usage: { total_tokens: 198 } } },
  { json: { choices: [{ message: { content: '{"vendor":"Vendor Test","invoice_number":"99","invoice_date":"2026-12-03","due_date":"2026-12-17","currency":"USD","subtotal":"$100.00","tax":"$10.00","total":"$125.00","category":"Software","summary":"Mismatch"}' } }], usage: { total_tokens: 210 } } },
];
const fn = new Function('$input', '$', '$json', codeNode.parameters.jsCode);
const rows = fn(
  { all: () => batchResponses, first: () => batchResponses[0] },
  makeDollar({ 'Gmail Trigger (Invoices)': batchMails.map((m) => ({ json: m })) }, true),
  batchResponses[0].json,
);
assert.equal(rows.length, 2);
assert.deepEqual(Object.keys(rows[0].json), csvHeader);
assert.equal(rows[0].json.math_mismatch, false);
assert.equal(rows[0].json.math_diff, 0);
assert.equal(rows[1].json.email_id, 'msg_mismatch_002');
assert.equal(rows[1].json.math_mismatch, true);
assert.equal(rows[1].json.math_diff, 15);
console.log('PASS 3: Code node handles multi-item batches, markdown fences, math_mismatch, math_diff, and 17-column CSV parity.');

// 4. Linter catches buggy workflow
const buggy = {
  name: 'Buggy Invoice Flow',
  nodes: [
    { name: 'Set Config', type: 'n8n-nodes-base.set', typeVersion: 3.4, parameters: { assignments: { assignments: [{ name: 'llm_model', value: 'gpt-4o-mini' }] } } },
    { name: 'Call LLM', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, parameters: { url: 'https://api.openai.com/v1/chat/completions', jsonBody: '={{ JSON.stringify({ model: $json.llm_model, prompt: "extract json: " + $json.subject }) }}' } },
    { name: 'Parse', type: 'n8n-nodes-base.code', typeVersion: 2, parameters: { jsCode: 'const items = $input.all(); return items.map(() => ({ json: $("Gmail").item.json }));' } },
    { name: 'Sheets', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.5, parameters: { operation: 'append' } },
  ],
  connections: { 'Set Config': { main: [[{ node: 'Call LLM', type: 'main', index: 0 }]] } },
};
const bugIds = new Set(lintN8nWorkflow(buggy).map((f) => f.id));
for (const expected of ['SET_DROPS_TRIGGER_FIELDS', 'HTTP_MISSING_TIMEOUT', 'LLM_MISSING_MAX_TOKENS', 'LLM_NONZERO_EXTRACTION_TEMP', 'HTTP_MISSING_HOSTED_AUTH', 'CODE_NODE_ITEM_IN_BATCH', 'SHEETS_APPEND_NO_DEDUPE']) {
  assert.ok(bugIds.has(expected), `Linter missed expected rule: ${expected}`);
}
console.log('PASS 4: Linter catches all 7 injected bugs on test workflow.');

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

// 6. GitHub Pages SEO guides, sitemap.xml, robots.txt, and index.html links
const indexHtml = fs.readFileSync(path.join(ROOT, 'docs/index.html'), 'utf8');
const ollamaGuide = fs.readFileSync(path.join(ROOT, 'docs/guides/n8n-ollama-docker-groq-openai.html'), 'utf8');
const bugsGuide = fs.readFileSync(path.join(ROOT, 'docs/guides/4-bugs-gmail-invoice-n8n.html'), 'utf8');
const sitemapXml = fs.readFileSync(path.join(ROOT, 'docs/sitemap.xml'), 'utf8');
const robotsTxt = fs.readFileSync(path.join(ROOT, 'docs/robots.txt'), 'utf8');

assert.ok(indexHtml.includes('guides/n8n-ollama-docker-groq-openai.html'));
assert.ok(indexHtml.includes('guides/4-bugs-gmail-invoice-n8n.html'));
assert.ok(ollamaGuide.includes('host.docker.internal') && ollamaGuide.includes('talyami.gumroad.com/l/ai-ops-n8n-pack/LAUNCH10'));
assert.ok(bugsGuide.includes('includeOtherFields') && bugsGuide.includes('appendOrUpdate'));
assert.ok(sitemapXml.includes('guides/n8n-ollama-docker-groq-openai.html') && sitemapXml.includes('guides/4-bugs-gmail-invoice-n8n.html'));
assert.ok(robotsTxt.includes('https://talyami.github.io/n8n-invoice-extractor/sitemap.xml'));
console.log('PASS 6: GitHub Pages technical guides, sitemap.xml, robots.txt, and index links verified.');

// 7. v1.3.0 5-Workflow Previewer, Cost Calculator page, inline JS compilation, and exact math
const calcHtml = fs.readFileSync(path.join(ROOT, 'docs/cost-calculator.html'), 'utf8');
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

// Verify inline JS compiles cleanly in both docs/index.html and docs/cost-calculator.html
for (const [label, html] of [['docs/index.html', indexHtml], ['docs/cost-calculator.html', calcHtml]]) {
  const matches = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
  const jsBlocks = matches.filter((m) => !/application\/ld\+json/i.test(m[0]));
  assert.ok(jsBlocks.length > 0, `No JS script block found in ${label}`);
  for (const m of jsBlocks) {
    new vm.Script(m[1], { filename: label });
  }
}

// Verify cost formula math on 1,000 invoice runs (1,100 in / 220 out): gpt-4o-mini = $0.297/mo, Ollama = $0
const calcMatch = calcHtml.match(/function calcMonthlyCost[\s\S]*?\n\s*\}/);
assert.ok(calcMatch, 'calcMonthlyCost function not found');
const sandbox = {};
vm.runInNewContext(calcMatch[0] + '; this.fn = calcMonthlyCost;', sandbox);
assert.equal(sandbox.fn(1000, 1100, 220, 0, 0), 0);
assert.ok(Math.abs(sandbox.fn(1000, 1100, 220, 0.15, 0.60) - 0.297) < 1e-9);
assert.ok(Math.abs(sandbox.fn(1000, 1100, 220, 2.50, 10.00) - 4.95) < 1e-9);
console.log('PASS 7: v1.3.0 5-workflow previewer, cost calculator, script compilation, and USD math verified.');

console.log('\nAll 7 test suites passed.');
