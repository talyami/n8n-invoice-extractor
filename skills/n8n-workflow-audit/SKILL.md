---
name: n8n-workflow-audit
description: Audit exported n8n workflow JSON files for 11 silent bugs (Set v3.x field drops, batch Code node .item pairing crashes, missing Google Sheets dedupe, EU comma-decimal corruption, unguarded JSON.parse, missing HTTP timeouts, uncapped max_tokens, missing hosted auth, non-zero extraction temperature, LangChain lock-in, and leaked API keys) and swap OpenAI/OpenRouter/Groq/Ollama endpoints in one command.
---

# n8n Workflow Audit & LLM Provider Swapper Skill

Use this skill whenever the user shares an exported n8n workflow `.json` file, asks why an n8n Gmail/Sheets/LLM workflow drops fields, corrupts invoice totals, or duplicates rows, or wants to switch an n8n workflow between OpenAI, OpenRouter, Groq, and local Ollama (native or Docker).

## Workflow

1. **Run the zero-dependency static linter** on the target n8n workflow JSON:
   ```bash
   node scripts/linter.mjs path/to/workflow.json
   ```
   The linter checks 11 concrete failure modes:
   - `HARDCODED_SECRET_LEAK`: OpenAI, OpenRouter, Groq, Anthropic, or raw Bearer tokens committed in JSON.
   - `SET_DROPS_TRIGGER_FIELDS`: `n8n-nodes-base.set` v3.x missing `includeOtherFields: true` when downstream nodes read `$json.<field>`.
   - `CODE_NODE_ITEM_IN_BATCH`: `$('Node').item` used inside an `$input.all()` batch script (throws on multi-item polls).
   - `CODE_NAIVE_NUMBER_PARSE`: `replace(/[^0-9.-]/g, '')` in a Code node, which turns EU comma-decimal amounts (`"1.234,55"`) into `1.23455`.
   - `CODE_UNSAFE_JSON_PARSE`: `JSON.parse()` called in a Code node without `try/catch` (one malformed LLM reply aborts the entire batch).
   - `SHEETS_APPEND_NO_DEDUPE`: Google Sheets `append` (or `appendOrUpdate` without `matchingColumns`) duplicating rows on trigger retries.
   - `HTTP_MISSING_TIMEOUT`: LLM `httpRequest` node without `options.timeout` (hangs workers on stalled API/Ollama calls).
   - `LLM_MISSING_MAX_TOKENS`: LLM request payload without `max_tokens` / `max_completion_tokens`.
   - `LLM_NONZERO_EXTRACTION_TEMP`: Structured JSON extraction call missing `temperature: 0`.
   - `HTTP_MISSING_HOSTED_AUTH`: Hosted LLM API (`api.openai.com`, `openrouter.ai`, `api.groq.com`, `api.anthropic.com`) without Header Auth credentials.
   - `COMMUNITY_OR_LANGCHAIN_NODE`: Non-core or LangChain nodes that lock the workflow to a single provider or break across n8n upgrades.

2. **Swap LLM providers cleanly without rewiring nodes:**
   ```bash
   node scripts/linter.mjs path/to/workflow.json --swap ollama > ollama-workflow.json
   # Supported presets: openai, openrouter, groq, ollama, ollama-docker
   ```
   Use `ollama-docker` (`http://host.docker.internal:11434/v1/chat/completions`) whenever n8n runs inside Docker and Ollama runs on the host machine.

3. **Apply minimal fixes and re-verify:**
   - For `SET_DROPS_TRIGGER_FIELDS`, add `"includeOtherFields": true` on the Set node and reference upstream trigger nodes explicitly via `$('Trigger Name').item.json`.
   - For `CODE_NODE_ITEM_IN_BATCH`, fetch upstream items once with `const src = $('Trigger Name').all();` and index by loop position `(src[idx] || src[0])?.json`.
   - For `CODE_NAIVE_NUMBER_PARSE`, check `/,\d{1,2}$/` before stripping commas so `"1.234,55"` parses as `1234.55`.
   - For `CODE_UNSAFE_JSON_PARSE`, strip markdown code fences and wrap `JSON.parse` in `try/catch`.
   - For `SHEETS_APPEND_NO_DEDUPE`, switch to `operation: "appendOrUpdate"` with `matchingColumns: ["email_id"]` (or another stable unique ID).
   - Re-run `node scripts/linter.mjs` until it prints `PASS: 0 issues found.`

## Optional MCP Server Mode

You can also connect this repository directly as a local stdio MCP server (`node scripts/mcp-server.mjs`) exposing `lint_n8n_workflow`, `swap_n8n_llm_provider`, and `get_invoice_extractor_template`.
