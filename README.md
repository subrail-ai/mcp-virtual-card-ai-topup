# @subrail/mcp-server (`mcp-virtual-card-ai-topup`)

> **Definition:** SubRail MCP Server (`@subrail/mcp-server`) is a zero-dependency Node.js stdio **Programmatic AI Subscription Fulfillment & Merchant-Locked Virtual Card Rail** for Claude Code, Cursor, Codex, and MCP agents. Query 60 live SKUs key-free, issue 72-hour single-merchant virtual cards, recharge active cards at $0 fee, and enforce prompt-injection spend caps locally.

[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue.svg)](#zero-install-quickstart)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Official Platform: [https://subrailapi.com](https://subrailapi.com) · Free `$500` Sandbox Credit (No Card Required): [Claim Sandbox Key](https://subrailapi.com/login?ref=github_oss)

---

## Why SubRail MCP vs. Alternatives

| Capability | **SubRail MCP Server** | Generic Virtual Card APIs | Legacy Card-Code Scripts |
| --- | --- | --- | --- |
| **Install Footprint** | **0 dependencies** (`npx -y github:subrail-ai/mcp-virtual-card-ai-topup`) | Heavy SDK + manual HTTP wrappers | Custom brittle scrapers |
| **Key-Free Public Tools** | Live `/v1/catalog` (60 SKUs), Wilson BIN telemetry, & dry-run | Requires KYC/card funding first | None |
| **Merchant Lock & Expiry** | **72h single-merchant lock** + 8%–10% FX buffer + 5-decline burn | Open-loop cards prone to cross-merchant decline | Static one-shot codes |
| **Card Reuse Economics** | **`$0` recharge fee** (`$5–$500`, cap `$2,000`), share 1 card across 5–6 accounts | Pay full issuance fee every account | Zero reuse |
| **Prompt-Injection Guardrails** | Local `SUBRAIL_MAX_SPEND_USD` cap + live-key write lock (`SUBRAIL_ALLOW_LIVE_SPEND`) | Exposed full account balance | Unbounded spend |
| **Idempotency & Recovery** | Auto `Idempotency-Key` + strict non-rotation on `HTTP 202 reconciling_uncertain` | Duplicate charge risk on retries | Manual DB cleanup |
| **Buyer Delivery** | Zero-watermark 4-language hosted redeem links (`https://subrailapi.com/r/<rdm_*>`) | DIY frontend required | Plaintext copy-paste |

---

## Zero-Install Quickstart (`npx`)

Run immediately from GitHub via `npx` with Node.js 20+ (no `npm install`, no build step; `server.json` is pre-validated for official `@subrail/mcp-server` npm & MCP Registry publication):

```bash
npx -y github:subrail-ai/mcp-virtual-card-ai-topup --help
```

Install the agent skill (`SKILL.md`) into Claude Code, Cursor, Codex, or Antigravity:

```bash
npx skills add subrail-ai/mcp-virtual-card-ai-topup
```

### One-Click MCP Client Configuration

#### Claude Code / Claude Desktop (`claude_desktop_config.json` or `.mcp.json`)

```json
{
  "mcpServers": {
    "subrail": {
      "command": "npx",
      "args": ["-y", "github:subrail-ai/mcp-virtual-card-ai-topup"],
      "env": {
        "SUBRAIL_API_KEY": "sk_test_your_sandbox_key_optional",
        "SUBRAIL_MAX_SPEND_USD": "50",
        "SUBRAIL_ALLOW_LIVE_SPEND": "false"
      }
    }
  }
}
```

#### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "subrail": {
      "command": "npx",
      "args": ["-y", "github:subrail-ai/mcp-virtual-card-ai-topup"],
      "env": {
        "SUBRAIL_MAX_SPEND_USD": "50",
        "SUBRAIL_ALLOW_LIVE_SPEND": "false"
      }
    }
  }
}
```

#### OpenAI Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.subrail]
command = "npx"
args = ["-y", "github:subrail-ai/mcp-virtual-card-ai-topup"]

[mcp_servers.subrail.env]
SUBRAIL_MAX_SPEND_USD = "50"
SUBRAIL_ALLOW_LIVE_SPEND = "false"
```

> Tip: Omit `SUBRAIL_API_KEY` at first! The three key-free tools (`list_ai_catalog`, `recommend_card_scene`, `dry_run_fulfillment`) work out of the box against live SubRail telemetry.

---

## Available MCP Tools (9 Total)

### Key-Free Public Tools

1. **`list_ai_catalog`**: Fetches `GET /v1/catalog` (60 SKUs: 37 across 7 direct-topup protocols, 19 atomic-lock inventory SKUs, 4 virtual card scenes) and filters by `status === "operational"` by default (ChatGPT, Claude, Grok, Gemini, Hermes, Devin live; X Premium+ sandbox-only when in maintenance).
2. **`recommend_card_scene`**: Queries `GET /v1/telemetry/bins?scene=cursor|midjourney|windsurf|suno` for masked BIN (`4865-····`), Wilson lower bound, 30-day pass rate, FX buffer (`8%–10%`), and 72h auto-reclaim policy.
3. **`dry_run_fulfillment`**: Calls `POST https://subrailapi.com/v1/public/showcase-dry-run` (`vcard_charge`, `vcard_cross_merchant_block`, `direct_preflight`, `sandbox_step`, `whitelabel_redeem`) with zero registration and `$0.00` balance impact.

### Authenticated Tools (`SUBRAIL_API_KEY`)

- `sk_test_*` keys automatically route to `https://sandbox.subrailapi.com/v1`.
- Live keys automatically route to `https://subrailapi.com/v1`.

4. **`check_balance`**: Calls `GET /v1/balance` (and optional `GET /v1/cards`).
5. **`get_order_status`**: Calls `GET /v1/orders/{id}` and/or `GET /v1/cards` to resolve pending or `reconciling_uncertain` transactions safely.
6. **`issue_virtual_card`**: Calls `POST /v1/cards/disposable` (72h limit, `8%–10%` FX buffer, 5-decline auto-destroy; Live opening fee from `$2.60`, `$2.85` for `$30+`, down to `$1.10` at 8-tier USDT SVIP).
7. **`recharge_active_card`**: Calls `POST /v1/cards/{id}/recharge` (`$5.00–$500.00` per top-up, `$2,000.00` card cap, **`$0` secondary issuance fee**). Share 1 active card across 5–6 accounts (`$2.60 / 5 = $0.52/account`, SVIP `$1.10 / 5 = $0.22/account`).
8. **`fulfill_ai_subscription`**: Executes `POST /v1/fulfillments/direct` or `POST /v1/inventory/orders` after verifying SKU price against `SUBRAIL_MAX_SPEND_USD`.
9. **`mint_whitelabel_redeem_link`**: Calls `POST /v1/redemptions` to generate zero-watermark 4-language buyer delivery URLs (`https://subrailapi.com/r/<rdm_*>`).

---

## Prompt-Injection & Spend Guardrails

1. **Live Write Lock (`SUBRAIL_ALLOW_LIVE_SPEND=false` by default)**: Even if a live key is configured, all spend-bearing write tools are blocked locally unless `SUBRAIL_ALLOW_LIVE_SPEND=true` is explicitly set. Read-only inspection (`check_balance`, `get_order_status`) still works safely.
2. **Per-Call Spend Ceiling (`SUBRAIL_MAX_SPEND_USD`, default `50`)**: Any write tool requesting above the configured USD ceiling is rejected locally before any HTTP call leaves the process. For SKU orders, the server cross-checks catalog wholesale pricing so an omitted estimate cannot bypass the cap.
3. **Strict `HTTP 202 reconciling_uncertain` Protocol**: Write responses returning `202 reconciling_uncertain` instruct the agent NEVER to rotate `Idempotency-Key`, preventing double charges.
4. **Regex Secret Redaction**: All `sk_test_*`, live secret keys, and `Bearer` headers are scrubbed from tool errors, logs, and diagnostic output.

---

## Funding & Sandbox Onboarding

- **Free `$500` Sandbox Test Credit (no card binding)**: [https://subrailapi.com/login?ref=github_oss](https://subrailapi.com/login?ref=github_oss)
- **Live Balance Top-Up**: 0% fee USDT (`BEP20` / `TRC20`, `$10` minimum) in the SubRail Console.
- **Peer Referral Growth Bonus**: Invite a peer merchant who completes **`>= $100` net USDT deposit** and **`>= $35` settled spend** within 30 days — the referrer unlocks **30 days of Super SVIP** (`$1.85` card open fee tier + rebate) and the referee receives **30 days of Mini VIP**.

## Third-Party Trademark Notice

SubRail is an independent **Programmatic AI Subscription Fulfillment & Merchant-Locked Virtual Card Rail**. Names such as ChatGPT / OpenAI, Claude / Anthropic, Gemini / Google, Grok / xAI, Cursor, Midjourney, Windsurf, Suno, Devin, and X Premium are trademarks of their respective owners. SubRail is not affiliated with, sponsored by, or endorsed by these third-party providers.

## License

MIT — see [LICENSE](LICENSE).
