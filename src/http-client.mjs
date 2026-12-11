import { classifyApiKey, createRedactor, redactSecrets, redactValue } from './redaction.mjs';
import { GuardrailError, validateIdempotencyKey } from './guardrails.mjs';

export const PUBLIC_BASE_URL = 'https://subrailapi.com/v1';
export const SANDBOX_BASE_URL = 'https://sandbox.subrailapi.com/v1';
export const LIVE_BASE_URL = 'https://subrailapi.com/v1';

export class SubRailApiError extends Error {
  constructor(status, code, message, body = null, idempotencyKey = null) {
    super(redactSecrets(message));
    this.name = 'SubRailApiError';
    this.status = status;
    this.code = code;
    this.body = redactValue(body);
    this.idempotencyKey = idempotencyKey;
  }
}

export function resolveBaseUrl(env = process.env, { auth = false } = {}) {
  const override = typeof env?.SUBRAIL_BASE_URL === 'string' ? env.SUBRAIL_BASE_URL.trim() : '';
  if (override) {
    return override.replace(/\/+$/, '');
  }
  if (!auth) {
    return PUBLIC_BASE_URL;
  }
  const keyInfo = classifyApiKey(env?.SUBRAIL_API_KEY);
  return keyInfo.mode === 'test' ? SANDBOX_BASE_URL : LIVE_BASE_URL;
}

export function createHttpClient({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const { extraSecrets } = createRedactor(env);
  const scRedact = (msg) => redactSecrets(msg, extraSecrets);
  const valRedact = (val) => redactValue(val, new WeakSet(), extraSecrets);

  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch API is unavailable; Node.js 20+ is required.');
  }

  async function request(method, path, { auth = false, body = undefined, idempotencyKey = undefined, query = undefined } = {}) {
    const baseUrl = resolveBaseUrl(env, { auth });
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${baseUrl}${normalizedPath}`);
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers = {
      Accept: 'application/json',
      'User-Agent': '@subrail/mcp-server/1.0.0'
    };

    if (auth) {
      const apiKey = typeof env?.SUBRAIL_API_KEY === 'string' ? env.SUBRAIL_API_KEY.trim() : '';
      if (!apiKey) {
        throw new GuardrailError(
          'API_KEY_REQUIRED',
          'This tool requires SUBRAIL_API_KEY. Try dry_run_fulfillment without a key or set a sandbox sk_test_* key from https://subrailapi.com/login.'
        );
      }
      headers.Authorization = `Bearer ${apiKey}`;
    }

    let resolvedIdempotencyKey = null;
    if (method !== 'GET' && method !== 'HEAD' && auth) {
      resolvedIdempotencyKey = validateIdempotencyKey(idempotencyKey);
      headers['Idempotency-Key'] = resolvedIdempotencyKey;
    }

    const init = {
      method,
      headers,
      signal: AbortSignal.timeout(timeoutMs)
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetchImpl(url.toString(), init);
    } catch (err) {
      throw new SubRailApiError(
        0,
        'NETWORK_ERROR',
        `Request to ${url.pathname} failed: ${scRedact(err?.message || String(err))}`,
        null,
        resolvedIdempotencyKey
      );
    }

    const rawText = await response.text();
    let parsed = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = { raw: scRedact(rawText) };
      }
    }

    const cleanBody = valRedact(parsed);
    const isReconcilingUncertain =
      response.status === 202 &&
      (cleanBody?.status === 'reconciling_uncertain' ||
        cleanBody?.state === 'reconciling_uncertain' ||
        cleanBody?.code === 'reconciling_uncertain' ||
        cleanBody?.error_code === 'reconciling_uncertain');

    if (isReconcilingUncertain) {
      return {
        httpStatus: 202,
        reconcilingUncertain: true,
        idempotencyKeyUsed: resolvedIdempotencyKey,
        data: cleanBody
      };
    }

    if (!response.ok) {
      const code = cleanBody?.error_code || cleanBody?.code || `HTTP_${response.status}`;
      const msg = scRedact(cleanBody?.message || `SubRail API returned HTTP ${response.status}`);
      throw new SubRailApiError(response.status, code, msg, cleanBody, resolvedIdempotencyKey);
    }

    return {
      httpStatus: response.status,
      reconcilingUncertain: false,
      idempotencyKeyUsed: resolvedIdempotencyKey,
      data: cleanBody
    };
  }

  return { request };
}
