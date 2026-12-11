<p align="center">
  <img src="./assets/logo.svg" width="84" alt="SubRail MCP Server" />
</p>

<h1 align="center">mcp-virtual-card-ai-topup</h1>

<p align="center">
  <strong>Stdio Model Context Protocol (MCP) Server for AI Subscriptions &amp; Virtual Cards with Local Spend Guardrails</strong><br/>
  <sub>面向 Claude Code / Cursor / Codex / Antigravity 的标准 stdio MCP · 本地支出上限熔断 · 密钥自动脱敏</sub>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.ru.md">Русский</a> ·
  <a href="./SKILL.md">Agent SKILL.md</a> ·
  <a href="./server.json">server.json</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/MCP-Stdio%20JSON--RPC%202.0-111827?style=flat-square" alt="MCP Stdio" />
  <img src="https://img.shields.io/badge/Safety-Local%20Spend%20Guardrails-16A34A?style=flat-square" alt="Local Spend Guardrails" />
  <img src="https://img.shields.io/badge/Dependencies-Zero-1D4ED8?style=flat-square" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/License-MIT-475569?style=flat-square" alt="MIT License" />
</p>

---

## Overview

**`@subrail/mcp-server`** (`mcp-virtual-card-ai-topup`) is a dependency-free stdio MCP server enabling AI coding assistants (Claude Code, Cursor, Codex, Antigravity) to query AI subscription compatibility, inspect 72h virtual card BIN telemetry, run key-free dry-run simulations, and execute guarded fulfillment actions.

---

## Security Guardrails

1. **Key-Free Read & Dry-Run Tools**: `list_ai_catalog`, `recommend_card_scene`, and `dry_run_fulfillment` work with no credentials and `$0.00` balance impact.
2. **Per-Call Local Spend Ceiling (`SUBRAIL_MAX_SPEND_USD`)**: Defaults to `50` USD and rejects write calls exceeding the cap locally before emitting any HTTP request.
3. **Production Write-Lock (`SUBRAIL_ALLOW_LIVE_SPEND`)**: Live (`sk_live_*`) keys are blocked from mutating endpoints by default unless `SUBRAIL_ALLOW_LIVE_SPEND=true` is explicitly configured in the host environment.
4. **Automatic Redaction**: API keys (`sk_*`) and Bearer tokens are scrubbed from JSON-RPC responses and `stderr` diagnostics (`src/redaction.mjs`).
5. **Idempotency Preservation**: Guides agents never to rotate `Idempotency-Key` on `HTTP 202 reconciling_uncertain` and verify via `get_order_status` first.

---

## Available MCP Tools (`src/tools.mjs`)

| Tool | Auth Required | Purpose |
| :--- | :--- | :--- |
| `list_ai_catalog` | No | Filter 60 catalog SKUs by operational status, type, or protocol |
| `recommend_card_scene` | No | Query masked BIN telemetry & FX buffer for `cursor`, `midjourney`, `windsurf`, `suno` |
| `dry_run_fulfillment` | No | Execute showcase dry-run simulations (`vcard_charge`, `vcard_cross_merchant_block`, `direct_preflight`) |
| `check_balance` | Yes | Fetch balance & optional active virtual card list |
| `get_order_status` | Yes | Reconcile pending/`HTTP 202` orders & cards without duplicate writes |
| `issue_virtual_card` | Yes + Guardrail | Issue a 72h single-merchant virtual card |
| `recharge_active_card` | Yes + Guardrail | Top up an existing active card (`$5–$500`, `$0` secondary open fee) |
| `fulfill_ai_subscription` | Yes + Guardrail | Execute direct top-up or atomic inventory order |
| `mint_whitelabel_redeem_link` | Yes + Guardrail | Mint single-order buyer `/r/:token` redemption URL |

---

## Quick Configuration (`mcpServers`)

```json
{
  "mcpServers": {
    "subrail": {
      "command": "npx",
      "args": ["-y", "-p", "@subrail/mcp-server", "subrail-mcp"],
      "env": {
        "SUBRAIL_API_KEY": "sk_test_optional_for_writes",
        "SUBRAIL_MAX_SPEND_USD": "50",
        "SUBRAIL_ALLOW_LIVE_SPEND": "false"
      }
    }
  }
}
```

Or install globally from npm:

```bash
npm install -g @subrail/mcp-server
subrail-mcp --help
```

Need a sandbox API key for write tools (`issue_virtual_card`, `recharge_active_card`, `fulfill_ai_subscription`)? Sign up with email (no card required) to claim **$500 free sandbox credits (`sk_test_*`)**: <https://subrailapi.com/login?lang=en&utm_source=github_mcp>

Run tests locally:

```bash
npm test
```

## License

[MIT](./LICENSE)
