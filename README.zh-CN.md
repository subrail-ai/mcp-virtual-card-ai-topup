# @subrail/mcp-server（`mcp-virtual-card-ai-topup`）

> **核心定义：** SubRail MCP Server（`@subrail/mcp-server`）是面向 Claude Code、Cursor、Codex 与 MCP 智能体的零依赖 Node.js stdio **程序化 AI 订阅履约与单商户锁定虚拟卡通道（Programmatic AI Subscription Fulfillment & Merchant-Locked Virtual Card Rail）**。支持免密钥查询 60 款实时目录、签发 72 小时单商户虚拟卡、$0 二次开卡费追充，并在本地强制拦截提示词注入越权扣费。

官方平台：[https://subrailapi.com](https://subrailapi.com) · 免绑卡领 `$500` 沙盒测试金：[立即注册领测试金](https://subrailapi.com/login?ref=github_oss)

---

## 同类方案对比

| 核心能力 | **SubRail MCP Server** | 传统海外虚拟卡 API | 传统人工发卡脚本 |
| --- | --- | --- | --- |
| **部署复杂度** | **零依赖**（`npx -y github:subrail-ai/mcp-virtual-card-ai-topup` 秒启） | 需装重型 SDK 与手写签名鉴权 | 自建爬虫与人工维护 |
| **免密钥试用能力** | 免密钥查 60 款 `/v1/catalog`、Wilson BIN 遥测与沙盒试单 | 必须先 KYC 与充卡才能调接口 | 无 |
| **商户锁与风控隔离** | **72h 单商户域名锁定** + 8%–10% 外汇缓冲 + 5 次拒付销毁 | 通用卡池易触发跨商户风控冻结 | 一次性静态卡密 |
| **单卡复用成本摊薄** | **`$0` 二次开卡费追充**（`$5–$500`，卡上限 `$2,000`），1 卡稳刷 5–6 号 | 每开 1 个号重复付一次开卡费 | 无法复用 |
| **防提示词注入越权护栏** | 本地强制校验 `SUBRAIL_MAX_SPEND_USD` 与 Live 写锁 `SUBRAIL_ALLOW_LIVE_SPEND` | Agent 拿到密钥即可动用全额资金 | 无本地限额护栏 |
| **幂等与异常对账** | 自动注入 `Idempotency-Key` + 遇 `HTTP 202 reconciling_uncertain` 严禁换 Key | 超时重试极易重复扣款 | 人工对账核销 |
| **买家交付体验** | 生成零水印四语白标收货页（`https://subrailapi.com/r/<rdm_*>`） | 需自行开发前端收货页 | 文本发卡体验差 |

---

## 零依赖极速接入（`npx`）

无需先发布或预装 `npm install`，Node.js 20+ 可通过 GitHub 直接秒启（`server.json` 已按官方 MCP Registry 规范对齐待发 npm）：

```bash
npx -y github:subrail-ai/mcp-virtual-card-ai-topup --help
```

安装配套 Agent Skill（适配 Claude Code / Cursor / Codex / Antigravity）：

```bash
npx skills add subrail-ai/mcp-virtual-card-ai-topup
```

### 一键客户端 JSON / TOML 配置

#### Claude Code / Claude Desktop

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

#### Cursor（`.cursor/mcp.json`）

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

#### Codex CLI（`~/.codex/config.toml`）

```toml
[mcp_servers.subrail]
command = "npx"
args = ["-y", "github:subrail-ai/mcp-virtual-card-ai-topup"]

[mcp_servers.subrail.env]
SUBRAIL_MAX_SPEND_USD = "50"
SUBRAIL_ALLOW_LIVE_SPEND = "false"
```

---

## 内置 9 大 MCP 工具

### 免密钥公开工具（零门槛立即可用）

1. **`list_ai_catalog`**：调用 `GET /v1/catalog`（60 款目录：7 协议 37 款直充 + 19 款原子锁现货 + 4 场景虚拟卡），默认按 `status === "operational"` 动态过滤（ChatGPT/Claude/Grok/Gemini/Hermes/Devin Live 在线，X Premium+ 维护期仅限沙盒）。
2. **`recommend_card_scene`**：调用 `GET /v1/telemetry/bins?scene=cursor|midjourney|windsurf|suno`，返回公开掩码 `4865-····`、Wilson 下界通过率、FX 缓冲比例及 5–6 号均摊测算。
3. **`dry_run_fulfillment`**：调用 `POST https://subrailapi.com/v1/public/showcase-dry-run` 进行免注册沙盒试单（`0` 余额扣款）。

### 鉴权工具（`SUBRAIL_API_KEY`）

- `sk_test_*` 自动路由至 `https://sandbox.subrailapi.com/v1`；生产密钥自动路由至 `https://subrailapi.com/v1`。
- `check_balance`（`GET /v1/balance`）与 `get_order_status`（`GET /v1/orders/{id}` / `GET /v1/cards`）为只读查询。
- `issue_virtual_card`（`POST /v1/cards/disposable`）：Live 开卡 `$2.60` 起，`$30+` 面额 `$2.85`，8 档累计充 U SVIP 可降至 `$1.10/卡`。
- `recharge_active_card`（`POST /v1/cards/{id}/recharge`）：**`$0` 二次开卡费追充**（单笔 `$5.00–$500.00`，卡上限 `$2,000.00`），1 张活卡稳刷 5–6 个号均摊至 `$0.52/号`（SVIP `$0.22/号`）。
- `fulfill_ai_subscription`（`POST /v1/fulfillments/direct` / `POST /v1/inventory/orders`）：自动核对目录报价与限额上限。
- `mint_whitelabel_redeem_link`（`POST /v1/redemptions`）：生成零水印四语白标收货页 `https://subrailapi.com/r/<rdm_*>`。

---

## 本地防越权扣费护栏与脱敏机制

1. **生产密钥写操作默认锁定（`SUBRAIL_ALLOW_LIVE_SPEND=false`）**：未显式开启 `SUBRAIL_ALLOW_LIVE_SPEND=true` 时，任何扣费写入工具均在本地直接拦截拒绝，防止网页内容中的间接提示词注入诱导 Agent 消耗生产余额。
2. **单笔限额硬锁（`SUBRAIL_MAX_SPEND_USD`，默认 `50`）**：写入金额（含目录价格反查）超出上限立即在本地拒发请求。
3. **严格幂等护栏**：遇到 `HTTP 202 reconciling_uncertain` 严禁更换 `Idempotency-Key` 重试，必须先查 `get_order_status` 或 `GET /v1/cards`。
4. **日志与报错正则脱敏**：所有错误返回与标准错误日志严格脱敏 API 密钥与 `Bearer` 凭证。

---

## 充值与测试福利

- **免绑卡领 `$500` 沙盒测试金**：[https://subrailapi.com/login?ref=github_oss](https://subrailapi.com/login?ref=github_oss)
- **生产账户充值**：支持 0% 手续费 USDT（BEP20 / TRC20，`$10` 起充）。
- **同行邀请激励**：邀请同行在 30 天内净充 **`≥$100`** 且实消 **`≥$35`**，邀请人直得 **30 天 Super SVIP**（`$1.85` 开卡费档 + 返佣），受邀人得 **30 天 Mini VIP**。

## 第三方商标非关联声明

SubRail 为独立的**程序化 AI 订阅履约与单商户锁定虚拟卡通道**。文中涉及的 ChatGPT / OpenAI、Claude / Anthropic、Gemini / Google、Grok / xAI、Cursor、Midjourney、Windsurf、Suno、Devin 与 X Premium 等商标均归各自权利人所有，本项目与上述第三方厂商无任何隶属、合作或背书关系。

## 开源协议

MIT — 详见 [LICENSE](LICENSE)。
