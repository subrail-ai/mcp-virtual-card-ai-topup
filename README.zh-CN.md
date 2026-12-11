<p align="center">
  <img src="./assets/logo.svg" width="84" alt="SubRail MCP Server" />
</p>

<h1 align="center">mcp-virtual-card-ai-topup</h1>

<p align="center">
  <strong>面向 AI 编程助手的虚拟卡开卡与订阅履约 Stdio MCP 服务端</strong><br/>
  <sub>支持 Claude Code / Cursor / Codex / Antigravity · 本地金额熔断护栏 · 生产密钥默认写锁定 · 响应自动脱敏</sub>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.ru.md">Русский</a>
</p>

---

## 简介

`@subrail/mcp-server` 是一个零外部依赖的标准 stdio Model Context Protocol (MCP) 服务端，让 AI 助手安全执行 AI 订阅目录查询、虚拟卡 BIN 兼容推荐、免密钥预演，并在严格的本地消费护栏下操作开卡与追充。

## 安全机制

- **免密钥只读与预演工具**：`list_ai_catalog`、`recommend_card_scene`、`dry_run_fulfillment` 无需任何密钥且 `0` 扣费。
- **本地消费硬顶 (`SUBRAIL_MAX_SPEND_USD=50`)**：在发出 HTTP 请求前即完成单笔限额校验，防间接提示词注入超额支出。
- **生产密钥默认写锁定**：`sk_live_*` 密钥默认禁止触发扣费写工具，需显式配置 `SUBRAIL_ALLOW_LIVE_SPEND=true`。
- **响应与日志自动脱敏**：`src/redaction.mjs` 自动擦除所有 `sk_*` 与 Bearer 凭据。

## 快速配置（`mcpServers`）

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

如需运行开卡、直充等写工具，免绑卡邮箱注册即可领 **$500 沙箱测试额度与 `sk_test_*` 密钥**：<https://subrailapi.com/login?utm_source=github_mcp>

## 本地测试

```bash
npm test
```

## 开源协议

[MIT](./LICENSE)
