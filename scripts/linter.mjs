#!/usr/bin/env node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const PROVIDERS = {
  openai: {
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    notes: 'Requires Authorization: Bearer sk-... Header Auth credential.',
  },
  openrouter: {
    label: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'openai/gpt-4o-mini',
    notes: 'Requires Authorization: Bearer sk-or-... Header Auth credential.',
  },
  groq: {
    label: 'Groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'llama-3.3-70b-versatile',
    notes: 'Requires Authorization: Bearer gsk_... Header Auth credential.',
  },
  ollama: {
    label: 'Local Ollama ($0)',
    endpoint: 'http://localhost:11434/v1/chat/completions',
    model: 'qwen2.5:7b',
    notes: 'Runs locally with $0 token fees. Use Local Ollama (Docker) if n8n runs inside Docker.',
  },
  'ollama-docker': {
    label: 'Local Ollama — Docker ($0)',
    endpoint: 'http://host.docker.internal:11434/v1/chat/completions',
    model: 'qwen2.5:7b',
    notes: 'Use this when n8n runs in Docker and Ollama runs on the host machine ($0 token fees).',
  },
};

const SECRET_PATTERNS = [
  { name: 'OpenAI key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'OpenRouter key', re: /\bsk-or-v1-[A-Za-z0-9]{20,}\b/ },
  { name: 'Groq key', re: /\bgsk_[A-Za-z0-9]{20,}\b/ },
  { name: 'Anthropic key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Hardcoded Bearer token', re: /Bearer\s+[A-Za-z0-9._-]{24,}/ },
];

function getDownstreamNodes(workflow, sourceName) {
  const conn = workflow.connections?.[sourceName]?.main || [];
  const names = [];
  for (const branch of conn) {
    for (const edge of branch || []) {
      if (edge?.node) names.push(edge.node);
    }
  }
  return names;
}

export function lintN8nWorkflow(workflow) {
  const findings = [];
  if (!workflow || !Array.isArray(workflow.nodes)) {
    return [{
      id: 'INVALID_JSON',
      severity: 'error',
      node: 'Workflow Root',
      message: 'Missing top-level "nodes" array. Export a valid n8n workflow JSON file.',
      fix: 'In n8n, open the workflow menu and choose Download.',
    }];
  }

  const nodesByName = new Map(workflow.nodes.map((n) => [n.name, n]));
  const rawText = JSON.stringify(workflow);

  // 1. Secret leak scan
  for (const pat of SECRET_PATTERNS) {
    if (pat.re.test(rawText)) {
      findings.push({
        id: 'HARDCODED_SECRET_LEAK',
        severity: 'error',
        node: 'Workflow JSON',
        message: `Possible hardcoded ${pat.name} detected in workflow JSON.`,
        fix: 'Move API keys into an n8n Header Auth credential or $env variable before sharing.',
      });
    }
  }

  for (const node of workflow.nodes) {
    const type = String(node.type || '');
    const params = node.parameters || {};
    const paramsStr = JSON.stringify(params);

    // 2. Set v3.x drops upstream trigger fields unless includeOtherFields is true
    if (type === 'n8n-nodes-base.set' && Number(node.typeVersion || 1) >= 3 && params.includeOtherFields !== true) {
      const assignedNames = new Set((params.assignments?.assignments || []).map((a) => a.name));
      for (const nextName of getDownstreamNodes(workflow, node.name)) {
        const nextNode = nodesByName.get(nextName);
        if (!nextNode) continue;
        const nextStr = JSON.stringify(nextNode.parameters || {});
        const refs = [...nextStr.matchAll(/\$json\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
        const droppedRefs = [...new Set(refs.filter((r) => !assignedNames.has(r)))];
        if (droppedRefs.length > 0) {
          findings.push({
            id: 'SET_DROPS_TRIGGER_FIELDS',
            severity: 'error',
            node: `${node.name} -> ${nextNode.name}`,
            message: `Set v${node.typeVersion} omits includeOtherFields: true, so ${nextNode.name} reads undefined for: ${droppedRefs.map((r) => `$json.${r}`).join(', ')}.`,
            fix: 'Set includeOtherFields: true on the Set node, or reference the trigger node explicitly via $(\'Trigger Name\').item.json.',
          });
        }
      }
    }

    // 3. Google Sheets append without dedupe
    if (type === 'n8n-nodes-base.googleSheets') {
      const op = params.operation || 'append';
      const matching = params.columns?.matchingColumns || [];
      if (op === 'append' || (op === 'appendOrUpdate' && matching.length === 0)) {
        findings.push({
          id: 'SHEETS_APPEND_NO_DEDUPE',
          severity: 'warn',
          node: node.name,
          message: `Google Sheets node uses operation="${op}" with no matchingColumns key. Retried triggers will create duplicate rows.`,
          fix: 'Switch operation to appendOrUpdate and set matchingColumns (for example ["email_id"]).',
        });
      }
    }

    // 4 & 5 & 6 & 9. HTTP Request LLM safeguards
    if (type === 'n8n-nodes-base.httpRequest') {
      const isLlmCall = /chat\/completions|llm_endpoint|messages|openai|openrouter|groq|ollama|anthropic/i.test(paramsStr);
      if (isLlmCall) {
        if (!params.options?.timeout) {
          findings.push({
            id: 'HTTP_MISSING_TIMEOUT',
            severity: 'warn',
            node: node.name,
            message: 'LLM HTTP Request has no timeout configured. Local Ollama or stalled API calls can hang executions.',
            fix: 'Set options.timeout (for example 30000 ms or an expression referencing Set Config).',
          });
        }
        if (!/max_tokens|max_completion_tokens/i.test(paramsStr)) {
          findings.push({
            id: 'LLM_MISSING_MAX_TOKENS',
            severity: 'warn',
            node: node.name,
            message: 'LLM request payload does not set max_tokens, leaving token spend uncapped.',
            fix: 'Pass max_tokens in jsonBody (for example 600 for structured extraction).',
          });
        }
        if (/extract|json|schema/i.test(paramsStr) && !/temperature\s*:\s*0\b/.test(paramsStr)) {
          findings.push({
            id: 'LLM_NONZERO_EXTRACTION_TEMP',
            severity: 'warn',
            node: node.name,
            message: 'Structured JSON extraction call does not pin temperature: 0.',
            fix: 'Add temperature: 0 and response_format: { type: "json_object" } for deterministic output.',
          });
        }
        const setEndpoints = workflow.nodes
          .filter((n) => n.type === 'n8n-nodes-base.set')
          .flatMap((n) => n.parameters?.assignments?.assignments || [])
          .filter((a) => a.name === 'llm_endpoint')
          .map((a) => String(a.value || ''));
        const urlCandidate = String(params.url || '');
        const resolvedUrlText = urlCandidate.includes('llm_endpoint') ? setEndpoints.join(' ') : urlCandidate;
        const isHostedEndpoint = /api\.openai\.com|openrouter\.ai|api\.groq\.com|api\.anthropic\.com/i.test(resolvedUrlText);
        const hasAuthHeader = /authorization/i.test(JSON.stringify(params.headerParameters || {}));
        const hasAuthConfig = Boolean(params.authentication && params.authentication !== 'none');
        if (isHostedEndpoint && !hasAuthConfig && !hasAuthHeader) {
          findings.push({
            id: 'HTTP_MISSING_HOSTED_AUTH',
            severity: 'warn',
            node: node.name,
            message: 'Workflow targets a hosted LLM API without n8n Header Auth or an Authorization header configured.',
            fix: 'Set authentication to genericCredentialType (httpHeaderAuth) with Authorization: Bearer YOUR_API_KEY.',
          });
        }
      }
    }

    // 7. Brittle LangChain / community nodes
    if (type.includes('nodes-langchain') || (type.startsWith('@') && !type.startsWith('n8n-nodes-base.'))) {
      findings.push({
        id: 'COMMUNITY_OR_LANGCHAIN_NODE',
        severity: 'warn',
        node: node.name,
        message: `Uses non-core node "${type}", which can break across n8n version upgrades or lock you into one provider.`,
        fix: 'Replace with a native n8n-nodes-base.httpRequest node targeting /v1/chat/completions.',
      });
    }

    // 8, 10, 11. Code node batch, locale decimal, and JSON.parse checks
    if (type === 'n8n-nodes-base.code') {
      const code = String(params.jsCode || '');
      if (code.includes('$input.all()') && /\$\([^)]+\)\.item\b/.test(code)) {
        findings.push({
          id: 'CODE_NODE_ITEM_IN_BATCH',
          severity: 'error',
          node: node.name,
          message: 'Code node uses $(\'Node\').item inside a $input.all() batch script. Multi-item polls throw item-pairing errors in n8n.',
          fix: 'Use const src = $(\'Node\').all(); and index by loop position: (src[idx] || src[0])?.json.',
        });
      }
      if (/replace\(\/\[\^0-9\.-\]\/g/.test(code)) {
        findings.push({
          id: 'CODE_NAIVE_NUMBER_PARSE',
          severity: 'warn',
          node: node.name,
          message: 'Code node strips commas via replace(/[^0-9.-]/g, ""), which turns EU decimal totals like "1.234,55" into 1.23455.',
          fix: 'Detect trailing comma decimals (/,\d{1,2}$/) before stripping thousand separators.',
        });
      }
      if (/JSON\.parse\s*\(/.test(code) && !/\btry\s*\{/.test(code)) {
        findings.push({
          id: 'CODE_UNSAFE_JSON_PARSE',
          severity: 'warn',
          node: node.name,
          message: 'Code node calls JSON.parse() without a try/catch block. One malformed LLM response will abort the whole batch.',
          fix: 'Strip optional markdown fences and wrap JSON.parse() in try/catch with a fallback error object.',
        });
      }
    }
  }

  return findings;
}

export function swapLlmProvider(workflow, providerKey, modelOverride) {
  const provider = PROVIDERS[providerKey];
  if (!provider) throw new Error(`Unknown provider: ${providerKey}`);
  const cloned = JSON.parse(JSON.stringify(workflow));
  const targetModel = (modelOverride || provider.model).trim();
  let changes = 0;

  for (const node of cloned.nodes || []) {
    if (node.type === 'n8n-nodes-base.set' && Array.isArray(node.parameters?.assignments?.assignments)) {
      for (const a of node.parameters.assignments.assignments) {
        if (a.name === 'llm_endpoint') {
          a.value = provider.endpoint;
          changes++;
        } else if (a.name === 'llm_model') {
          a.value = targetModel;
          changes++;
        }
      }
    }
    if (node.type === 'n8n-nodes-base.httpRequest' && typeof node.parameters?.url === 'string') {
      if (/\/v1\/chat\/completions/i.test(node.parameters.url) && !node.parameters.url.startsWith('={{')) {
        node.parameters.url = provider.endpoint;
        changes++;
      }
    }
    if (node.type === 'n8n-nodes-base.code' && typeof node.parameters?.jsCode === 'string') {
      const before = node.parameters.jsCode;
      let next = before.replace(/https?:\/\/[^\s'"]+\/v1\/chat\/completions/g, provider.endpoint);
      next = next.replace(/(llm_model:\s*['"])([^'"]+)(['"])/g, `$1${targetModel}$3`);
      if (next !== before) {
        node.parameters.jsCode = next;
        changes++;
      }
    }
  }

  return { workflow: cloned, changes, provider: { ...provider, model: targetModel } };
}

// CLI entrypoint
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node scripts/linter.mjs <workflow.json> [--swap openai|openrouter|groq|ollama|ollama-docker]');
    process.exit(2);
  }
  const wf = JSON.parse(fs.readFileSync(file, 'utf8'));
  const swapIdx = process.argv.indexOf('--swap');
  if (swapIdx !== -1 && process.argv[swapIdx + 1]) {
    const res = swapLlmProvider(wf, process.argv[swapIdx + 1]);
    process.stdout.write(JSON.stringify(res.workflow, null, 2) + '\n');
    process.exit(0);
  }
  const findings = lintN8nWorkflow(wf);
  if (findings.length === 0) {
    console.log('PASS: 0 issues found.');
    process.exit(0);
  }
  for (const f of findings) {
    console.log(`[${f.severity.toUpperCase()}] ${f.id} (${f.node}): ${f.message}\n  Fix: ${f.fix}`);
  }
  process.exit(findings.some((f) => f.severity === 'error') ? 1 : 0);
}
