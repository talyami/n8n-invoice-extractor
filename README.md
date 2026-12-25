# Gmail Invoice Extractor to Google Sheets for n8n (+ 11-Rule Workflow Linter, MCP Server & Agent Plugin)

[![n8n-invoice-extractor MCP server](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor/badges/score.svg)](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor)

A native-node n8n workflow that reads invoice and receipt emails from Gmail, extracts vendor/tax/totals as strict JSON via any OpenAI-compatible `/v1/chat/completions` endpoint (OpenAI, OpenRouter, Groq, or local Ollama), checks `subtotal + tax = total` across US and EU decimal formats, and upserts rows into Google Sheets by `email_id`.

Includes a zero-dependency **CLI & browser static linter (11 rules)**, a **1-click LLM provider swapper** (OpenAI, OpenRouter, Groq, native Ollama, Docker Ollama), a local **stdio MCP server**, and an **Agent Plugin & Skill (`plugin.json`, `.claude-plugin/`, `SKILL.md`)** for Claude Code, GitHub Copilot, Codex, Cursor, and Gemini CLI.

## Choose your setup (Free MIT vs. $9 5-Workflow Bundle vs. $150 Install)

| Option | What is included | Price |
| --- | --- | --- |
| **Free Open-Source Starter (this repo)** | Workflow #1 (`Gmail Invoice Extractor`), 17-column CSV header, dry-run Pin Data fixture, 11-rule CLI/browser linter, LLM provider swapper, stdio MCP server, and Agent Skill (`MIT`) | **$0** ([Free ZIP on Gumroad](https://talyami.gumroad.com/l/free-n8n-invoice-extractor) or clone below) |
| **Full 5-Workflow AI Business Ops Pack** | All 5 native-node n8n v1.x JSON workflows (`01 Invoice Extractor`, `02 Webhook Lead Scorer + Gmail Drafts`, `03 KB-Guarded Support Inbox Triage`, `04 1-to-4 Content Repurposer + claims_to_verify`, `05 Daily 8 AM RSS Briefing`), 3 Google Sheets CSV schemas, 3 Pin Data dry-run fixtures, and Setup Guide PDF | **$9 for first 10 buyers** with code `FIRST10` ([Get all 5 workflows for $9](https://talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10), normally $29; code `LAUNCH10` = $19 after) |
| **Done-For-You n8n Setup** | Single workflow installed on your n8n Cloud or Docker instance, OAuth + LLM credentials wired, Google Sheet configured, and verified on live test data | **$150 flat** ([Scope your install](https://talyami.github.io/n8n-invoice-extractor/tools/n8n-setup.html) or email `sidehustlerskits@gmail.com`) |

**Free browser tools (run locally in your browser, zero login):**
- [n8n AI Workflow Linter, Provider Swapper & 5-Workflow Previews](https://talyami.github.io/n8n-invoice-extractor/)
- [n8n LLM Cost Calculator (OpenAI vs. Groq vs. Local Ollama)](https://talyami.github.io/n8n-invoice-extractor/cost-calculator.html)
- [Payout Hold, Marketplace Fee Audit & Freelance Rate Calculators](https://talyami.github.io/n8n-invoice-extractor/tools/)

**Technical guides:**
- [Switching n8n AI Workflows Between OpenAI, Groq, and Local/Docker Ollama](https://talyami.github.io/n8n-invoice-extractor/guides/n8n-ollama-docker-groq-openai.html)
- [4 Bugs That Silently Break Gmail-to-Google-Sheets n8n Invoice Workflows](https://talyami.github.io/n8n-invoice-extractor/guides/4-bugs-gmail-invoice-n8n.html)

## Why this exists

Most shared n8n invoice templates break in real bookkeeping for five concrete reasons:

1. **Duplicate rows on retries.** Plain Google Sheets `append` writes a second expense row whenever Gmail polling retries. This workflow uses `appendOrUpdate` matched on `email_id`.
2. **Silent LLM arithmetic and zero-total errors.** Models sometimes misread a subtotal or tax line, or return `0, 0, 0` when extraction fails (`0 + 0 = 0`). The Code node flags empty zero-total runs and checks `subtotal + tax = total`, writing `math_mismatch` and `math_diff` columns.
3. **Corrupted EU comma-decimal totals (`1.234,55`).** Stripping commas with `replace(/[^0-9.-]/g, '')` turns `1.234,55` into `1.23455`. Both the workflow and Rule #10 (`CODE_NAIVE_NUMBER_PARSE`) handle US and EU formats cleanly.
4. **Set v3.4 field drops and batch pairing crashes.** Using `Set` v3.4 without `includeOtherFields: true` drops upstream Gmail fields if downstream nodes read `$json.subject`. Reading `$('Node').item` inside an `$input.all()` batch Code node throws when multiple emails arrive in one poll. Both are fixed and covered by automated tests.
5. **Uncapped spend and hung local runs.** `Set Config` exposes `max_tokens` and `timeout_ms`, and uses native `httpRequest v4.2` nodes (zero LangChain or third-party community packages).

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

Available MCP tools:
- `lint_n8n_workflow`: Audit any n8n workflow JSON against 11 rules (Set v3.x field drops, batch `.item` crashes, EU decimal corruption, unguarded `JSON.parse`, missing Sheets dedupe, missing timeouts/max_tokens/auth, leaked keys).
- `swap_n8n_llm_provider`: Rewrite workflow LLM endpoints and models across `openai`, `openrouter`, `groq`, `ollama`, and `ollama-docker`.
- `get_invoice_extractor_template`: Return the verified Gmail Invoice Extractor workflow pre-configured for your chosen LLM provider plus the 17-column CSV header.

### Glama MCP Directory

View this MCP server on [Glama](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor) to:
- browse the server's tools and check its quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

## What is in this repo

- `workflows/gmail-invoice-extractor-to-sheets.json`: Ready-to-import n8n workflow (`gmailTrigger v1.1`, `set v3.4`, `httpRequest v4.2`, `code v2`, `googleSheets v4.5`).
- `templates/01_invoices_tracker_template.csv`: 17-column Google Sheets header matching the workflow output 1:1.
- `fixtures/sample_invoice_email.json`: Dry-run Pin Data payload so you can test the flow before touching a live inbox.
- `scripts/linter.mjs`: Zero-dependency CLI linter (11 checks) + 1-click OpenAI/OpenRouter/Groq/Ollama (native or Docker) provider swapper.
- `scripts/mcp-server.mjs` & `mcp.json`: Zero-dependency Node.js stdio MCP server.
- `plugin.json`, `.claude-plugin/`, & `skills/n8n-workflow-audit/SKILL.md`: Multi-agent plugin and skill manifests.
- `scripts/test_workflow.mjs` & `scripts/test_mcp.mjs`: Executable Node.js test suites (`npm test`).
- `docs/`: Static web UI for the linter, provider swapper, 5-workflow previewer, LLM cost calculator, and buyer-intent calculator hub (GitHub Pages).

## 5-minute n8n workflow setup

1. Create a Google Sheet with a tab named `Invoices` and import `templates/01_invoices_tracker_template.csv`.
2. In n8n, open **Workflows -> Import from File** and select `workflows/gmail-invoice-extractor-to-sheets.json`.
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
# Run all automated workflow, plugin manifest, and MCP stdio tests
npm test

# Lint any n8n workflow JSON for 11 common bugs
node scripts/linter.mjs path/to/your-workflow.json

# Swap Set Config endpoint + model to local Ollama (or ollama-docker) and print patched JSON
node scripts/linter.mjs workflows/gmail-invoice-extractor-to-sheets.json --swap ollama-docker > ollama-workflow.json
```

## Downloads & full ops pack

- **Free packaged ZIP** (JSON + CSV + dry-run fixture + setup notes): [Download free on Gumroad ($0)](https://talyami.gumroad.com/l/free-n8n-invoice-extractor)
- **Full 5-Workflow AI Business Ops Pack** (adds AI Lead Scorer + Gmail Draft Outreach, Support Inbox Triage with missing-KB warning banners, 1-to-4 Content Repurposer with `claims_to_verify`, Daily 8 AM Briefing, all CSV templates, and Setup Guide PDF): [$9 for first 10 buyers with code `FIRST10` (normally $29)](https://talyami.gumroad.com/l/ai-ops-n8n-pack/FIRST10)
- **Need custom n8n workflow setup for your team?** Email `sidehustlerskits@gmail.com` or use the [$150 Fixed-Scope Install Builder](https://talyami.github.io/n8n-invoice-extractor/tools/n8n-setup.html).

## License

MIT
