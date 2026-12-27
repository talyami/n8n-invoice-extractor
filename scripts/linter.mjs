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
    label: 'Local Ollama - Docker ($0)',
    endpoint: 'http://host.docker.internal:11434/v1/chat/completions',
    model: 'qwen2.5:7b',
    notes: 'Use this when n8n runs in Docker and Ollama runs on the host machine ($0 token fees).',
  },
};

export const N8N_V3_REMOVED_NODES = {
  'n8n-nodes-base.function': {
    replacement: 'n8n-nodes-base.code (Code v2, Run Once for All Items)',
    autoMigratable: true,
  },
  'n8n-nodes-base.functionItem': {
    replacement: 'n8n-nodes-base.code (Code v2, Run Once for Each Item)',
    autoMigratable: true,
  },
  'n8n-nodes-base.itemLists': {
    replacement: 'Split Out, Aggregate, Sort, Limit, Remove Duplicates, or Summarize node',
    autoMigratable: false,
  },
  'n8n-nodes-base.cron': {
    replacement: 'n8n-nodes-base.scheduleTrigger (Schedule Trigger)',
    autoMigratable: false,
  },
  'n8n-nodes-base.interval': {
    replacement: 'n8n-nodes-base.scheduleTrigger (Schedule Trigger)',
    autoMigratable: false,
  },
  'n8n-nodes-base.readBinaryFile': {
    replacement: 'n8n-nodes-base.readWriteFile (Read/Write Files from Disk, operation: read)',
    autoMigratable: true,
  },
  'n8n-nodes-base.readBinaryFiles': {
    replacement: 'n8n-nodes-base.readWriteFile (Read/Write Files from Disk, operation: read)',
    autoMigratable: true,
  },
  'n8n-nodes-base.writeBinaryFile': {
    replacement: 'n8n-nodes-base.readWriteFile (Read/Write Files from Disk, operation: write)',
    autoMigratable: true,
  },
  'n8n-nodes-base.readPDF': {
    replacement: 'n8n-nodes-base.extractFromFile (Extract from File, operation: pdf)',
    autoMigratable: false,
  },
  'n8n-nodes-base.htmlExtract': {
    replacement: 'n8n-nodes-base.html (HTML node, operation: extractHtmlContent)',
    autoMigratable: false,
  },
  'n8n-nodes-base.iCalendar': {
    replacement: 'n8n-nodes-base.convertToFile (Convert to File, operation: iCal)',
    autoMigratable: false,
  },
  'n8n-nodes-base.moveBinaryData': {
    replacement: 'n8n-nodes-base.convertToFile or n8n-nodes-base.extractFromFile',
    autoMigratable: false,
  },
  'n8n-nodes-base.workflowTrigger': {
    replacement: 'n8n-nodes-base.n8nTrigger (n8n Trigger)',
    autoMigratable: true,
  },
  'n8n-nodes-base.aiTransform': {
    replacement: 'n8n-nodes-base.code (AI Transform cannot execute on n8n 3.0)',
    autoMigratable: false,
  },
  'n8n-nodes-base.openAi': {
    replacement: 'n8n-nodes-base.httpRequest (/v1/chat/completions) or current OpenAI node',
    autoMigratable: false,
  },
  '@n8n/n8n-nodes-langchain.openAiAssistant': {
    replacement: 'Current OpenAI node or native n8n-nodes-base.httpRequest',
    autoMigratable: false,
  },
  '@n8n/n8n-nodes-langchain.lmOpenAi': {
    replacement: '@n8n/n8n-nodes-langchain.lmChatOpenAi (OpenAI Chat Model) or native httpRequest',
    autoMigratable: false,
  },
  '@n8n/n8n-nodes-langchain.toolHttpRequest': {
    replacement: 'n8n-nodes-base.httpRequest connected to Tool input, or direct httpRequest',
    autoMigratable: false,
  },
  '@n8n/n8n-nodes-langchain.manualChatTrigger': {
    replacement: '@n8n/n8n-nodes-langchain.chatTrigger (Chat Trigger)',
    autoMigratable: false,
  },
  '@n8n/n8n-nodes-langchain.memoryChatRetriever': {
    replacement: 'Chat Memory Manager node or Chat Trigger session loading',
    autoMigratable: false,
  },
};

const REMOVED_V3_AGENT_MODES = new Set([
  'conversationalAgent',
  'reActAgent',
  'sqlAgent',
  'openAiFunctionsAgent',
  'planAndExecuteAgent',
]);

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
      fix: 'In n8n, open the workflow menu and choose Download / Export JSON.',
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
    const version = Number(node.typeVersion || 1);
    const params = node.parameters || {};
    const paramsStr = JSON.stringify(params);

    // 12. n8n 3.0 removed legacy nodes (fatal on n8n 3.0 startup / execution)
    if (Object.prototype.hasOwnProperty.call(N8N_V3_REMOVED_NODES, type)) {
      const info = N8N_V3_REMOVED_NODES[type];
      findings.push({
        id: 'N8N_V3_REMOVED_NODE',
        severity: 'error',
        node: node.name,
        message: `Node type "${type}" was removed in n8n 3.0. Workflows containing it fail to activate or execute on n8n 3.x.`,
        fix: `Replace with ${info.replacement}${info.autoMigratable ? ' (or run --migrate-v3 to convert automatically).' : '.'}`,
      });
    }

    // 13. n8n 3.0 removed modes and older node versions (AI Agent v1, Execute Sub-workflow file/URL, Edit Image v1)
    if (type === '@n8n/n8n-nodes-langchain.agent') {
      const agentMode = String(params.agent || '');
      if (version < 2 || (agentMode && REMOVED_V3_AGENT_MODES.has(agentMode))) {
        findings.push({
          id: 'N8N_V3_REMOVED_MODE_OR_VERSION',
          severity: 'error',
          node: node.name,
          message: `AI Agent node (v${version}${agentMode ? `, mode="${agentMode}"` : ''}) uses a v1 agent mode removed in n8n 3.0.`,
          fix: 'Migrate to AI Agent v2+ (Tools Agent) or replace with a native n8n-nodes-base.httpRequest node.',
        });
      }
    }
    if (type === 'n8n-nodes-base.executeWorkflow' && (params.source === 'localFile' || params.source === 'url')) {
      findings.push({
        id: 'N8N_V3_REMOVED_MODE_OR_VERSION',
        severity: 'error',
        node: node.name,
        message: `Execute Sub-workflow source="${params.source}" was removed in n8n 3.0 and throws at runtime.`,
        fix: 'Switch Execute Sub-workflow Source to "database" (by workflow ID) or "parameter" (inline JSON).',
      });
    }
    if (type === 'n8n-nodes-base.editImage' && version < 2) {
      findings.push({
        id: 'N8N_V3_REMOVED_MODE_OR_VERSION',
        severity: 'error',
        node: node.name,
        message: `Edit Image node v${version} was removed in n8n 3.0.`,
        fix: 'Upgrade the Edit Image node to version 2 and re-test blur/text settings.',
      });
    }

    // 14. n8n 3.0 removed expression helpers ($evaluateExpression, $getPairedItem)
    if (/\$evaluateExpression\s*\(|\$getPairedItem\s*\(/.test(paramsStr)) {
      findings.push({
        id: 'N8N_V3_REMOVED_EXPRESSION_HELPER',
        severity: 'error',
        node: node.name,
        message: 'Uses $evaluateExpression() or $getPairedItem(), both of which were removed in n8n 3.0.',
        fix: "Replace with explicit JavaScript logic or $('Node Name').all() indexed by item position.",
      });
    }

    // 2. Set v3.x drops upstream trigger fields unless includeOtherFields is true
    if (type === 'n8n-nodes-base.set' && version >= 3 && params.includeOtherFields !== true) {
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
    if (type === 'n8n-nodes-base.code' || type === 'n8n-nodes-base.function' || type === 'n8n-nodes-base.functionItem') {
      const code = String(params.jsCode || params.functionCode || '');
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

export function migrateN8nV3(workflow) {
  if (!workflow || !Array.isArray(workflow.nodes)) {
    throw new Error('Invalid n8n workflow JSON: missing top-level "nodes" array.');
  }
  const cloned = JSON.parse(JSON.stringify(workflow));
  const migrated = [];
  const manualBlockers = [];

  for (const node of cloned.nodes) {
    const type = String(node.type || '');
    const version = Number(node.typeVersion || 1);
    const params = node.parameters || {};

    if (type === 'n8n-nodes-base.function') {
      const legacyCode = String(params.functionCode || '');
      node.type = 'n8n-nodes-base.code';
      node.typeVersion = 2;
      node.parameters = {
        mode: 'runOnceForAllItems',
        jsCode: legacyCode.replace(/\bitems\b/g, '$input.all()'),
      };
      migrated.push({ node: node.name, from: type, to: 'n8n-nodes-base.code (v2, runOnceForAllItems)' });
      continue;
    }

    if (type === 'n8n-nodes-base.functionItem') {
      const legacyCode = String(params.functionCode || '');
      node.type = 'n8n-nodes-base.code';
      node.typeVersion = 2;
      node.parameters = {
        mode: 'runOnceForEachItem',
        jsCode: legacyCode,
      };
      migrated.push({ node: node.name, from: type, to: 'n8n-nodes-base.code (v2, runOnceForEachItem)' });
      continue;
    }

    if (type === 'n8n-nodes-base.workflowTrigger') {
      node.type = 'n8n-nodes-base.n8nTrigger';
      node.typeVersion = 1;
      node.parameters = { events: params.events || ['activate', 'update'] };
      migrated.push({ node: node.name, from: type, to: 'n8n-nodes-base.n8nTrigger (v1)' });
      continue;
    }

    if (type === 'n8n-nodes-base.readBinaryFile' || type === 'n8n-nodes-base.readBinaryFiles') {
      const selector = params.filePath || params.fileSelector || '';
      const prop = params.dataPropertyName || 'data';
      node.type = 'n8n-nodes-base.readWriteFile';
      node.typeVersion = 1;
      node.parameters = {
        operation: 'read',
        fileSelector: selector,
        options: { dataPropertyName: prop },
      };
      migrated.push({ node: node.name, from: type, to: 'n8n-nodes-base.readWriteFile (v1, read)' });
      continue;
    }

    if (type === 'n8n-nodes-base.writeBinaryFile') {
      const fileName = params.fileName || '';
      const prop = params.dataPropertyName || 'data';
      node.type = 'n8n-nodes-base.readWriteFile';
      node.typeVersion = 1;
      node.parameters = {
        operation: 'write',
        fileName,
        dataPropertyName: prop,
        options: {},
      };
      migrated.push({ node: node.name, from: type, to: 'n8n-nodes-base.readWriteFile (v1, write)' });
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(N8N_V3_REMOVED_NODES, type)) {
      manualBlockers.push({
        node: node.name,
        reason: `Removed node "${type}" requires manual mapping to ${N8N_V3_REMOVED_NODES[type].replacement}.`,
      });
    } else if (type === '@n8n/n8n-nodes-langchain.agent' && (version < 2 || REMOVED_V3_AGENT_MODES.has(String(params.agent || '')))) {
      manualBlockers.push({
        node: node.name,
        reason: `AI Agent v${version} (${params.agent || 'legacy mode'}) must be rebuilt as Tools Agent (v2+) or native httpRequest.`,
      });
    } else if (type === 'n8n-nodes-base.executeWorkflow' && (params.source === 'localFile' || params.source === 'url')) {
      manualBlockers.push({
        node: node.name,
        reason: `Execute Sub-workflow source="${params.source}" must be changed to "database" or "parameter".`,
      });
    } else if (type === 'n8n-nodes-base.editImage' && version < 2) {
      manualBlockers.push({
        node: node.name,
        reason: `Edit Image v${version} must be upgraded to v2 and re-verified.`,
      });
    }
  }

  return {
    workflow: cloned,
    migrated_count: migrated.length,
    migrated,
    manual_blocker_count: manualBlockers.length,
    manual_blockers: manualBlockers,
  };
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
    console.error('Usage: node scripts/linter.mjs <workflow.json> [--swap openai|openrouter|groq|ollama|ollama-docker] [--migrate-v3]');
    process.exit(2);
  }
  const wf = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (process.argv.includes('--migrate-v3')) {
    const res = migrateN8nV3(wf);
    process.stdout.write(JSON.stringify(res.workflow, null, 2) + '\n');
    process.exit(0);
  }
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
