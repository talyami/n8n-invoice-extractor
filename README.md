# Gmail Invoice Extractor to Google Sheets for n8n (+ 14-Rule n8n 3.0 Linter, Migrator, MCP Server & Agent Plugin)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-talyami-n8n-invoice-extractor-f58cd4d8/badge.svg)](https://www.tensorblock.co/mcp/servers/github-talyami-n8n-invoice-extractor-f58cd4d8)

[![n8n-invoice-extractor MCP server](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor/badges/score.svg)](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor)

A native-node **n8n 2.x & 3.0 verified** workflow that reads invoice and receipt emails from Gmail, extracts vendor/tax/totals as strict JSON via any OpenAI-compatible `/v1/chat/completions` endpoint (OpenAI, OpenRouter, Groq, or local Ollama), checks `subtotal + tax = total` across US and EU decimal formats, and upserts rows into Google Sheets by `email_id`.

Includes a zero-dependency **CLI & browser static linter (14 rules, including n8n 3.0 removed-node checks)**, a **1-click n8n 3.0 legacy node auto-migrator (`--migrate-v3`)**, a **1-click LLM provider swapper** (OpenAI, OpenRouter, Groq, native Ollama, Docker Ollama), a local **stdio MCP server**, and an **Agent Plugin & Skill (`plugin.json`, `.claude-plugin/`, `SKILL.md`)** for Claude Code, GitHub Copilot, Codex, Cursor, and Gemini CLI.

## Choose your setup (Free MIT vs. $9 n8n 3.0 Bundle vs. $150 Migration / Install)

| Option | What is included | Price |
| --- | --- | --- |
| **Free Open-Source Starter (this repo)** | Workflow #1 (`Gmail Invoice Extractor`, verified on n8n 2.x & 3.0), 17-column CSV header, dry-run Pin Data fixture, 14-rule CLI/browser linter, `--migrate-v3` patcher, LLM swapper, stdio MCP server, and Agent Skill (`MIT`) | **$0** ([Free ZIP on Gumroad](https://talyami.gumroad.com/l/free-n8n-invoice-extractor) or clone below) |
| **Full 5-Workflow AI Business Ops Pack (n8n 2.x & 3.0 Verified)** | All 5 native-node n8n JSON workflows with zero removed n8n 3.0 nodes (`01 Invoice Extractor`, `02 Webhook Lead Scorer + Gmail Drafts`, `03 KB-Guarded Support Inbox Triage`, `04 1-to-4 Content Repurposer + claims_to_verify`, `05 Daily 8 AM RSS Briefing`), 3 Google Sheets CSV schemas, 3 Pin Data dry-run fixtures, and Setup Guide PDF | **$9 for first 10 buyers** with code `FIRST10` ([Get all 5 workflows for $9](https://talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10), normally $29; code `LAUNCH10` = $19 after) |
| **Done-For-You n8n 3.0 Migration or Live Setup** | Convert up to 3 broken n8n 1.x / 2.x workflows (`Function`, `Item Lists`, `AI Agent v1`, `Cron`, `AI Transform`) to n8n 3.0, OR install 1 pack workflow live on your n8n Cloud / Docker instance with OAuth + LLM credentials wired and tested | **$150 flat** ([Scope your migration or install](https://talyami.github.io/n8n-invoice-extractor/tools/n8n-setup.html)) |

**Free browser tools (run locally in your browser, zero login):**
- [n8n 3.0 Breaking-Change Checker & Offline Migration Tool (Missing in n8n 3.5+)](https://talyami.github.io/n8n-invoice-extractor/n8n-3-migration-checker.html)
- [n8n 14-Rule AI Workflow Linter, Provider Swapper & 5-Workflow Previews](https://talyami.github.io/n8n-invoice-extractor/)
- [n8n LLM Cost Calculator (OpenAI vs. Groq vs. Local Ollama)](https://talyami.github.io/n8n-invoice-extractor/cost-calculator.html)
- [Payout Hold, Marketplace Fee Audit & Freelance Rate Calculators](https://talyami.github.io/n8n-invoice-extractor/tools/)

**Technical guides:**
- [Switching n8n AI Workflows Between OpenAI, Groq, and Local/Docker Ollama](https://talyami.github.io/n8n-invoice-extractor/guides/n8n-ollama-docker-groq-openai.html)
- [4 Bugs That Silently Break Gmail-to-Google-Sheets n8n Invoice Workflows](https://talyami.github.io/n8n-invoice-extractor/guides/4-bugs-gmail-invoice-n8n.html)

## Why this exists

Most shared n8n templates break in real bookkeeping or fail after upgrading to **n8n 3.0** for six concrete reasons:

1. **n8n 3.0 removed 17+ legacy nodes and hid the Migration Report in 3.5.0.** Templates built on `Function`, `Item Lists`, `Cron`, `Read/Write Binary File`, `AI Transform`, or `AI Agent v1` fail to activate on n8n 3.0, and n8n 1.x support ends December 31, 2026. Our workflows use zero removed nodes, and `linter.mjs` scans and auto-converts deterministic legacy nodes offline.
2. **Duplicate rows on retries.** Plain Google Sheets `append` writes a second expense row whenever Gmail polling retries. This workflow uses `appendOrUpdate` matched on `email_id`.
3. **Silent LLM arithmetic and zero-total errors.** Models sometimes misread a subtotal or tax line, or return `0, 0, 0` when extraction fails (`0 + 0 = 0`). The Code node flags empty zero-total runs and checks `subtotal + tax = total`, writing `math_mismatch` and `math_diff` columns.
4. **Corrupted EU comma-decimal totals (`1.234,55`).** Stripping commas with `replace(/[^0-9.-]/g, '')` turns `1.234,55` into `1.23455`. Both the workflow and Rule #10 (`CODE_NAIVE_NUMBER_PARSE`) handle US and EU formats cleanly.
5. **Set v3.4 field drops and batch pairing crashes.** Using `Set` v3.4 without `includeOtherFields: true` drops upstream Gmail fields if downstream nodes read `$json.subject`. Reading `$('Node').item` inside an `$input.all()` batch Code node throws when multiple emails arrive in one poll. Both are fixed and covered by automated tests.
6. **Uncapped spend and hung local runs.** `Set Config` exposes `max_tokens` and `timeout_ms`, and uses native `httpRequest v4.2` nodes (zero LangChain or third-party community packages).

## Quick install (Claude Code, GitHub Copilot, Codex, Cursor, Skills CLI)

```bash
# Claude Code Plugin Marketplace (1-command install)
/plugin marketplace add talyami/n8n-invoice-extractor
/plugin install n8n-invoice-extractor@sidehustle-kits

# Skills CLI (Claude Code, Cursor, Codex, Gemini CLI, Windsurf)
npx skills add talyami/n8n-invoice-extractor
```

## Use as an MCP Server (Claude Desktop, Cursor, Windsurf, Claude Code, Copilot)

Requires Node.js 20+ (zero `npm install` dependencies):

```json
{
  "mcpServers": {
    "n8n-workflow-linter": {
      "command": "node",
      "args": ["/path/to/n8n-invoice-extractor/scripts/mcp-server.mjs"]
    }
  }
}
```

Available MCP tools (4):
- `lint_n8n_workflow`: Audit any n8n workflow JSON against 14 rules (n8n 3.0 removed nodes/modes/helpers, Set v3.x field drops, batch `.item` crashes, EU decimal corruption, unguarded `JSON.parse`, missing Sheets dedupe, missing timeouts/max_tokens/auth, leaked keys).
- `migrate_n8n_v3_workflow`: Auto-convert deterministic legacy nodes removed in n8n 3.0 (`Function`, `FunctionItem`, `Workflow Trigger`, `Read/Write Binary File`) and list remaining manual migration blockers.
- `swap_n8n_llm_provider`: Rewrite workflow LLM endpoints and models across `openai`, `openrouter`, `groq`, `ollama`, and `ollama-docker`.
- `get_invoice_extractor_template`: Return the n8n 2.x & 3.0 verified Gmail Invoice Extractor workflow pre-configured for your chosen LLM provider plus the 17-column CSV header.

### Glama MCP Directory

View this MCP server on [Glama](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor) to:
- browse the server's tools and check its quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

## What is in this repo

- `workflows/gmail-invoice-extractor-to-sheets.json`: Ready-to-import n8n 2.x & 3.0 workflow (`gmailTrigger v1.1`, `set v3.4`, `httpRequest v4.2`, `code v2`, `googleSheets v4.5`).
- `templates/01_invoices_tracker_template.csv`: 17-column Google Sheets header matching the workflow output 1:1.
- `fixtures/sample_invoice_email.json`: Dry-run Pin Data payload so you can test the flow before touching a live inbox.
- `scripts/linter.mjs`: Zero-dependency CLI linter (14 checks) + `--migrate-v3` patcher + 1-click OpenAI/OpenRouter/Groq/Ollama swapper.
- `scripts/mcp-server.mjs` & `mcp.json`: Zero-dependency Node.js stdio MCP server (4 tools).
- `plugin.json`, `.claude-plugin/`, & `skills/n8n-workflow-audit/SKILL.md`: Multi-agent plugin and skill manifests.
- `scripts/test_workflow.mjs` & `scripts/test_mcp.mjs`: Executable Node.js test suites (`npm test`).
- `docs/`: Static web UI for the n8n 3.0 migration checker, 14-rule linter, provider swapper, 5-workflow previewer, LLM cost calculator, and buyer-intent calculator hub (GitHub Pages).

## 5-minute n8n 2.x / 3.0 workflow setup

1. Create a Google Sheet with a tab named `Invoices` and import `templates/01_invoices_tracker_template.csv`.
2. In n8n, open the workflow menu, choose **Import from File** (note: n8n 3.0 removed *Import from URL*), and select `workflows/gmail-invoice-extractor-to-sheets.json`.
3. Connect your **Gmail OAuth2**, **Google Sheets OAuth2**, and **Header Auth** (`Authorization: Bearer YOUR_API_KEY`) credentials.
   - Note: Google Cloud apps in *Testing* mode expire OAuth refresh tokens after 7 days. Publish your OAuth app to *In Production* (or reconnect weekly).
4. Edit the `Set Config` node with your `spreadsheet_id`, `llm_endpoint`, `llm_model`, `max_tokens`, and `timeout_ms`.
   - OpenAI: `https://api.openai.com/v1/chat/completions` (`gpt-4o-mini`)
   - OpenRouter: `https://openrouter.ai/api/v1/chat/completions` (`openai/gpt-4o-mini`)
   - Groq: `https://api.groq.com/openai/v1/chat/completions` (`llama-3.3-70b-versatile`)
   - Local Ollama ($0 ongoing token cost): `http://localhost:11434/v1/chat/completions` (or `http://host.docker.internal:11434/v1/chat/completions` in Docker, `qwen2.5:7b` or `llama3.1:8b`)
5. Paste `fixtures/sample_invoice_email.json` (`input_pin_data`) into **Pin Data** on the Gmail Trigger node and run once before activating.

## Run the local tests and CLI linter

Requires Node.js 20+ (zero npm packages needed):

```bash
# Run all automated workflow, n8n 3.0 migration, plugin manifest, and MCP stdio tests
npm test

# Lint any n8n workflow JSON for 14 bugs (including n8n 3.0 removed nodes)
node scripts/linter.mjs path/to/your-workflow.json

# Auto-convert deterministic legacy nodes (Function, Binary File, Workflow Trigger) for n8n 3.0
node scripts/linter.mjs path/to/legacy-v2-workflow.json --migrate-v3 > migrated-v3.json

# Swap Set Config endpoint + model to Docker Ollama and print patched JSON
node scripts/linter.mjs workflows/gmail-invoice-extractor-to-sheets.json --swap ollama-docker > ollama-workflow.json
```

## Downloads & n8n 3.0 migration

- **Free packaged ZIP** (JSON + CSV + dry-run fixture + setup notes): [Download free on Gumroad ($0)](https://talyami.gumroad.com/l/free-n8n-invoice-extractor)
- **Full 5-Workflow AI Business Ops Pack (n8n 2.x & 3.0 Verified)** (adds AI Lead Scorer + Gmail Draft Outreach, Support Inbox Triage with missing-KB warning banners, 1-to-4 Content Repurposer with `claims_to_verify`, Daily 8 AM Briefing, all CSV templates, and Setup Guide PDF): [$9 for first 10 buyers with code `FIRST10` (normally $29)](https://talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10)
- **Need broken n8n 1.x / 2.x workflows migrated to n8n 3.0 or installed for your team?** Use the [$150 Fixed-Scope Migration & Install Builder](https://talyami.github.io/n8n-invoice-extractor/tools/n8n-setup.html).

## License

MIT
