---
name: "google-analytics"
description: "Официальные навыки Google Analytics Admin API и Data API; для отчётов также используй Google Analytics MCP (funnel, conversions, realtime)."
---

# google-analytics

Официальные инструкции Google лежат рядом с этим файлом (в каталоге скилла, `resourceBase.path`). Не загружай их все сразу: выбери подходящий навык по запросу и получи инструкцию через инструмент google_integrations_skill({ group: "google-analytics", name: "<имя>" }) или прочитай `upstream/<имя>/SKILL.md` инструментом чтения файла. При необходимости открывай соседние справочные файлы из той же папки.

## Установленные официальные навыки

- `upstream/google-analytics-admin-api-basics/SKILL.md` — Google Analytics Admin API
- `upstream/google-analytics-data-api-basics/SKILL.md` — Google Analytics Data API

## Правила

- Сначала прочитай выбранный официальный SKILL.md целиком.
- Для операций Google Workspace предпочитай нативные инструменты `gws_*` из dsh-google-workspace; `gwscli` — официальный CLI-путь, если он настроен.
- Для изменений в Cloud, Firebase и Ads сначала согласуй план с пользователем. Реальные изменения — только после явного подтверждения; бюджеты, IAM, правила безопасности и производственные данные не меняй без отдельного разрешения.
- Никогда не печатай токены, ключи и содержимое credentials.
