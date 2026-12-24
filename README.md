# Gmail Invoice Extractor to Google Sheets for n8n (+ Free Workflow Linter, MCP Server & Agent Skill)

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-talyami-n8n-invoice-extractor-f58cd4d8/badge.svg)](https://www.tensorblock.co/mcp/servers/github-talyami-n8n-invoice-extractor-f58cd4d8)

[![n8n-invoice-extractor MCP server](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor/badges/score.svg)](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor)

A native-node n8n workflow that reads invoice and receipt emails from Gmail, extracts vendor/tax/totals as strict JSON via any OpenAI-compatible `/v1/chat/completions` endpoint (OpenAI, OpenRouter, Groq, or local Ollama), checks `subtotal + tax = total`, and upserts rows into Google Sheets by `email_id`.

Includes a zero-dependency **CLI & browser static linter (9 production rules)**, a **1-click LLM provider swapper** (OpenAI, OpenRouter, Groq, native Ollama, Docker Ollama), a local **stdio MCP server**, and an **Agent Skill (`SKILL.md`)** for Claude Code, Codex, Cursor, and Gemini CLI.

**Free browser tools (run locally in your browser, no login):**
- [n8n AI Workflow Linter, Provider Swapper & 5-Workflow Previews](https://talyami.github.io/n8n-invoice-extractor/)
- [n8n LLM Cost Calculator (OpenAI vs. Groq vs. Local Ollama)](https://talyami.github.io/n8n-invoice-extractor/cost-calculator.html)

**Technical guides (GitHub Pages):**
- [Switching n8n AI Workflows Between OpenAI, Groq, and Local/Docker Ollama](https://talyami.github.io/n8n-invoice-extractor/guides/n8n-ollama-docker-groq-openai.html)
- [4 Bugs That Silently Break Gmail-to-Google-Sheets n8n Invoice Workflows](https://talyami.github.io/n8n-invoice-extractor/guides/4-bugs-gmail-invoice-n8n.html)

## Why this exists

Most shared n8n invoice templates break in real bookkeeping for four concrete reasons:

1. **Duplicate rows on retries.** Plain Google Sheets `append` writes a second expense row whenever Gmail polling retries. This workflow uses `appendOrUpdate` matched on `email_id`.
2. **Silent LLM arithmetic errors.** Models sometimes misread a subtotal or tax line while getting the total right (or the reverse). The Code node checks `subtotal + tax = total` and writes `math_mismatch` and `math_diff` columns so mismatches stand out immediately.
3. **Set v3.4 field drops and batch pairing crashes.** Using `Set` v3.4 without `includeOtherFields: true` drops upstream Gmail fields if downstream nodes read `$json.subject`. Reading `$('Node').item` inside an `$input.all()` batch Code node throws when multiple emails arrive in one poll. Both are fixed and covered by automated tests.
4. **Uncapped spend and hung local runs.** `Set Config` exposes `max_tokens` and `timeout_ms`, and uses native `httpRequest v4.2` nodes (zero LangChain or third-party community packages).

## What is in this repo

- `workflows/gmail-invoice-extractor-to-sheets.json` — Ready-to-import n8n workflow (`gmailTrigger v1.1`, `set v3.4`, `httpRequest v4.2`, `code v2`, `googleSheets v4.5`).
- `templates/01_invoices_tracker_template.csv` — 17-column Google Sheets header matching the workflow output 1:1.
- `fixtures/sample_invoice_email.json` — Dry-run Pin Data payload so you can test the flow before touching a live inbox.
- `scripts/linter.mjs` — Zero-dependency CLI linter (9 production checks) + 1-click OpenAI/OpenRouter/Groq/Ollama (native or Docker) provider swapper.
- `scripts/mcp-server.mjs` — Zero-dependency Node.js stdio MCP server exposing `lint_n8n_workflow`, `swap_n8n_llm_provider`, and `get_invoice_extractor_template`.
- `skills/n8n-workflow-audit/SKILL.md` — Agent Skill for Claude Code, Codex, Cursor, and Gemini CLI.
- `scripts/test_workflow.mjs` & `scripts/test_mcp.mjs` — Executable Node.js test suites (`npm test`).
- `docs/index.html` — Static single-file web UI for the linter and provider swapper (GitHub Pages).

## Use as an MCP Server (Claude Desktop, Cursor, Windsurf, Claude Code)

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
- `lint_n8n_workflow` — Audit any n8n workflow JSON against 9 production rules (field drops, batch `.item` crashes, missing Sheets dedupe, missing timeouts/max_tokens/auth, leaked keys).
- `swap_n8n_llm_provider` — Rewrite workflow LLM endpoints and models across `openai`, `openrouter`, `groq`, `ollama`, and `ollama-docker`.
- `get_invoice_extractor_template` — Return the verified Gmail Invoice Extractor workflow pre-configured for your chosen LLM provider plus the 17-column CSV header.

### Glama MCP Directory

View this MCP server on [Glama](https://glama.ai/mcp/servers/talyami/n8n-invoice-extractor) to:
- browse the server's tools and check its quality score
- test the server online using [MCP Inspector](https://glama.ai/mcp/inspector)

## Use as an Agent Skill

Copy `skills/n8n-workflow-audit/` into your agent skills directory (for example `~/.claude/skills/n8n-workflow-audit/` or `.agents/skills/n8n-workflow-audit/`).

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
# Run all 10 workflow + MCP stdio verification tests
npm test

# Lint any n8n workflow JSON for 9 common production bugs
node scripts/linter.mjs path/to/your-workflow.json

# Swap Set Config endpoint + model to local Ollama (or ollama-docker) and print patched JSON
node scripts/linter.mjs workflows/gmail-invoice-extractor-to-sheets.json --swap ollama-docker > ollama-workflow.json
```

## Downloads & full ops pack

- **Free packaged ZIP** (JSON + CSV + dry-run fixture + setup notes): [Download free on Gumroad ($0)](https://talyami.gumroad.com/l/free-n8n-invoice-extractor)
- **Full 5-Workflow AI Business Ops Pack** (adds AI Lead Scorer + Gmail Draft Outreach, Support Inbox Triage with missing-KB warning banners, 1-to-4 Content Repurposer with `claims_to_verify`, Daily 8 AM Briefing, all CSV templates, and Setup Guide PDF): [$19 with code `LAUNCH10` (normally $29)](https://talyami.gumroad.com/l/ai-ops-n8n-pack/LAUNCH10)
- **Need custom n8n workflow setup for your team?** Email `sidehustlerskits@gmail.com` for fixed-scope deployment ($150 flat for single-workflow install, credential wiring, and test handoff).

## License

MIT
