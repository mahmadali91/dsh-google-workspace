# Аудит DeepSeek Harness и Google-инструментов

Дата: 2026-12-16. Окружение: macOS, DSH `0.3.0-rc.2`, профиль `desktop`. Аудит выполнен до объединения; актуальное состояние — в docs/STATUS.md (0.12.1: 74 инструмента и 24 навыка в одном плагине, включая Gemini Developer API и Vertex AI; локальная настройка через gemini_auth action=setup, модель по умолчанию gemini-3.5-flash-lite). Раздел ниже про 0.7.4 сохранён как исторический срез на момент аудита.

## DSH

| Свойство | Факт |
|---|---|
| Плагины | Cordis bundle (`package.json` → `dsh.bundle.patch`, `cordis.patch.yml`), управление через Plugin Manager |
| Agent Skills | Поддерживаются: `SKILL.md` с YAML frontmatter, регистрация через `ctx.skills.register`. Плагины получают сервис через `inject = ['tools','skills']` |
| Автоподхват `~/.agents/skills` | Не подтверждён: DSH показывает скиллы, зарегистрированные плагинами. Поэтому официальные навыки импортируются в реестр плагина |
| MCP | Встроены `@deepseek-ai/dsh-mcp-client` и `@deepseek-ai/dsh-mcp-manager`: `stdio` и `streamable-http`, OAuth, `${credential:REF}`, статусы, `probe`/`restart`/`watch`, `toolLoading: on-demand` |
| Claude/Codex-плагины | Автоматически не загружаются; нужен перенос навыков и собственная настройка MCP |
| Шифрование/секреты | DSH credentials (запись), fallback-файл 0600 для OAuth плагина; для MCP — `${credential:REF}` |

## Установленное ПО (на момент аудита)

- Node.js v24.22.0, npm/npx; Python 3.9.6; `uv`/`uvx` в `~/.local/bin`; git.
- Не было: `gwscli`, `gcloud`, `firebase`, `pipx`, Docker.
- Обнаружен ранее установленный community `workspace-mcp`/`workspace-cli` (uv tool) — не является официальным Google MCP, в наш план не входит.
- OAuth-выход в Google настроен; `gws_auth status`: authorized, missingScopes: [].

## Наш плагин dsh-google-workspace 0.7.4

- 66 инструментов: Docs, Sheets, Slides, Drive, Gmail, Calendar, Tasks, Contacts, Forms, Chat, Meet, GA4 (runReport/realtime, properties), Search Console.
- 19 скиллов (15 сценариев + 4 роли), зарегистрированы и видны в DSH.
- Живые проверки: все Workspace-сервисы, включая Slides, Forms, Chat, Meet, Contacts. GA4 и Search Console — только чтение.
- Нет: gwscli, официальных Google Skills, MCP, Cloud, Firebase, Ads, мультиаккаунтности, принудительного read-only/подтверждений.

## Официальные источники (проверены)

| Источник | Версия/коммит | Лицензия | Использование |
|---|---|---|---|
| `google/skills` | `a971ccc41adbc0dba995820afeaf496b32fb3087` | Apache-2.0 | 17 Cloud, 3 Ads API, 2 Analytics |
| `firebase/agent-skills` | `2b37ae267308d9d608b61ee04de775442c6e6560` | Apache-2.0 | все 15 Firebase-навыков |
| `@googleworkspace/gwscli` | 1.0.21.1044502611 | Google | бинарник + packaged skill |
| `GoogleCloudPlatform/data-cloud-plugins` | `9bc7d66be86874ed9f10e54044f241ffbbfdf4b9` | Apache-2.0 | каталог-индекс (плагины для Claude/Gemini/Codex, не DSH) |
| `googleads/google-ads-mcp` | активный | Apache-2.0 | MCP stdio (Python 3.11+) |
| `googleanalytics/google-analytics-mcp` | активный | Apache-2.0 | MCP stdio (Python 3.10+) |

Community-репозитории не подключаются как зависимости; см. план и THIRD_PARTY_NOTICES.md.
