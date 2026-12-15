---
name: "google-ads"
description: "Официальные навыки Google Ads API: быстрый старт, диагностика аккаунта и настройка Google Ads MCP. Для кампаний используй Google Ads MCP (read-only, Propose & Confirm)."
---

# google-ads

Официальные инструкции Google лежат рядом с этим файлом (в каталоге скилла, `resourceBase.path`). Не загружай их все сразу: выбери подходящий навык по запросу и получи инструкцию через инструмент google_integrations_skill({ group: "google-ads", name: "<имя>" }) или прочитай `upstream/<имя>/SKILL.md` инструментом чтения файла. При необходимости открывай соседние справочные файлы из той же папки.

## Установленные официальные навыки

- `upstream/google-ads-api-account-diagnostics/SKILL.md` — Диагностика аккаунта Google Ads
- `upstream/google-ads-api-mcp-setup/SKILL.md` — Настройка Google Ads MCP
- `upstream/google-ads-api-quickstart/SKILL.md` — Google Ads API: быстрый старт

## Правила

- Сначала прочитай выбранный официальный SKILL.md целиком.
- Для операций Google Workspace предпочитай нативные инструменты `gws_*` из dsh-google-workspace; `gwscli` — официальный CLI-путь, если он настроен.
- Для изменений в Cloud, Firebase и Ads сначала согласуй план с пользователем. Реальные изменения — только после явного подтверждения; бюджеты, IAM, правила безопасности и производственные данные не меняй без отдельного разрешения.
- Никогда не печатай токены, ключи и содержимое credentials.
