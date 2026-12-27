---
name: n8n-workflow-audit
description: Audit exported n8n workflow JSON files for 14 failure modes (including n8n 3.0 removed legacy nodes, removed AI Agent v1 modes, Execute Sub-workflow file/URL sources, $evaluateExpression/$getPairedItem helpers, Set v3.x field drops, batch Code .item crashes, missing Google Sheets dedupe, EU comma-decimal corruption, unguarded JSON.parse, missing HTTP timeouts/max_tokens/auth, and leaked API keys), auto-convert deterministic n8n 3.0 nodes, and swap OpenAI/OpenRouter/Groq/Ollama endpoints in one command.
---

# n8n 3.0 Workflow Audit, Migration & LLM Provider Swapper Skill

Use this skill whenever the user shares an exported n8n workflow `.json` file, wants to check n8n 3.0 upgrade readiness (especially on n8n 3.5.0+ where `Settings > Migration Report` is hidden), asks why an n8n Gmail/Sheets/LLM workflow drops fields, corrupts invoice totals, or duplicates rows, or wants to switch an n8n workflow between OpenAI, OpenRouter, Groq, and local Ollama (native or Docker).

## Workflow

1. **Run the zero-dependency static linter** on the target n8n workflow JSON:
   ```bash
   node scripts/linter.mjs path/to/workflow.json
   ```
   The linter checks 14 concrete failure modes:
   - `N8N_V3_REMOVED_NODE`: Any of the 17+ legacy nodes deleted in n8n 3.0 (`Function`, `FunctionItem`, `Item Lists`, `Cron`, `Interval`, `Read/Write Binary File`, `Read PDF`, `HTML Extract`, `iCalendar`, `Convert to/from binary data`, `Workflow Trigger`, `AI Transform`, legacy `OpenAI`/`Assistant`/`Tool` nodes).
   - `N8N_V3_REMOVED_MODE_OR_VERSION`: `AI Agent` v1 modes (`conversationalAgent`, `reActAgent`, `sqlAgent`, `openAiFunctionsAgent`, `planAndExecuteAgent`), `Execute Sub-workflow` `localFile`/`url` sources, and `Edit Image` v1/v1.1.
   - `N8N_V3_REMOVED_EXPRESSION_HELPER`: `$evaluateExpression()` or `$getPairedItem()` deleted in n8n 3.0.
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

2. **Auto-convert deterministic n8n 3.0 legacy nodes (`Function`, `FunctionItem`, `Workflow Trigger`, `Read/Write Binary File`):**
   ```bash
   node scripts/linter.mjs path/to/workflow.json --migrate-v3 > migrated-v3.json
   ```

3. **Swap LLM providers cleanly without rewiring nodes:**
   ```bash
   node scripts/linter.mjs path/to/workflow.json --swap ollama-docker > ollama-workflow.json
   # Supported presets: openai, openrouter, groq, ollama, ollama-docker
   ```

## Optional MCP Server Mode

Connect this repository as a local stdio MCP server (`node scripts/mcp-server.mjs`) exposing 4 tools: `lint_n8n_workflow`, `migrate_n8n_v3_workflow`, `swap_n8n_llm_provider`, and `get_invoice_extractor_template`.
