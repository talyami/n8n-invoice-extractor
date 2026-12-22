# Gmail Invoice Extractor to Google Sheets for n8n (+ Free Workflow Linter)

A native-node n8n workflow that reads invoice and receipt emails from Gmail, extracts vendor/tax/totals as strict JSON via any OpenAI-compatible `/v1/chat/completions` endpoint (OpenAI, OpenRouter, Groq, or local Ollama), checks `subtotal + tax = total`, and upserts rows into Google Sheets by `email_id`.

**Free browser tool (runs locally in your browser, no login):** [n8n AI Workflow Linter & LLM Provider Swapper](https://talyami.github.io/n8n-invoice-extractor/)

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
- `scripts/test_workflow.mjs` — Executable Node.js test suite (`node scripts/test_workflow.mjs`).
- `docs/index.html` — Static single-file web UI for the linter and provider swapper (GitHub Pages).

## 5-minute setup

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
# Run all 5 end-to-end verification tests
node scripts/test_workflow.mjs

# Lint any n8n workflow JSON for 9 common production bugs
node scripts/linter.mjs path/to/your-workflow.json

# Swap Set Config endpoint + model to local Ollama (or ollama-docker) and print patched JSON
node scripts/linter.mjs workflows/gmail-invoice-extractor-to-sheets.json --swap ollama > ollama-workflow.json
```

## Downloads & full ops pack

- **Free packaged ZIP** (JSON + CSV + dry-run fixture + setup notes): [Download free on Gumroad ($0)](https://talyami.gumroad.com/l/free-n8n-invoice-extractor)
- **Full 5-Workflow AI Business Ops Pack** (adds AI Lead Scorer + Gmail Draft Outreach, Support Inbox Triage with missing-KB warning banners, 1-to-4 Content Repurposer with `claims_to_verify`, Daily 8 AM Briefing, all CSV templates, and Setup Guide PDF): [$19 with code `LAUNCH10` (normally $29)](https://talyami.gumroad.com/l/ai-ops-n8n-pack/LAUNCH10)
- **Need custom n8n workflow setup for your team?** Email `sidehustlerskits@gmail.com` for fixed-scope deployment ($150 flat for single-workflow install, credential wiring, and test handoff).

## License

MIT
