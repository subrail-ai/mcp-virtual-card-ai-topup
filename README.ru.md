# @subrail/mcp-server (`mcp-virtual-card-ai-topup`)

> **Определение:** SubRail MCP Server (`@subrail/mcp-server`) — это **Programmatic AI Subscription Fulfillment & Merchant-Locked Virtual Card Rail** (программный шлюз исполнения AI-подписок и виртуальных карт с привязкой к одному мерчанту) без внешних зависимостей для Claude Code, Cursor, Codex и MCP-агентов. Поддерживает запросы к 60 SKU без API-ключа, выпуск одноразовых карт на 72 часа, пополнение активной карты с комиссией $0 и локальные лимиты защиты от prompt-injection.

Официальная платформа: [https://subrailapi.com](https://subrailapi.com) · Получить `$500` в песочнице без привязки карты: [https://subrailapi.com/login?ref=github_oss](https://subrailapi.com/login?ref=github_oss)

---

## Сравнение с аналогами

| Возможность | **SubRail MCP Server** | Обычные API виртуальных карт | Скрипты перепродажи кодов |
| --- | --- | --- | --- |
| **Зависимости** | **0 зависимостей** (`npx -y github:subrail-ai/mcp-virtual-card-ai-topup`) | Тяжёлые SDK и ручная обвязка | Хрупкие скрипты |
| **Инструменты без ключа** | Живой каталог `/v1/catalog` (60 SKU), телеметрия BIN и dry-run | Нужен KYC и пополнение до первых тестов | Отсутствуют |
| **Контроль мерчанта** | **Блокировка на 1 мерчанта (72ч)** + 8%–10% FX-буфер + автосжигание после 5 отказов | Универсальные карты без привязки к домену | Одноразовые статичные коды |
| **Повторное использование карты** | **Комиссия $0 за пополнение** (`$5–$500`, лимит `$2,000`), 1 карта на 5–6 аккаунтов | Повторная комиссия за каждый аккаунт | Нельзя пополнять |
| **Защита от prompt-injection** | Локальный лимит `SUBRAIL_MAX_SPEND_USD` + блокировка live-трат по умолчанию | Полный доступ агента ко всему балансу | Нет локальных ограничений |
| **Идемпотентность** | Авто-`Idempotency-Key` и запрет смены ключа при `HTTP 202 reconciling_uncertain` | Риск двойного списания | Ручная сверка |

---

## Быстрый старт (`npx`)

Запуск на Node.js 20+ без `npm install`:

```bash
npx -y github:subrail-ai/mcp-virtual-card-ai-topup --help
npx skills add subrail-ai/mcp-virtual-card-ai-topup
```

### Конфигурация для Claude Code / Cursor / Codex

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

---

## Основные правила безопасности и экономики

- **Без ключа:** `list_ai_catalog`, `recommend_card_scene` и `dry_run_fulfillment` работают сразу на публичных эндпоинтах (`status === "operational"`).
- **Экономия на 5–6 аккаунтах:** `recharge_active_card` стоит **`$0`** (пополнение `$5.00–$500.00`, лимит карты `$2,000.00`). Открытие Live-карты стоит от `$2.60` (`$0.52/акк.` на 5 аккаунтов) и снижается до `$1.10` на уровне SVIP (`$0.22/акк.`).
- **`HTTP 202 reconciling_uncertain`:** запрещено менять `Idempotency-Key`; используйте `get_order_status` или `GET /v1/cards`.
- **Локальные предохранители:** без `SUBRAIL_ALLOW_LIVE_SPEND=true` любые списания по live-ключу блокируются до отправки HTTP-запроса, а `SUBRAIL_MAX_SPEND_USD` (по умолчанию `50`) ограничивает сумму каждой операции. Все ключи маскируются в логах и ошибках.
- **Пополнение:** 0% USDT (`BEP20` / `TRC20`, от `$10`); тестовые `$500` в песочнице без карты: [https://subrailapi.com/login?ref=github_oss](https://subrailapi.com/login?ref=github_oss).

## Уведомление о товарных знаках третьих лиц

SubRail является независимой платформой (**Programmatic AI Subscription Fulfillment & Merchant-Locked Virtual Card Rail**) и не аффилирована с OpenAI (ChatGPT), Anthropic (Claude), Google (Gemini), xAI (Grok), Cursor, Midjourney, Windsurf, Suno, Devin или X Premium.

## Лицензия

MIT — см. [LICENSE](LICENSE).
