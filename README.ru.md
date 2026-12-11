<p align="center">
  <img src="./assets/logo.svg" width="84" alt="SubRail MCP Server" />
</p>

<h1 align="center">mcp-virtual-card-ai-topup</h1>

<p align="center">
  <strong>Stdio MCP-сервер для выпуска виртуальных карт и автовыдачи ИИ-подписок с локальными защитными ограничениями</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.ru.md">Русский</a>
</p>

---

## Возможности

- **Zero-Auth инструменты**: `list_ai_catalog`, `recommend_card_scene`, `dry_run_fulfillment` работают без API-ключей.
- **Защита расходов**: лимит `SUBRAIL_MAX_SPEND_USD` (по умолчанию `50`), блокировка live-ключей без `SUBRAIL_ALLOW_LIVE_SPEND=true` и автоматическая очистка секретов в `stderr`.

## Быстрая настройка (`mcpServers`)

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

Получить бесплатный баланс **$500 и ключ песочницы `sk_test_*`** по email (без привязки карты): <https://subrailapi.com/login?lang=ru&utm_source=github_mcp>

```bash
npm test
```

## Лицензия

[MIT](./LICENSE)
