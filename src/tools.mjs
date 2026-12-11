import {
  GuardrailError,
  assertSpendAuthorized,
  validateIdempotencyKey,
  validateScene
} from './guardrails.mjs';
import { classifyApiKey, redactValue } from './redaction.mjs';

const VALID_DRY_RUN_ACTIONS = new Set([
  'vcard_charge',
  'vcard_cross_merchant_block',
  'direct_preflight',
  'sandbox_step',
  'whitelabel_redeem'
]);

const VALID_FULFILLMENT_TYPES = new Set(['direct_topup', 'inventory']);
const VALID_LOCALES = new Set(['zh-CN', 'zh', 'en', 'ru', 'es']);
const SAFE_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function assertSafeId(value, fieldName) {
  if (typeof value !== 'string' || !SAFE_ID_RE.test(value.trim())) {
    throw new GuardrailError(
      'INVALID_PARAMETER',
      `${fieldName} must be a non-empty identifier (1-128 chars matching [A-Za-z0-9._:-]).`
    );
  }
  return value.trim();
}

export const TOOL_DEFINITIONS = [
  {
    name: 'list_ai_catalog',
    description:
      'Key-free public tool. Fetch SubRail 60-SKU catalog across 7 direct-topup protocols, 19 atomic-lock inventory SKUs, and 4 virtual card scenes. Filters by status === "operational" by default.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        operational_only: {
          type: 'boolean',
          description: 'When true (default), return only SKUs with status === "operational".',
          default: true
        },
        fulfillment_type: {
          type: 'string',
          enum: ['all', 'direct_topup', 'inventory', 'disposable_card'],
          description: 'Optional fulfillment category filter.'
        },
        protocol: {
          type: 'string',
          description: 'Optional protocol filter (e.g. chatgpt, claude, gemini, grok, cursor, midjourney).'
        }
      }
    }
  },
  {
    name: 'recommend_card_scene',
    description:
      'Key-free public tool. Query live Wilson lower-bound BIN telemetry, pass rate, FX buffer, and merchant-lock guidance for cursor, midjourney, windsurf, or suno virtual cards (including $0 recharge fee 5-6 account amortization math).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['scene'],
      properties: {
        scene: {
          type: 'string',
          enum: ['cursor', 'midjourney', 'windsurf', 'suno'],
          description: 'Target AI merchant scene.'
        }
      }
    }
  },
  {
    name: 'dry_run_fulfillment',
    description:
      'Key-free public tool. Execute a zero-registration sandbox dry-run against SubRail showcase endpoint (0 balance deducted) to preview virtual cards, cross-merchant lock protection, direct preflight, or white-label redemption.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: [
            'vcard_charge',
            'vcard_cross_merchant_block',
            'direct_preflight',
            'sandbox_step',
            'whitelabel_redeem'
          ],
          default: 'vcard_charge',
          description: 'Dry-run simulation action.'
        },
        scene: {
          type: 'string',
          enum: ['cursor', 'midjourney', 'windsurf', 'suno'],
          description: 'Optional card scene for virtual-card simulations.'
        },
        sku_code: {
          type: 'string',
          description: 'Optional SKU code (e.g. GPT_PLUS_1M, AI_VCARD_CURSOR_20).'
        }
      }
    }
  },
  {
    name: 'check_balance',
    description:
      'Read-only authenticated tool (requires SUBRAIL_API_KEY). Fetch current SubRail account balance and optionally list active reusable virtual cards.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        include_cards: {
          type: 'boolean',
          default: false,
          description: 'Also retrieve active virtual cards via GET /v1/cards.'
        }
      }
    }
  },
  {
    name: 'get_order_status',
    description:
      'Read-only authenticated tool (requires SUBRAIL_API_KEY). Inspect an order by order_id or list virtual cards to resolve HTTP 202 reconciling_uncertain states without rotating Idempotency-Key.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        order_id: {
          type: 'string',
          description: 'Order identifier returned by a prior fulfillment or card call.'
        },
        include_cards: {
          type: 'boolean',
          default: false,
          description: 'Also fetch GET /v1/cards for reconciliation.'
        }
      }
    }
  },
  {
    name: 'issue_virtual_card',
    description:
      'Spend-guarded write tool. Issue a 72h merchant-locked disposable virtual card (with 8%-10% FX buffer and 5-decline auto-destroy). Prefer recharge_active_card if you already hold an active card for the same merchant to pay $0 re-issuance fee.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['scene', 'amount_usd'],
      properties: {
        scene: {
          type: 'string',
          enum: ['cursor', 'midjourney', 'windsurf', 'suno'],
          description: 'Single merchant scene lock.'
        },
        amount_usd: {
          type: 'number',
          minimum: 1,
          maximum: 2000,
          description: 'Card face value in USD (capped locally by SUBRAIL_MAX_SPEND_USD).'
        },
        note: {
          type: 'string',
          description: 'Optional operator label.'
        },
        idempotency_key: {
          type: 'string',
          description: 'Optional idempotency key. Keep unchanged across retries.'
        }
      }
    }
  },
  {
    name: 'recharge_active_card',
    description:
      'Spend-guarded write tool. Recharge an existing active virtual card ($5.00-$500.00 per recharge, $2,000.00 card cap) with $0 secondary issuance fee so 1 active card can fund 5-6 accounts. On HTTP 202 reconciling_uncertain, NEVER rotate idempotency_key.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['card_id', 'amount_usd'],
      properties: {
        card_id: {
          type: 'string',
          description: 'Active virtual card identifier.'
        },
        amount_usd: {
          type: 'number',
          minimum: 5,
          maximum: 500,
          description: 'Recharge amount in USD ($5.00-$500.00, capped by SUBRAIL_MAX_SPEND_USD).'
        },
        idempotency_key: {
          type: 'string',
          description: 'Idempotency key; never rotate on HTTP 202 reconciling_uncertain.'
        }
      }
    }
  },
  {
    name: 'fulfill_ai_subscription',
    description:
      'Spend-guarded write tool. Execute a 7-protocol direct top-up (POST /v1/fulfillments/direct) or atomic-lock inventory order (POST /v1/inventory/orders) for an operational SKU.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['sku_code'],
      properties: {
        sku_code: {
          type: 'string',
          description: 'Catalog SKU code (verify status === "operational" via list_ai_catalog first).'
        },
        fulfillment_type: {
          type: 'string',
          enum: ['direct_topup', 'inventory'],
          default: 'direct_topup',
          description: 'Execution path.'
        },
        target_credential: {
          type: 'string',
          description: 'Account session/cookie credential payload for direct_topup.'
        },
        payment_region: {
          type: 'string',
          description: 'Optional billing region code (e.g. US, PH, SG).'
        },
        auto_cancel_renewal: {
          type: 'boolean',
          default: true,
          description: 'Attempt auto-cancel renewal where protocol supports it.'
        },
        quantity: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          default: 1,
          description: 'Quantity for inventory orders.'
        },
        estimated_usd: {
          type: 'number',
          minimum: 0.01,
          maximum: 2000,
          description: 'Expected USD cost checked alongside catalog price against SUBRAIL_MAX_SPEND_USD.'
        },
        idempotency_key: {
          type: 'string',
          description: 'Idempotency key; keep unchanged across retries.'
        }
      }
    }
  },
  {
    name: 'mint_whitelabel_redeem_link',
    description:
      'Spend-guarded write tool. Mint a zero-watermark 4-language buyer redemption URL (https://subrailapi.com/r/<rdm_*>) via POST /v1/redemptions.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        sku_code: {
          type: 'string',
          description: 'SKU code if allocating a new redemption voucher.'
        },
        order_id: {
          type: 'string',
          description: 'Existing paid order ID to bind to a white-label redemption page.'
        },
        brand_name: {
          type: 'string',
          description: 'Custom storefront brand name.'
        },
        hosted_skin: {
          type: 'string',
          description: 'Optional hosted theme identifier.'
        },
        locale: {
          type: 'string',
          enum: ['zh-CN', 'en', 'zh', 'ru', 'es'],
          default: 'en',
          description: 'Default redemption page language.'
        },
        estimated_usd: {
          type: 'number',
          minimum: 0,
          maximum: 2000,
          description: 'Expected USD cost verified against SUBRAIL_MAX_SPEND_USD.'
        },
        idempotency_key: {
          type: 'string',
          description: 'Idempotency key; keep unchanged across retries.'
        }
      }
    }
  }
];

function wrapReconcilingResponse(toolName, res) {
  return {
    ok: false,
    status: 'reconciling_uncertain',
    reconciling_uncertain: true,
    http_status: res.httpStatus,
    tool: toolName,
    idempotency_key_used: res.idempotencyKeyUsed,
    critical_guidance:
      'HTTP 202 reconciling_uncertain received. DO NOT rotate Idempotency-Key or submit a new key. Call get_order_status or check_balance(include_cards=true) to inspect settlement before retrying with the exact same idempotency_key.',
    upstream: res.data
  };
}

export function createToolHandlers({ env = process.env, httpClient }) {
  async function lookupSku(skuCode, { throwOnError = false } = {}) {
    try {
      const res = await httpClient.request('GET', '/catalog', { auth: false });
      const skus = Array.isArray(res.data?.skus) ? res.data.skus : [];
      return skus.find((item) => item?.sku_code === skuCode) || null;
    } catch (err) {
      if (throwOnError) {
        throw new GuardrailError(
          'CATALOG_LOOKUP_FAILED',
          `Cannot verify price or operational status for SKU "${skuCode}" because /catalog failed (${err?.code || 'NETWORK_ERROR'}). Failing closed before any spend.`,
          { sku_code: skuCode }
        );
      }
      return null;
    }
  }

  return {
    async list_ai_catalog(args = {}) {
      const operationalOnly = args.operational_only !== false;
      const fulfillmentType = args.fulfillment_type || 'all';
      const protocolFilter = typeof args.protocol === 'string' ? args.protocol.trim().toLowerCase() : '';

      const res = await httpClient.request('GET', '/catalog', { auth: false });
      const allSkus = Array.isArray(res.data?.skus) ? res.data.skus : [];
      const filtered = allSkus.filter((sku) => {
        if (operationalOnly && sku?.status !== 'operational') {
          return false;
        }
        if (fulfillmentType !== 'all' && sku?.fulfillment_type !== fulfillmentType) {
          return false;
        }
        if (protocolFilter && String(sku?.protocol || '').toLowerCase() !== protocolFilter) {
          return false;
        }
        return true;
      });

      return {
        ok: true,
        total_in_catalog: res.data?.total ?? allSkus.length,
        operational_only: operationalOnly,
        matched_count: filtered.length,
        skus: filtered
      };
    },

    async recommend_card_scene(args = {}) {
      const scene = validateScene(args.scene);
      const res = await httpClient.request('GET', '/telemetry/bins', {
        auth: false,
        query: { scene }
      });

      return {
        ok: true,
        scene,
        telemetry: res.data,
        amortization_note: {
          secondary_recharge_fee_usd: 0,
          recharge_range_usd: [5, 500],
          card_cap_usd: 2000,
          example_5_accounts_standard_per_account_usd: 0.52,
          example_5_accounts_svip_per_account_usd: 0.22
        }
      };
    },

    async dry_run_fulfillment(args = {}) {
      const action = typeof args.action === 'string' ? args.action.trim() : 'vcard_charge';
      if (!VALID_DRY_RUN_ACTIONS.has(action)) {
        throw new GuardrailError(
          'INVALID_PARAMETER',
          `Unsupported dry-run action "${action}". Expected one of: ${Array.from(VALID_DRY_RUN_ACTIONS).join(', ')}.`
        );
      }

      const payload = { action };
      if (args.scene !== undefined) {
        payload.scene = validateScene(args.scene);
      }
      if (typeof args.sku_code === 'string' && args.sku_code.trim()) {
        payload.sku_code = args.sku_code.trim();
      }

      const res = await httpClient.request('POST', '/public/showcase-dry-run', {
        auth: false,
        body: payload
      });

      return {
        ok: true,
        key_free_dry_run: true,
        result: res.data,
        next_step: 'Configure SUBRAIL_API_KEY (sk_test_*) from https://subrailapi.com/login to run authenticated sandbox calls'
      };
    },

    async check_balance(args = {}) {
      const balanceRes = await httpClient.request('GET', '/balance', { auth: true });
      const out = {
        ok: true,
        key_mode: classifyApiKey(env?.SUBRAIL_API_KEY).mode,
        balance: balanceRes.data
      };
      if (args.include_cards === true) {
        const cardsRes = await httpClient.request('GET', '/cards', { auth: true });
        out.cards = cardsRes.data;
      }
      return out;
    },

    async get_order_status(args = {}) {
      const hasOrderId = typeof args.order_id === 'string' && args.order_id.trim() !== '';
      const includeCards = args.include_cards === true;
      if (!hasOrderId && !includeCards) {
        throw new GuardrailError(
          'INVALID_PARAMETER',
          'Provide order_id and/or set include_cards=true to inspect settlement status.'
        );
      }

      const out = { ok: true };
      if (hasOrderId) {
        const orderId = assertSafeId(args.order_id, 'order_id');
        const orderRes = await httpClient.request('GET', `/orders/${encodeURIComponent(orderId)}`, {
          auth: true
        });
        out.order = orderRes.data;
      }
      if (includeCards) {
        const cardsRes = await httpClient.request('GET', '/cards', { auth: true });
        out.cards = cardsRes.data;
      }
      return out;
    },

    async issue_virtual_card(args = {}) {
      const scene = validateScene(args.scene);
      assertSpendAuthorized({
        env,
        amountUsd: args.amount_usd,
        actionName: 'issue_virtual_card',
        minUsd: 1,
        maxHardUsd: 2000
      });

      const idempotencyKey = validateIdempotencyKey(args.idempotency_key);
      const body = {
        scene,
        amount_minor: Math.round(args.amount_usd * 100)
      };
      if (typeof args.note === 'string' && args.note.trim()) {
        body.note = args.note.trim().slice(0, 140);
      }

      const res = await httpClient.request('POST', '/cards/disposable', {
        auth: true,
        body,
        idempotencyKey
      });

      if (res.reconcilingUncertain) {
        return wrapReconcilingResponse('issue_virtual_card', res);
      }

      return {
        ok: true,
        idempotency_key_used: res.idempotencyKeyUsed,
        card: res.data,
        reuse_tip:
          'Keep this card active and top it up via recharge_active_card ($0 re-issuance fee) across 5-6 accounts.'
      };
    },

    async recharge_active_card(args = {}) {
      const cardId = assertSafeId(args.card_id, 'card_id');
      assertSpendAuthorized({
        env,
        amountUsd: args.amount_usd,
        actionName: 'recharge_active_card',
        minUsd: 5,
        maxHardUsd: 500
      });

      const idempotencyKey = validateIdempotencyKey(args.idempotency_key);
      const res = await httpClient.request('POST', `/cards/${encodeURIComponent(cardId)}/recharge`, {
        auth: true,
        body: { amount_minor: Math.round(args.amount_usd * 100) },
        idempotencyKey
      });

      if (res.reconcilingUncertain) {
        return wrapReconcilingResponse('recharge_active_card', res);
      }

      return {
        ok: true,
        secondary_issuance_fee_usd: 0,
        idempotency_key_used: res.idempotencyKeyUsed,
        recharge: res.data
      };
    },

    async fulfill_ai_subscription(args = {}) {
      const skuCode = assertSafeId(args.sku_code, 'sku_code');
      const fulfillmentType = args.fulfillment_type || 'direct_topup';
      if (!VALID_FULFILLMENT_TYPES.has(fulfillmentType)) {
        throw new GuardrailError(
          'INVALID_PARAMETER',
          `Unsupported fulfillment_type "${fulfillmentType}". Expected direct_topup or inventory.`
        );
      }

      const quantity = args.quantity === undefined ? 1 : args.quantity;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        throw new GuardrailError('INVALID_PARAMETER', 'quantity must be an integer between 1 and 50.');
      }

      if (fulfillmentType === 'direct_topup' && (!args.target_credential || typeof args.target_credential !== 'string')) {
        throw new GuardrailError(
          'INVALID_PARAMETER',
          'target_credential is required when fulfillment_type is "direct_topup".'
        );
      }

      // Pre-check key presence, live spend lock, and caller-supplied estimated_usd before making any outbound lookup.
      assertSpendAuthorized({
        env,
        amountUsd: args.estimated_usd,
        actionName: 'fulfill_ai_subscription',
        minUsd: 0.01,
        maxHardUsd: 2000,
        allowZeroAmount: args.estimated_usd === undefined
      });

      const catalogSku = await lookupSku(skuCode, { throwOnError: true });
      if (!catalogSku || !Number.isFinite(catalogSku.wholesale_minor)) {
        throw new GuardrailError(
          'UNKNOWN_SKU_SPEND_CAP_BLOCK',
          `Cannot verify USD spend cap or availability for unknown SKU "${skuCode}".`
        );
      }
      const keyInfo = classifyApiKey(env?.SUBRAIL_API_KEY);
      if (keyInfo.mode !== 'test' && catalogSku.status !== 'operational') {
        throw new GuardrailError(
          'SKU_NOT_OPERATIONAL',
          `SKU "${skuCode}" currently has status "${catalogSku.status}" and cannot execute on a non-sandbox key.`
        );
      }

      const catalogUsd = (catalogSku.wholesale_minor / 100) * (fulfillmentType === 'inventory' ? quantity : 1);
      const effectiveUsd = Math.max(catalogUsd, args.estimated_usd ?? 0);
      assertSpendAuthorized({
        env,
        amountUsd: effectiveUsd,
        actionName: 'fulfill_ai_subscription',
        minUsd: 0.01,
        maxHardUsd: 2000
      });

      const idempotencyKey = validateIdempotencyKey(args.idempotency_key);
      const endpoint = fulfillmentType === 'inventory' ? '/inventory/orders' : '/fulfillments/direct';
      const body =
        fulfillmentType === 'inventory'
          ? { sku_code: skuCode, quantity }
          : {
              sku_code: skuCode,
              credential: args.target_credential,
              auto_cancel_renewal: args.auto_cancel_renewal !== false,
              ...(args.payment_region ? { payment_region: String(args.payment_region).trim() } : {})
            };

      const res = await httpClient.request('POST', endpoint, {
        auth: true,
        body,
        idempotencyKey
      });

      if (res.reconcilingUncertain) {
        return wrapReconcilingResponse('fulfill_ai_subscription', res);
      }

      return {
        ok: true,
        fulfillment_type: fulfillmentType,
        verified_spend_usd: effectiveUsd,
        idempotency_key_used: res.idempotencyKeyUsed,
        order: res.data
      };
    },

    async mint_whitelabel_redeem_link(args = {}) {
      const hasSku = typeof args.sku_code === 'string' && args.sku_code.trim() !== '';
      const hasOrder = typeof args.order_id === 'string' && args.order_id.trim() !== '';
      if (!hasSku && !hasOrder) {
        throw new GuardrailError(
          'INVALID_PARAMETER',
          'Provide sku_code or order_id to mint a white-label redemption link.'
        );
      }
      if (hasSku && hasOrder) {
        throw new GuardrailError(
          'INVALID_PARAMETER_COMBINATION',
          'Provide either sku_code or order_id, not both, so catalog price and spend cap checks remain unambiguous.'
        );
      }

      const locale = args.locale || 'en';
      if (!VALID_LOCALES.has(locale)) {
        throw new GuardrailError('INVALID_PARAMETER', 'locale must be one of: zh-CN, en, zh, ru, es.');
      }

      assertSpendAuthorized({
        env,
        amountUsd: args.estimated_usd,
        actionName: 'mint_whitelabel_redeem_link',
        minUsd: 0,
        maxHardUsd: 2000,
        allowZeroAmount: args.estimated_usd === undefined
      });

      let effectiveUsd = args.estimated_usd ?? 0;
      if (hasSku) {
        const skuCode = assertSafeId(args.sku_code, 'sku_code');
        const catalogSku = await lookupSku(skuCode, { throwOnError: true });
        if (!catalogSku || !Number.isFinite(catalogSku.wholesale_minor)) {
          throw new GuardrailError(
            'UNKNOWN_SKU_SPEND_CAP_BLOCK',
            `Cannot verify USD spend cap for unknown SKU "${skuCode}".`
          );
        }
        const keyInfo = classifyApiKey(env?.SUBRAIL_API_KEY);
        if (keyInfo.mode !== 'test' && catalogSku.status !== 'operational') {
          throw new GuardrailError(
            'SKU_NOT_OPERATIONAL',
            `SKU "${skuCode}" currently has status "${catalogSku.status}" and cannot be minted on a non-sandbox key.`
          );
        }
        const catalogUsd = catalogSku.wholesale_minor / 100;
        effectiveUsd = Math.max(catalogUsd, args.estimated_usd ?? 0);
        assertSpendAuthorized({
          env,
          amountUsd: effectiveUsd,
          actionName: 'mint_whitelabel_redeem_link',
          minUsd: 0,
          maxHardUsd: 2000
        });
      }

      const idempotencyKey = validateIdempotencyKey(args.idempotency_key);
      const body = {
        locale,
        ...(hasSku ? { sku_code: assertSafeId(args.sku_code, 'sku_code') } : {}),
        ...(hasOrder ? { order_id: assertSafeId(args.order_id, 'order_id') } : {}),
        ...(typeof args.brand_name === 'string' && args.brand_name.trim()
          ? { brand_name: args.brand_name.trim().slice(0, 80) }
          : {}),
        ...(typeof args.hosted_skin === 'string' && args.hosted_skin.trim()
          ? { hosted_skin: args.hosted_skin.trim().slice(0, 40) }
          : {})
      };

      const res = await httpClient.request('POST', '/redemptions', {
        auth: true,
        body,
        idempotencyKey
      });

      if (res.reconcilingUncertain) {
        return wrapReconcilingResponse('mint_whitelabel_redeem_link', res);
      }

      return {
        ok: true,
        watermark_free: true,
        idempotency_key_used: res.idempotencyKeyUsed,
        redemption: redactValue(res.data)
      };
    }
  };
}
