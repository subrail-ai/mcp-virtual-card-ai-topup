import crypto from 'node:crypto';
import { classifyApiKey, redactSecrets } from './redaction.mjs';

export const DEFAULT_MAX_SPEND_USD = 50;
export const VALID_SCENES = new Set(['cursor', 'midjourney', 'windsurf', 'suno']);
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;

export class GuardrailError extends Error {
  constructor(code, message, details = {}) {
    super(redactSecrets(message));
    this.name = 'GuardrailError';
    this.code = code;
    this.details = details;
  }
}

export function resolveMaxSpendUsd(env = process.env) {
  const raw = env?.SUBRAIL_MAX_SPEND_USD;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_MAX_SPEND_USD;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new GuardrailError(
      'INVALID_SPEND_CAP',
      `SUBRAIL_MAX_SPEND_USD must be a positive finite number (received "${String(raw)}").`
    );
  }
  return parsed;
}

export function isLiveSpendAllowed(env = process.env) {
  return String(env?.SUBRAIL_ALLOW_LIVE_SPEND ?? '').trim().toLowerCase() === 'true';
}

export function validateScene(scene) {
  if (typeof scene !== 'string' || !VALID_SCENES.has(scene.trim().toLowerCase())) {
    throw new GuardrailError(
      'INVALID_SCENE',
      `Unsupported card scene "${String(scene)}". Expected one of: cursor, midjourney, windsurf, suno.`
    );
  }
  return scene.trim().toLowerCase();
}

export function validateIdempotencyKey(rawKey) {
  if (rawKey === undefined || rawKey === null || rawKey === '') {
    return `mcp_${crypto.randomUUID()}`;
  }
  if (typeof rawKey !== 'string' || !IDEMPOTENCY_KEY_RE.test(rawKey.trim())) {
    throw new GuardrailError(
      'INVALID_IDEMPOTENCY_KEY',
      'idempotency_key must be 1-128 characters matching [A-Za-z0-9._:-].'
    );
  }
  return rawKey.trim();
}

export function validateAmountUsd(amountUsd, { minUsd = 0.01, maxHardUsd = 2000, fieldName = 'amount_usd' } = {}) {
  if (typeof amountUsd !== 'number' || !Number.isFinite(amountUsd)) {
    throw new GuardrailError('INVALID_AMOUNT', `${fieldName} must be a finite number in USD.`);
  }
  if (amountUsd < minUsd || amountUsd > maxHardUsd) {
    throw new GuardrailError(
      'AMOUNT_OUT_OF_RANGE',
      `${fieldName} ($${amountUsd}) must be between $${minUsd.toFixed(2)} and $${maxHardUsd.toFixed(2)}.`
    );
  }
  return amountUsd;
}

/**
 * Enforce authentication presence, live-key spend lock, and SUBRAIL_MAX_SPEND_USD cap
 * strictly before any spend-bearing HTTP call is dispatched.
 */
export function assertSpendAuthorized({
  env = process.env,
  amountUsd,
  actionName,
  minUsd = 0.01,
  maxHardUsd = 2000,
  allowZeroAmount = false
}) {
  const apiKey = typeof env?.SUBRAIL_API_KEY === 'string' ? env.SUBRAIL_API_KEY.trim() : '';
  const keyInfo = classifyApiKey(apiKey);
  if (!keyInfo.present) {
    throw new GuardrailError(
      'API_KEY_REQUIRED',
      `${actionName} requires SUBRAIL_API_KEY. Run key-free dry_run_fulfillment first or claim $500 sandbox credit at https://subrailapi.com/login?ref=github_oss.`
    );
  }

  if (keyInfo.mode !== 'test' && !isLiveSpendAllowed(env)) {
    throw new GuardrailError(
      'LIVE_SPEND_LOCKED',
      `Blocked ${actionName} locally: non-sandbox (${keyInfo.mode}) API keys are write-locked by default to prevent prompt-injection unauthorized charges. Set SUBRAIL_ALLOW_LIVE_SPEND=true explicitly to enable live spending.`,
      { key_mode: keyInfo.mode, env_var: 'SUBRAIL_ALLOW_LIVE_SPEND' }
    );
  }

  const maxSpendUsd = resolveMaxSpendUsd(env);

  if (allowZeroAmount && (amountUsd === undefined || amountUsd === null)) {
    return { keyInfo, maxSpendUsd, amountUsd: 0 };
  }

  const validatedAmount = validateAmountUsd(amountUsd, { minUsd, maxHardUsd });
  if (validatedAmount > maxSpendUsd) {
    throw new GuardrailError(
      'SPEND_CAP_EXCEEDED',
      `Blocked ${actionName} locally: requested $${validatedAmount.toFixed(2)} exceeds SUBRAIL_MAX_SPEND_USD ($${maxSpendUsd.toFixed(2)}). Increase SUBRAIL_MAX_SPEND_USD only if this spend is intentional.`,
      { requested_usd: validatedAmount, max_spend_usd: maxSpendUsd }
    );
  }

  return { keyInfo, maxSpendUsd, amountUsd: validatedAmount };
}
