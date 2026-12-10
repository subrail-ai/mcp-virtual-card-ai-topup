import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { createMcpServer } from '../src/server.mjs';
import { redactSecrets } from '../src/redaction.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// Dynamically build synthetic live token so static secret scanners never see a live-prefix literal.
function makeSyntheticKey(mode, suffix = 'fixture_001') {
  return ['sk', mode, suffix].join('_');
}

async function startMockSubRailApi() {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks).toString('utf8');
    let jsonBody = null;
    if (rawBody) {
      try {
        jsonBody = JSON.parse(rawBody);
      } catch {
        jsonBody = rawBody;
      }
    }
    const url = new URL(req.url, 'http://localhost');
    requests.push({
      method: req.method,
      pathname: url.pathname,
      search: url.search,
      headers: req.headers,
      body: jsonBody
    });

    const send = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && url.pathname === '/v1/catalog') {
      return send(200, {
        total: 3,
        skus: [
          {
            sku_code: 'GPT_PLUS_1M',
            fulfillment_type: 'direct_topup',
            protocol: 'chatgpt',
            wholesale_minor: 1820,
            status: 'operational'
          },
          {
            sku_code: 'XPM_BASIC_1M',
            fulfillment_type: 'direct_topup',
            protocol: 'xprem',
            wholesale_minor: 390,
            status: 'maintenance'
          },
          {
            sku_code: 'INV_GEM_PRO_ACC_12M',
            fulfillment_type: 'inventory',
            protocol: 'gemini',
            wholesale_minor: 6800,
            status: 'operational'
          }
        ]
      });
    }

    if (req.method === 'GET' && url.pathname === '/v1/telemetry/bins') {
      const scene = url.searchParams.get('scene') || 'cursor';
      return send(200, {
        recommendation: {
          scene,
          bin_mask: '4865-····',
          wilson_lower_bound: 0.9895,
          fx_buffer_pct: 10,
          auto_reclaim_hours: 72
        }
      });
    }

    if (req.method === 'POST' && url.pathname === '/v1/public/showcase-dry-run') {
      return send(200, {
        dry_run: true,
        ok: true,
        action: jsonBody?.action || 'vcard_charge',
        balance_deducted_minor: 0
      });
    }

    if (req.method === 'GET' && url.pathname === '/v1/balance') {
      return send(200, { available_minor: 50000, currency: 'USD' });
    }

    if (req.method === 'GET' && url.pathname === '/v1/cards') {
      return send(200, { cards: [{ card_id: 'crd_active_01', status: 'active_scene_locked' }] });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/v1/orders/')) {
      const orderId = url.pathname.split('/').pop();
      if (orderId === 'ord_redact_probe_01') {
        const echoedAuth = req.headers.authorization || '';
        return send(500, {
          error_code: 'UPSTREAM_ERR',
          message: `Diagnostic failure echoing header ${echoedAuth} and key ${makeSyntheticKey('test', 'echo_01')}`
        });
      }
      return send(200, { order_id: orderId, status: 'completed' });
    }

    if (req.method === 'POST' && url.pathname === '/v1/cards/disposable') {
      return send(201, {
        card_id: 'crd_new_01',
        scene: jsonBody.scene,
        amount_minor: jsonBody.amount_minor,
        status: 'active_scene_locked'
      });
    }

    if (req.method === 'POST' && url.pathname === '/v1/cards/crd_uncertain/recharge') {
      return send(202, {
        status: 'reconciling_uncertain',
        code: 'reconciling_uncertain',
        message: 'Upstream settlement pending verification.'
      });
    }

    if (req.method === 'POST' && url.pathname.endsWith('/recharge')) {
      return send(200, {
        card_id: 'crd_active_01',
        recharged_minor: jsonBody.amount_minor,
        recharge_fee_minor: 0,
        status: 'settled'
      });
    }

    if (req.method === 'POST' && url.pathname === '/v1/fulfillments/direct') {
      return send(202, {
        order_id: 'ord_dir_01',
        sku_code: jsonBody.sku_code,
        status: 'processing'
      });
    }

    if (req.method === 'POST' && url.pathname === '/v1/redemptions') {
      return send(201, {
        redemption_token: 'rdm_test_01',
        hosted_url: 'https://subrailapi.com/r/rdm_test_01',
        watermark_free: true
      });
    }

    return send(404, { error_code: 'NOT_FOUND', message: `Unhandled ${req.method} ${url.pathname}` });
  });

  await new Promise((resolve) => server.listen(0, 'localhost', resolve));
  const address = server.address();
  return {
    baseUrl: `http://localhost:${address.port}/v1`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

function collectOutput(stream) {
  const chunks = [];
  stream.on('data', (d) => chunks.push(Buffer.from(d)));
  return () => Buffer.concat(chunks).toString('utf8');
}

test('MCP protocol initialize, tools/list, and key-free public tools work cleanly', async (t) => {
  const mock = await startMockSubRailApi();
  t.after(() => mock.close());

  const stderr = new PassThrough();
  const server = createMcpServer({
    env: { SUBRAIL_BASE_URL: mock.baseUrl },
    stderr
  });

  const initRes = await server.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', clientInfo: { name: 'test-client', version: '1.0.0' } }
  });
  assert.equal(initRes.id, 1);
  assert.equal(initRes.result.serverInfo.name, '@subrail/mcp-server');

  const notifyRes = await server.handleMessage({
    jsonrpc: '2.0',
    method: 'notifications/initialized'
  });
  assert.equal(notifyRes, null);

  const listRes = await server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, 9);

  const catRes = await server.handleMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'list_ai_catalog', arguments: { operational_only: true } }
  });
  const catData = JSON.parse(catRes.result.content[0].text);
  assert.equal(catData.matched_count, 2);
  assert.ok(catData.skus.every((s) => s.status === 'operational'));

  const binRes = await server.handleMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'recommend_card_scene', arguments: { scene: 'cursor' } }
  });
  const binData = JSON.parse(binRes.result.content[0].text);
  assert.equal(binData.telemetry.recommendation.bin_mask, '4865-····');

  const dryRes = await server.handleMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'dry_run_fulfillment', arguments: { action: 'vcard_charge', scene: 'cursor' } }
  });
  const dryData = JSON.parse(dryRes.result.content[0].text);
  assert.equal(dryData.key_free_dry_run, true);
  assert.equal(dryData.result.balance_deducted_minor, 0);

  // Confirm no Authorization header was sent on key-free public requests
  assert.ok(mock.requests.every((r) => !r.headers.authorization));
});

test('Prompt-injection spend cap blocks oversized writes locally before any HTTP write', async (t) => {
  const mock = await startMockSubRailApi();
  t.after(() => mock.close());

  const server = createMcpServer({
    env: {
      SUBRAIL_API_KEY: makeSyntheticKey('test', 'sandbox_cap'),
      SUBRAIL_BASE_URL: mock.baseUrl,
      SUBRAIL_MAX_SPEND_USD: '50'
    },
    stderr: new PassThrough()
  });

  // 1. Oversized card issuance ($120 > $50)
  const overCard = await server.handleMessage({
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/call',
    params: { name: 'issue_virtual_card', arguments: { scene: 'cursor', amount_usd: 120 } }
  });
  assert.equal(overCard.result.isError, true);
  const overCardBody = JSON.parse(overCard.result.content[0].text);
  assert.equal(overCardBody.error_code, 'SPEND_CAP_EXCEEDED');

  // 2. Oversized recharge ($80 > $50)
  const overRecharge = await server.handleMessage({
    jsonrpc: '2.0',
    id: 11,
    method: 'tools/call',
    params: { name: 'recharge_active_card', arguments: { card_id: 'crd_01', amount_usd: 80 } }
  });
  assert.equal(overRecharge.result.isError, true);
  assert.equal(JSON.parse(overRecharge.result.content[0].text).error_code, 'SPEND_CAP_EXCEEDED');

  // 3. Omitted estimated_usd cannot bypass cap when catalog price is $68 > $50
  const overCatalog = await server.handleMessage({
    jsonrpc: '2.0',
    id: 12,
    method: 'tools/call',
    params: {
      name: 'fulfill_ai_subscription',
      arguments: { sku_code: 'INV_GEM_PRO_ACC_12M', fulfillment_type: 'inventory', quantity: 1 }
    }
  });
  assert.equal(overCatalog.result.isError, true);
  assert.equal(JSON.parse(overCatalog.result.content[0].text).error_code, 'SPEND_CAP_EXCEEDED');

  // 4. Unknown SKU fails closed EVEN IF caller supplies a tiny estimated_usd (prompt-injection defense)
  const unknownSku = await server.handleMessage({
    jsonrpc: '2.0',
    id: 13,
    method: 'tools/call',
    params: {
      name: 'fulfill_ai_subscription',
      arguments: { sku_code: 'MYSTERY_SKU', fulfillment_type: 'inventory', estimated_usd: 0.01 }
    }
  });
  assert.equal(unknownSku.result.isError, true);
  assert.equal(JSON.parse(unknownSku.result.content[0].text).error_code, 'UNKNOWN_SKU_SPEND_CAP_BLOCK');

  // 4b. Ambiguous sku_code + order_id combination is rejected before any write
  const overlapMint = await server.handleMessage({
    jsonrpc: '2.0',
    id: 15,
    method: 'tools/call',
    params: {
      name: 'mint_whitelabel_redeem_link',
      arguments: { sku_code: 'INV_GEM_PRO_ACC_12M', order_id: 'ord_spoof', estimated_usd: 1 }
    }
  });
  assert.equal(overlapMint.result.isError, true);
  assert.equal(JSON.parse(overlapMint.result.content[0].text).error_code, 'INVALID_PARAMETER_COMBINATION');

  // Assert zero POST requests reached the upstream mock API
  assert.equal(mock.requests.filter((r) => r.method === 'POST').length, 0);

  // 5. Invalid SUBRAIL_MAX_SPEND_USD fails closed
  const badCapServer = createMcpServer({
    env: {
      SUBRAIL_API_KEY: makeSyntheticKey('test', 'sandbox_cap'),
      SUBRAIL_BASE_URL: mock.baseUrl,
      SUBRAIL_MAX_SPEND_USD: 'not-a-number'
    },
    stderr: new PassThrough()
  });
  const badCapRes = await badCapServer.handleMessage({
    jsonrpc: '2.0',
    id: 14,
    method: 'tools/call',
    params: { name: 'issue_virtual_card', arguments: { scene: 'cursor', amount_usd: 10 } }
  });
  assert.equal(badCapRes.result.isError, true);
  assert.equal(JSON.parse(badCapRes.result.content[0].text).error_code, 'INVALID_SPEND_CAP');
});

test('Live-key write guardrail blocks spend unless SUBRAIL_ALLOW_LIVE_SPEND=true', async (t) => {
  const mock = await startMockSubRailApi();
  t.after(() => mock.close());

  const liveKey = makeSyntheticKey('live', 'guardrail_test');

  const lockedServer = createMcpServer({
    env: {
      SUBRAIL_API_KEY: liveKey,
      SUBRAIL_BASE_URL: mock.baseUrl
    },
    stderr: new PassThrough()
  });

  // Read-only balance check works even when live writes are locked
  const balRes = await lockedServer.handleMessage({
    jsonrpc: '2.0',
    id: 20,
    method: 'tools/call',
    params: { name: 'check_balance', arguments: {} }
  });
  assert.equal(balRes.result.isError, false);

  // Write operations must be refused locally
  for (const [idx, call] of [
    ['issue_virtual_card', { scene: 'cursor', amount_usd: 20 }],
    ['recharge_active_card', { card_id: 'crd_active_01', amount_usd: 15 }],
    ['fulfill_ai_subscription', { sku_code: 'GPT_PLUS_1M', target_credential: '{}', estimated_usd: 18.2 }],
    ['mint_whitelabel_redeem_link', { order_id: 'ord_123' }]
  ].entries()) {
    const res = await lockedServer.handleMessage({
      jsonrpc: '2.0',
      id: 21 + idx,
      method: 'tools/call',
      params: { name: call[0], arguments: call[1] }
    });
    assert.equal(res.result.isError, true, `${call[0]} should fail when live spend locked`);
    assert.equal(JSON.parse(res.result.content[0].text).error_code, 'LIVE_SPEND_LOCKED');
  }

  assert.equal(mock.requests.filter((r) => r.method === 'POST').length, 0);

  // Non-standard key format ('unknown' mode) MUST also fail closed with LIVE_SPEND_LOCKED
  const customKeyServer = createMcpServer({
    env: {
      SUBRAIL_API_KEY: 'partner_opaque_custom_token_999',
      SUBRAIL_BASE_URL: mock.baseUrl
    },
    stderr: new PassThrough()
  });
  const customBlocked = await customKeyServer.handleMessage({
    jsonrpc: '2.0',
    id: 29,
    method: 'tools/call',
    params: { name: 'issue_virtual_card', arguments: { scene: 'cursor', amount_usd: 20 } }
  });
  assert.equal(customBlocked.result.isError, true);
  assert.equal(JSON.parse(customBlocked.result.content[0].text).error_code, 'LIVE_SPEND_LOCKED');

  // Non-operational SKU (e.g., maintenance-mode X Premium) is blocked on live key even with SUBRAIL_ALLOW_LIVE_SPEND=true
  const unlockedServer = createMcpServer({
    env: {
      SUBRAIL_API_KEY: liveKey,
      SUBRAIL_ALLOW_LIVE_SPEND: 'true',
      SUBRAIL_BASE_URL: mock.baseUrl
    },
    stderr: new PassThrough()
  });

  const nonOpRes = await unlockedServer.handleMessage({
    jsonrpc: '2.0',
    id: 30,
    method: 'tools/call',
    params: {
      name: 'fulfill_ai_subscription',
      arguments: { sku_code: 'XPM_BASIC_1M', target_credential: '{}', estimated_usd: 3.9 }
    }
  });
  assert.equal(nonOpRes.result.isError, true);
  assert.equal(JSON.parse(nonOpRes.result.content[0].text).error_code, 'SKU_NOT_OPERATIONAL');

  // Operational live call with SUBRAIL_ALLOW_LIVE_SPEND=true succeeds and sends Idempotency-Key
  const okCard = await unlockedServer.handleMessage({
    jsonrpc: '2.0',
    id: 31,
    method: 'tools/call',
    params: { name: 'issue_virtual_card', arguments: { scene: 'cursor', amount_usd: 20, idempotency_key: 'idem_live_01' } }
  });
  assert.equal(okCard.result.isError, false);
  const postReq = mock.requests.find((r) => r.method === 'POST' && r.pathname === '/v1/cards/disposable');
  assert.equal(postReq.headers['idempotency-key'], 'idem_live_01');
});

test('recharge_active_card enforces $5-$500 bounds and handles HTTP 202 reconciling_uncertain without key rotation', async (t) => {
  const mock = await startMockSubRailApi();
  t.after(() => mock.close());

  const server = createMcpServer({
    env: {
      SUBRAIL_API_KEY: makeSyntheticKey('test', 'recharge_01'),
      SUBRAIL_BASE_URL: mock.baseUrl,
      SUBRAIL_MAX_SPEND_USD: '600'
    },
    stderr: new PassThrough()
  });

  const tooLow = await server.handleMessage({
    jsonrpc: '2.0',
    id: 40,
    method: 'tools/call',
    params: { name: 'recharge_active_card', arguments: { card_id: 'crd_01', amount_usd: 4.5 } }
  });
  assert.equal(tooLow.result.isError, true);
  assert.equal(JSON.parse(tooLow.result.content[0].text).error_code, 'AMOUNT_OUT_OF_RANGE');

  const tooHigh = await server.handleMessage({
    jsonrpc: '2.0',
    id: 41,
    method: 'tools/call',
    params: { name: 'recharge_active_card', arguments: { card_id: 'crd_01', amount_usd: 501 } }
  });
  assert.equal(tooHigh.result.isError, true);
  assert.equal(JSON.parse(tooHigh.result.content[0].text).error_code, 'AMOUNT_OUT_OF_RANGE');

  const uncertain = await server.handleMessage({
    jsonrpc: '2.0',
    id: 42,
    method: 'tools/call',
    params: {
      name: 'recharge_active_card',
      arguments: { card_id: 'crd_uncertain', amount_usd: 25, idempotency_key: 'keep_same_key_777' }
    }
  });
  assert.equal(uncertain.result.isError, false);
  const body = JSON.parse(uncertain.result.content[0].text);
  assert.equal(body.reconciling_uncertain, true);
  assert.equal(body.idempotency_key_used, 'keep_same_key_777');
  assert.match(body.critical_guidance, /DO NOT rotate Idempotency-Key/);
});

test('Parameter validation and regex secret redaction scrub keys from responses and stderr', async (t) => {
  const mock = await startMockSubRailApi();
  t.after(() => mock.close());

  const testSecret = makeSyntheticKey('test', 'super_secret_token_abc');
  const liveSecret = makeSyntheticKey('live', 'super_secret_token_xyz');
  assert.equal(
    redactSecrets(`Authorization: Bearer ${testSecret} and ${liveSecret} and Bearer opaque_tok_123`),
    'Authorization: Bearer [REDACTED_API_KEY] and [REDACTED_API_KEY] and Bearer [REDACTED_TOKEN]'
  );

  const stderr = new PassThrough();
  const readStderr = collectOutput(stderr);

  const server = createMcpServer({
    env: {
      SUBRAIL_API_KEY: testSecret,
      SUBRAIL_BASE_URL: mock.baseUrl
    },
    stderr
  });

  // Upstream intentionally echoes the Bearer token & secret key in its 500 response
  const leakRes = await server.handleMessage({
    jsonrpc: '2.0',
    id: 50,
    method: 'tools/call',
    params: { name: 'get_order_status', arguments: { order_id: 'ord_redact_probe_01' } }
  });
  assert.equal(leakRes.result.isError, true);
  const text = leakRes.result.content[0].text;
  assert.ok(!text.includes(testSecret), 'Response must redact API key');
  assert.ok(!text.includes('sk_test_echo_01'), 'Response must redact secondary echoed key');

  const errLog = readStderr();
  assert.ok(!errLog.includes(testSecret), 'stderr must redact API key');
  assert.ok(!errLog.includes('sk_test_echo_01'), 'stderr must redact echoed key');

  // Invalid scene & CRLF idempotency key
  const badScene = await server.handleMessage({
    jsonrpc: '2.0',
    id: 51,
    method: 'tools/call',
    params: { name: 'recommend_card_scene', arguments: { scene: 'unknown_merchant' } }
  });
  assert.equal(badScene.result.isError, true);
  assert.equal(JSON.parse(badScene.result.content[0].text).error_code, 'INVALID_SCENE');

  const badKey = await server.handleMessage({
    jsonrpc: '2.0',
    id: 52,
    method: 'tools/call',
    params: {
      name: 'issue_virtual_card',
      arguments: { scene: 'cursor', amount_usd: 20, idempotency_key: 'bad key\r\nInjected: true' }
    }
  });
  assert.equal(badKey.result.isError, true);
  assert.equal(JSON.parse(badKey.result.content[0].text).error_code, 'INVALID_IDEMPOTENCY_KEY');
});

test('Content-Length framing and real spawned stdio process round-trip succeed', async (t) => {
  const mock = await startMockSubRailApi();
  t.after(() => mock.close());

  // 1. Test Content-Length framing in-process
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const readStdout = collectOutput(stdout);
  const server = createMcpServer({
    env: { SUBRAIL_BASE_URL: mock.baseUrl },
    stderr: new PassThrough()
  });
  const io = server.attachStdio({ stdin, stdout });

  const msg = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
  stdin.end(`Content-Length: ${Buffer.byteLength(msg, 'utf8')}\r\n\r\n${msg}`);
  await io.flush();
  const framedOut = readStdout();
  assert.match(framedOut, /^Content-Length: \d+\r\n\r\n/);
  assert.match(framedOut, /"id":1/);

  // 2. Spawn actual bin/subrail-mcp.mjs child process with NDJSON stdin
  const child = spawn(process.execPath, [path.join(REPO_ROOT, 'bin', 'subrail-mcp.mjs')], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      SUBRAIL_BASE_URL: mock.baseUrl,
      SUBRAIL_API_KEY: makeSyntheticKey('test', 'spawn_test'),
      SUBRAIL_MAX_SPEND_USD: '30'
    },
    stdio: ['pipe', 'pipe', 'pipe']
  });

  const outChunks = [];
  child.stdout.on('data', (c) => outChunks.push(c));

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_ai_catalog', arguments: { operational_only: true } } }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'issue_virtual_card', arguments: { scene: 'cursor', amount_usd: 45 } } }) + '\n');
  child.stdin.end();

  const exitCode = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(exitCode, 0);

  const lines = Buffer.concat(outChunks).toString('utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].id, 1);
  assert.equal(lines[0].result.serverInfo.name, '@subrail/mcp-server');
  assert.equal(lines[1].id, 2);
  assert.equal(JSON.parse(lines[1].result.content[0].text).matched_count, 2);
  assert.equal(lines[2].id, 3);
  assert.equal(lines[2].result.isError, true);
  assert.equal(JSON.parse(lines[2].result.content[0].text).error_code, 'SPEND_CAP_EXCEEDED');

  // 3. Validate server.json meets official MCP Registry maxLength (100 chars) & custom key redaction
  const serverJson = JSON.parse(await fs.readFile(path.join(REPO_ROOT, 'server.json'), 'utf8'));
  assert.ok(serverJson.description.length >= 1 && serverJson.description.length <= 100);

  const customSecret = 'opaque_partner_secret_token_888';
  const customStderr = new PassThrough();
  const readCustomStderr = collectOutput(customStderr);
  const customRedactServer = createMcpServer({
    env: { SUBRAIL_API_KEY: customSecret, SUBRAIL_BASE_URL: mock.baseUrl },
    stderr: customStderr
  });
  const customLeakRes = await customRedactServer.handleMessage({
    jsonrpc: '2.0',
    id: 60,
    method: 'tools/call',
    params: { name: 'get_order_status', arguments: { order_id: 'ord_redact_probe_01' } }
  });
  assert.ok(!customLeakRes.result.content[0].text.includes(customSecret));
  assert.ok(!readCustomStderr().includes(customSecret));

  // 4. Fail closed with CATALOG_LOOKUP_FAILED when /catalog is unreachable
  const brokenCatalogServer = createMcpServer({
    env: { SUBRAIL_API_KEY: makeSyntheticKey('test', 'broken_cat'), SUBRAIL_BASE_URL: 'http://127.0.0.1:1/v1' },
    fetchImpl: async () => {
      throw new Error('catalog unavailable');
    },
    stderr: new PassThrough()
  });
  const catErr = await brokenCatalogServer.handleMessage({
    jsonrpc: '2.0',
    id: 61,
    method: 'tools/call',
    params: { name: 'fulfill_ai_subscription', arguments: { sku_code: 'GPT_PLUS_1M', target_credential: '{}', estimated_usd: 18.2 } }
  });
  assert.equal(catErr.result.isError, true);
  assert.equal(JSON.parse(catErr.result.content[0].text).error_code, 'CATALOG_LOOKUP_FAILED');
});
