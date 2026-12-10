#!/usr/bin/env node
import { SERVER_INFO, startStdioServer } from '../src/server.mjs';

const args = process.argv.slice(2);

if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(
    [
      `${SERVER_INFO.name} v${SERVER_INFO.version}`,
      'Programmatic AI Subscription Fulfillment & Merchant-Locked Virtual Card Rail MCP Server (stdio JSON-RPC 2.0)',
      '',
      'Usage:',
      '  npx -y github:subrail-ai/mcp-virtual-card-ai-topup',
      '',
      'Environment Variables:',
      '  SUBRAIL_API_KEY            Optional API key (sk_test_* -> sandbox; omit for key-free public tools)',
      '  SUBRAIL_ALLOW_LIVE_SPEND   Set to "true" to unlock live-key spend writes (default: false)',
      '  SUBRAIL_MAX_SPEND_USD      Max USD spend per write tool call (default: 50)',
      '  SUBRAIL_BASE_URL           Optional API base URL override',
      ''
    ].join('\n')
  );
  process.exit(0);
}

if (args.includes('--version') || args.includes('-v')) {
  process.stdout.write(`${SERVER_INFO.version}\n`);
  process.exit(0);
}

startStdioServer();
