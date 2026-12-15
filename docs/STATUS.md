# Состояние внедрения (2026-12-16)

## Работает и проверено

- `dsh-google-workspace` 0.9.0 — единый плагин (отдельный dsh-google-integrations удалён из профиля и GitHub): 69 инструментов, 24 навыка (19 сценариев/ролей + 5 router-скиллов), 3 инструмента менеджера.
- Реестр: 38 официальных навыков (Google Cloud 17, Firebase 15, Ads API 3, Analytics 2, gwscli 1) с закреплёнными коммитами, лицензиями и атрибуцией.
- `google_integrations_status`, `google_integrations_registry`, `google_integrations_skill` работают; ленивая загрузка официального `gcloud` навыка проверена.
- Безопасность: readOnly / confirmMutations / журнал в `dsh-google-workspace`; проверки smoke + ecosystem проходят; в боевом профиле подтверждения включены.
- Установлены официальные CLI: gwscli 1.0.21.1044502611, gcloud 596.0.0, firebase-tools 15.40.0, uv 0.13.9; Analytics MCP и Ads MCP установлены через uv.
- MCP: Firebase MCP (stdio) и Google Analytics MCP (stdio) подключены в бандле с `toolLoading: on-demand`. Список их инструментов виден DSH; проверен вызов Analytics `get_account_summaries` и Firebase `firebase_list_projects`.

## Ожидает действий пользователя

- Firebase: `firebase login` (сейчас `firebase_list_projects` отвечает «user is not currently logged into Firebase CLI»).
- Analytics MCP: ADC. Сейчас `get_account_summaries` отвечает «Your default credentials were not found». Нужно `gcloud auth application-default login --scopes=https://www.googleapis.com/auth/analytics.readonly,https://www.googleapis.com/auth/cloud-platform`.
- gwscli: `gwscli auth setup --oauth_client_file=...` и `gwscli auth login --bundle=readonly` (отдельный вход CLI; не выполнен).
- gcloud: `gcloud auth login` (сейчас нет credentialed accounts).
- Google Ads: нужен developer token, доступ к Ads-аккаунту, ADC с adwords; строка MCP подготовлена в docs/MCP.md, но не активирована.
- Workspace MCP: нужны включённые `*mcp.googleapis.com` и OAuth-клиент AI-агента; не активированы, нативный Workspace остаётся основным.

## Не сделано в этой итерации

- Публикация в npm (пакет готовится локально/GitHub).
- Полная одновременная работа нескольких аккаунтов: добавлено поле `profile` в dsh-google-workspace 0.8.0 (отдельные credentials-записи), переключение — через настройки плагина; не проверено вживую.
- Community-репозиторий Ads-навыков не вендорен.
