#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { lintN8nWorkflow, swapLlmProvider, PROVIDERS } from './linter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SERVER_INFO = {
  name: 'n8n-workflow-linter-mcp',
  version: '1.2.0',
};

const TOOLS = [
  {
    name: 'lint_n8n_workflow',
    description:
      'Audit an n8n workflow JSON against 9 production rules: Set v3.x field drops, batch Code node .item pairing crashes, Google Sheets append duplicates, missing HTTP timeouts, uncapped max_tokens, non-zero extraction temperature, missing hosted API auth, non-core community/LangChain node lock-in, and hardcoded API keys.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_json: {
          type: 'string',
          description: 'The exported n8n workflow JSON as a string.',
        },
      },
      required: ['workflow_json'],
    },
  },
  {
    name: 'swap_n8n_llm_provider',
    description:
      'Rewrite an n8n workflow JSON to point at OpenAI, OpenRouter, Groq, local Ollama (localhost), or Docker Ollama (host.docker.internal) in one call.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_json: {
          type: 'string',
          description: 'The exported n8n workflow JSON as a string.',
        },
        provider: {
          type: 'string',
          enum: Object.keys(PROVIDERS),
          description: 'Target provider preset: openai, openrouter, groq, ollama, or ollama-docker.',
        },
        model_override: {
          type: 'string',
          description: 'Optional model ID override (e.g. llama3.2:latest or gpt-4o-mini).',
        },
      },
      required: ['workflow_json', 'provider'],
    },
  },
  {
    name: 'get_invoice_extractor_template',
    description:
      'Return the tested, native-node Gmail Invoice Extractor to Google Sheets n8n workflow JSON (with email_id upsert dedupe and subtotal + tax = total validation), optionally pre-configured for a chosen LLM provider, plus the matching 17-column CSV header.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: {
          type: 'string',
          enum: Object.keys(PROVIDERS),
          description: 'Optional LLM provider preset (defaults to openai).',
        },
        model_override: {
          type: 'string',
          description: 'Optional model override.',
        },
      },
    },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleToolCall(name, args = {}) {
  if (name === 'lint_n8n_workflow') {
    let wf;
    try {
      wf = typeof args.workflow_json === 'string' ? JSON.parse(args.workflow_json) : args.workflow_json;
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Invalid JSON: ${err.message}` }],
      };
    }
    const findings = lintN8nWorkflow(wf);
    const summary = {
      passed: findings.length === 0,
      node_count: Array.isArray(wf?.nodes) ? wf.nodes.length : 0,
      error_count: findings.filter((f) => f.severity === 'error').length,
      warning_count: findings.filter((f) => f.severity === 'warn').length,
      findings,
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
    };
  }

  if (name === 'swap_n8n_llm_provider') {
    let wf;
    try {
      wf = typeof args.workflow_json === 'string' ? JSON.parse(args.workflow_json) : args.workflow_json;
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Invalid JSON: ${err.message}` }],
      };
    }
    const res = swapLlmProvider(wf, args.provider, args.model_override);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              provider: res.provider,
              changes: res.changes,
              workflow: res.workflow,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (name === 'get_invoice_extractor_template') {
    const rawWorkflow = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'workflows/gmail-invoice-extractor-to-sheets.json'), 'utf8'),
    );
    const csvHeader = fs
      .readFileSync(path.join(ROOT, 'templates/01_invoices_tracker_template.csv'), 'utf8')
      .trim();
    const providerKey = args.provider && PROVIDERS[args.provider] ? args.provider : 'openai';
    const swapped = swapLlmProvider(rawWorkflow, providerKey, args.model_override);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              provider: swapped.provider,
              csv_header: csvHeader,
              workflow: swapped.workflow,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `Unknown tool: ${name}` }],
  };
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  const { id, method, params } = msg;

  // Notifications have no id and expect no response
  if (id === undefined || id === null) return;

  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    });
    return;
  }

  if (method === 'ping') {
    send({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    return;
  }

  if (method === 'tools/call') {
    try {
      const result = handleToolCall(params?.name, params?.arguments);
      send({ jsonrpc: '2.0', id, result });
    } catch (err) {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: String(err?.message || err) }],
        },
      });
    }
    return;
  }

  send({
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    handleMessage(JSON.parse(trimmed));
  } catch (err) {
    send({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: `Parse error: ${err.message}` },
    });
  }
});
