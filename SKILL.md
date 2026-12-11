---
name: subrail-ai-cards-topup
description: Programmatic AI subscription fulfillment and 72h merchant-locked virtual card skill via SubRail MCP. Guides agents to run key-free dry-runs first, filter operational SKUs, reuse active cards at $0 recharge fee across 5-6 accounts, and preserve Idempotency-Key on HTTP 202 reconciling_uncertain.
---

# SubRail AI Cards & Subscription Fulfillment Skill

Use this skill when connecting an AI agent (Claude Code, Cursor, Codex, or Antigravity) to **SubRail** (`https://subrailapi.com`) for programmatic AI subscription fulfillment and merchant-locked virtual card workflows.

## 1. Key-Free First Workflow (Zero Credentials Required)

Always explore and verify eligibility before requesting any API key:

1. Call `list_ai_catalog` (`operational_only: true`) to read the live 60-SKU catalog and filter dynamically by `status === "operational"`.
   - 7 direct-topup protocols (6 live: ChatGPT, Claude, Grok, Gemini, Hermes, Devin; X Premium+ is sandbox-only while in maintenance), 19 atomic-lock inventory SKUs, and 4 virtual card scenes.
2. Call `recommend_card_scene` (`cursor | midjourney | windsurf | suno`) to retrieve live Wilson lower-bound BIN telemetry (`4865-····`, etc.), FX buffer (`8%-10%`), and 72h auto-reclaim parameters.
3. Call `dry_run_fulfillment` (`vcard_charge`, `vcard_cross_merchant_block`, `direct_preflight`, `sandbox_step`, `whitelabel_redeem`) to verify payloads and white-label links with `$0.00` balance impact.

## 2. Virtual Card Reuse & Cost Amortization

- Minting a new card (`issue_virtual_card`) incurs the initial issuance fee (standard `$2.60` starting tier, `$2.85` for `$30+` face values) and enforces a 72h limit, `8%-10%` FX buffer, and 5-decline auto-destruction.
- **Prefer `recharge_active_card` over minting new cards** whenever an active card already exists for the same merchant scene:
  - Secondary recharge fee: **`$0`**
  - Single recharge range: **`$5.00` to `$500.00`**
  - Per-card cap: **`$2,000.00`**
  - One active card routinely funds **5–6 accounts**, amortizing initial issuance cost from `$2.60 / 5 = $0.52/account` down with volume.

## 3. Strict Idempotency & `HTTP 202 reconciling_uncertain` Rule

- Every state-changing tool call attaches an `Idempotency-Key`.
- **CRITICAL**: If any write call returns `status: "reconciling_uncertain"` (HTTP `202`), **NEVER rotate or mint a new `Idempotency-Key` and NEVER blindly resend the write**.
- Instead:
  1. Call `get_order_status` with the `order_id` (if returned) and/or `include_cards: true` (`GET /v1/cards`) to check whether the charge settled.
  2. Only retry with the **exact same `idempotency_key`** once status confirms it is safe to do so.

## 4. Local Spend-Guardrail Compliance

- `SUBRAIL_MAX_SPEND_USD` defaults to `50` USD and rejects any write tool exceeding that ceiling locally before any network call is sent.
- Production keys remain write-locked locally unless `SUBRAIL_ALLOW_LIVE_SPEND=true` is explicitly configured by the operator, protecting against indirect prompt-injection spend triggers.
- Never place `SUBRAIL_API_KEY` values inside chat messages, files, or external forms; all `sk_*` credentials stay strictly server-side.

## 5. Sandbox Onboarding

Need a sandbox API key for live testing? Obtain `sk_test_*` keys ($500 free sandbox balance, no card required) from:
`https://subrailapi.com/login?lang=en&utm_source=github_mcp` (key-free dry-run tools above require no credentials).

Quick start via npm: `npx -y -p @subrail/mcp-server subrail-mcp --help`
