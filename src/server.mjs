import { createHttpClient } from './http-client.mjs';
import { GuardrailError } from './guardrails.mjs';
import { createRedactor } from './redaction.mjs';
import { TOOL_DEFINITIONS, createToolHandlers } from './tools.mjs';

export const SERVER_INFO = {
  name: '@subrail/mcp-server',
  version: '1.0.0'
};

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export function createMcpServer({
  env = process.env,
  fetchImpl = globalThis.fetch,
  stderr = process.stderr
} = {}) {
  const redactor = createRedactor(env);
  const httpClient = createHttpClient({ env, fetchImpl });
  const handlers = createToolHandlers({ env, httpClient });

  function formatJsonRpcResponse(id, result) {
    return {
      jsonrpc: '2.0',
      id,
      result: redactor.redactValue(result)
    };
  }

  function formatJsonRpcError(id, code, message, data = undefined) {
    const errObj = {
      code,
      message: redactor.redactSecrets(message)
    };
    if (data !== undefined) {
      errObj.data = redactor.redactValue(data);
    }
    return {
      jsonrpc: '2.0',
      id: id === undefined ? null : id,
      error: errObj
    };
  }

  function logDiagnostic(level, message) {
    if (!stderr || typeof stderr.write !== 'function') {
      return;
    }
    const line = `[subrail-mcp:${level}] ${redactor.redactSecrets(String(message))}\n`;
    stderr.write(line);
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      return formatJsonRpcError(null, -32600, 'Invalid Request: expected JSON-RPC 2.0 object.');
    }

    const isNotification = msg.id === undefined || msg.id === null;
    if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      if (isNotification && typeof msg.method === 'string' && msg.method.startsWith('notifications/')) {
        return null;
      }
      return formatJsonRpcError(msg.id ?? null, -32600, 'Invalid Request: missing jsonrpc="2.0" or method.');
    }

    const { id, method, params } = msg;

    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      return null;
    }

    if (method === 'ping') {
      return isNotification ? null : formatJsonRpcResponse(id, {});
    }

    if (method === 'initialize') {
      const requestedVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion)
        ? requestedVersion
        : SUPPORTED_PROTOCOL_VERSIONS[2];
      return formatJsonRpcResponse(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false }
        },
        serverInfo: SERVER_INFO
      });
    }

    if (method === 'tools/list') {
      return formatJsonRpcResponse(id, {
        tools: TOOL_DEFINITIONS
      });
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments ?? {};
      if (typeof toolName !== 'string' || !Object.prototype.hasOwnProperty.call(handlers, toolName)) {
        return formatJsonRpcError(id, -32602, `Unknown tool "${String(toolName)}".`);
      }
      if (toolArgs === null || typeof toolArgs !== 'object' || Array.isArray(toolArgs)) {
        return formatJsonRpcError(id, -32602, 'Tool arguments must be a JSON object.');
      }

      try {
        const result = await handlers[toolName](toolArgs);
        const safeText = JSON.stringify(redactor.redactValue(result), null, 2);
        return formatJsonRpcResponse(id, {
          content: [{ type: 'text', text: safeText }],
          isError: false
        });
      } catch (err) {
        const errorCode = err?.code || (err instanceof GuardrailError ? 'GUARDRAIL_BLOCKED' : 'TOOL_ERROR');
        const safeMessage = redactor.redactSecrets(err?.message || 'Tool execution failed.');
        logDiagnostic('warn', `tool=${toolName} code=${errorCode} msg=${safeMessage}`);
        const payload = redactor.redactValue({
          ok: false,
          error_code: errorCode,
          message: safeMessage,
          ...(err?.details ? { details: err.details } : {}),
          ...(err?.idempotencyKey ? { idempotency_key_used: err.idempotencyKey } : {})
        });
        return formatJsonRpcResponse(id, {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          isError: true
        });
      }
    }

    if (isNotification) {
      return null;
    }

    return formatJsonRpcError(id, -32601, `Method not found: ${method}`);
  }

  function attachStdio({ stdin = process.stdin, stdout = process.stdout } = {}) {
    let buffer = Buffer.alloc(0);
    let framingMode = 'ndjson';
    let chain = Promise.resolve();

    function writeFrame(payloadObj) {
      if (!payloadObj) {
        return;
      }
      const json = JSON.stringify(payloadObj);
      if (framingMode === 'content-length') {
        const byteLen = Buffer.byteLength(json, 'utf8');
        stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
      } else {
        stdout.write(`${json}\n`);
      }
    }

    function enqueueJsonText(rawJson) {
      chain = chain
        .then(async () => {
          let parsed;
          try {
            parsed = JSON.parse(rawJson);
          } catch (err) {
            logDiagnostic('error', `JSON parse error: ${err.message}`);
            writeFrame(formatJsonRpcError(null, -32700, 'Parse error: invalid JSON payload.'));
            return;
          }
          const reply = await handleMessage(parsed);
          if (reply) {
            writeFrame(reply);
          }
        })
        .catch((err) => {
          logDiagnostic('error', `Unhandled server error: ${err?.stack || err?.message || String(err)}`);
        });
    }

    function drainBuffer() {
      while (buffer.length > 0) {
        const preview = buffer.slice(0, Math.min(buffer.length, 32)).toString('utf8');
        if (/^\s*Content-Length:/i.test(preview)) {
          framingMode = 'content-length';
          const crlfBoundary = buffer.indexOf('\r\n\r\n');
          const lfBoundary = buffer.indexOf('\n\n');
          const sepIndex =
            crlfBoundary !== -1 && (lfBoundary === -1 || crlfBoundary < lfBoundary) ? crlfBoundary : lfBoundary;
          const sepLen = sepIndex === crlfBoundary ? 4 : 2;
          if (sepIndex === -1) {
            return;
          }
          const headerText = buffer.slice(0, sepIndex).toString('utf8');
          const match = /Content-Length:\s*(\d+)/i.exec(headerText);
          if (!match) {
            buffer = buffer.slice(sepIndex + sepLen);
            writeFrame(formatJsonRpcError(null, -32700, 'Parse error: malformed Content-Length header.'));
            continue;
          }
          const length = Number(match[1]);
          if (buffer.length < sepIndex + sepLen + length) {
            return;
          }
          const bodyText = buffer.slice(sepIndex + sepLen, sepIndex + sepLen + length).toString('utf8');
          buffer = buffer.slice(sepIndex + sepLen + length);
          enqueueJsonText(bodyText);
          continue;
        }

        const newlineIdx = buffer.indexOf(0x0a);
        if (newlineIdx === -1) {
          return;
        }
        const line = buffer.slice(0, newlineIdx).toString('utf8').replace(/\r$/, '').trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (!line) {
          continue;
        }
        enqueueJsonText(line);
      }
    }

    stdin.on('data', (chunk) => {
      const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      buffer = Buffer.concat([buffer, piece]);
      drainBuffer();
    });

    stdin.on('end', () => {
      const tail = buffer.toString('utf8').trim();
      if (tail) {
        buffer = Buffer.alloc(0);
        enqueueJsonText(tail);
      }
    });

    return {
      flush: () => chain
    };
  }

  return {
    handleMessage,
    attachStdio,
    logDiagnostic
  };
}

export function startStdioServer(options = {}) {
  const server = createMcpServer(options);
  server.attachStdio({
    stdin: options.stdin || process.stdin,
    stdout: options.stdout || process.stdout
  });
  return server;
}
