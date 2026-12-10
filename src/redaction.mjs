const API_KEY_MODE_RE = /^sk_(test|live)_[A-Za-z0-9_-]*$/;
const SECRET_PATTERN_RE = /\b(?:sk_(?:test|live)_[A-Za-z0-9_-]+)\b/gi;
const BEARER_PATTERN_RE = /\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi;

/**
 * Classify an API key into sandbox ('test'), production ('live'), 'unknown', or 'none'.
 * Never logs or echoes the key value.
 */
export function classifyApiKey(rawKey) {
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!key) {
    return { present: false, mode: 'none' };
  }
  const match = API_KEY_MODE_RE.exec(key);
  if (match) {
    return { present: true, mode: match[1] };
  }
  return { present: true, mode: 'unknown' };
}

/**
 * Scrub any API keys, Bearer authorization tokens, and custom configured secrets from arbitrary text.
 */
export function redactSecrets(input, extraSecrets = []) {
  if (typeof input !== 'string') {
    return input;
  }
  let out = input
    .replace(SECRET_PATTERN_RE, '[REDACTED_API_KEY]')
    .replace(BEARER_PATTERN_RE, '$1[REDACTED_TOKEN]');
  for (const raw of extraSecrets) {
    const token = typeof raw === 'string' ? raw.trim() : '';
    if (token.length >= 8 && out.includes(token)) {
      out = out.split(token).join('[REDACTED_API_KEY]');
    }
  }
  return out;
}

/**
 * Deeply redact secret tokens inside JSON-compatible values without mutating inputs.
 */
export function redactValue(value, seen = new WeakSet(), extraSecrets = []) {
  if (typeof value === 'string') {
    return redactSecrets(value, extraSecrets);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen, extraSecrets));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (/^(authorization|api[_-]?key|x-api-key|secret)$/i.test(k) && typeof v === 'string') {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactValue(v, seen, extraSecrets);
    }
  }
  return out;
}

/**
 * Bind environment-specific credentials (including non-standard key formats) into scoped redactors.
 */
export function createRedactor(env = process.env) {
  const apiKey = typeof env?.SUBRAIL_API_KEY === 'string' ? env.SUBRAIL_API_KEY.trim() : '';
  const extraSecrets = apiKey.length >= 8 ? [apiKey] : [];
  return {
    extraSecrets,
    redactSecrets: (input) => redactSecrets(input, extraSecrets),
    redactValue: (value) => redactValue(value, new WeakSet(), extraSecrets)
  };
}
