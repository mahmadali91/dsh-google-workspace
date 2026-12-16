# Состояние Google Ecosystem (2026-12-16, dsh-google-workspace 0.10.1)

Всё реализовано в одном плагине dsh-google-workspace. Отдельный плагин dsh-google-integrations не используется: удалён из профиля и локальной папки; его прежний GitHub-репозиторий архивирован (удаление недоступно без scope delete_repo).

## Работает и проверено

- npm: dsh-google-workspace@0.10.1 опубликован (registry latest 0.10.1) и установлен в профиль DSH из registry как пакет (не локальная ссылка): 69 инструментов и 24 навыка (19 сценариев/ролей + 5 router-скиллов), 3 инструмента менеджера.
- Google Integration Manager: google_integrations_status, google_integrations_registry, google_integrations_skill. Ленивая загрузка официального gcloud SKILL.md проверена через инструмент.
- Реестр: 38 официальных навыков (Google Cloud 17, Firebase 15, Ads API 3, Analytics 2, gwscli 1) с закреплёнными коммитами, лицензиями и THIRD_PARTY_NOTICES.
- Безопасность: readOnly, confirmMutations (DSH tools/pre-execute, по умолчанию включено), auditLog JSONL; MCP-инструменты Google классифицируются fail-closed (неизвестное имя требует подтверждения); проверки deny/ask/allow; запись в audit.log работает.
- Профили аккаунтов: поле profile (default/work) даёт отдельные записи dsh-google-workspace/<profile> и отдельный файл гранта; покрыто проверками.
- Полный набор проверок: smoke (19, включая локализацию en/ru/zh и версию), api flow, expanded flow (69 инструментов), ecosystem flow (38 официальных навыков + безопасность + профили), oauth flow — проходят.
- CLI установлены: gwscli 1.0.21.1044502611, gcloud 596.0.0, firebase-tools 15.40.0, analytics-mcp, google-ads-mcp; найдены Google Integration Manager (все true).
- Firebase CLI: вход выполнен (mahmadali91@gmail.com). Firebase MCP (stdio, on-demand) живой: firebase_list_projects успешно ответил, в текущем аккаунте 0 Firebase-проектов.
- gcloud: gcloud auth login выполнен (mahmadali91@gmail.com); gcloud projects list успешно вернул проекты (5 шт.).
- Google Analytics MCP (stdio, on-demand): живой read-only вызов get_account_summaries успешно вернул 4 account summary (включая GA4-свойства). ADC создан локально из уже выданного нативному плагину гранта с analytics.readonly; файл 0600.
- gwscli: вход выполнен (gwscli auth login --bundle=readonly, 17 read-only scopes). Живая read-only команда gwscli drive list_recent_files --pageSize 1 успешно вернула 1 файл. Для gwscli в проекте personal-mode-app (909260855324) включены официальные API: drivemcp, gmailmcp, docsmcp, sheetsmcp, slidesmcp, calendarmcp, chatmcp, tasksmcp, people.googleapis.com.
- Официальные Google Workspace MCP (remote, Streamable HTTP): google-gmail, google-drive и google-calendar постоянно настроены в `mcp-manager` профиля desktop с `toolLoading: on-demand` и только read-only scopes (gmail.readonly, drive.readonly, calendar.readonly). Подключение сделано конфигурацией профиля и OAuth-грантами; в 0.10.0 код нативных инструментов не менялся. **16.12.2026 исправлено автопереподключение:** все три grants `mcp-client/google-*` получили `refresh_token` (отдельное offline-согласие на каждом сервере). После принудительного истечения `expiresAt` первый же read-only вызов каждого сервера запустил штатный refresh DSH: access-токены заменились, refresh-токены сохранились. После полного выключения/включения `mcp-manager` все три сервера вернулись в `connected` из credentials; живые вызовы Gmail list_labels, Drive list_recent_files и Calendar list_calendars успешны. Смена случайного порта DSH Desktop (50362 → 50515) обновлению не мешает. Подробности — в docs/OAUTH.md и docs/MCP.md. Повторная проверка после естественного истечения access-токенов 16.12.2026 в 09:28 UTC: Gmail, затем Drive и Calendar обновились при первом же read-only вызове каждый, без ручного вмешательства; refresh-токены сохранились.
- Локализация: `locale/en.json`, `locale/ru.json`, `locale/zh.json` (название и описание для Plugin Manager), а также `README.zh.md`; версия 0.10.1 и счётчики 69/24 проверяются smoke-тестом.
- GitHub: mahmadali91/dsh-google-workspace, ветка main; релиз 0.10.1 помечается тегом v0.10.1. npm-версия 0.10.1.
- 1024Store: добавлена запись каталога в PR #1235 (awesome-deepseek-harness-plugins) с английским и китайским описанием; PR открыт. Workflow проверки не стартует из-за политики pull_request_target (startup_failure, issue #1202), поэтому нужен manual review после исправления политики.

## Что важно знать про OAuth

- gcloud auth login и firebase login прошли успешно.
- Команда gcloud auth application-default login без --client-id-file использует стандартный OAuth-клиент gcloud; для scope analytics.readonly Google блокирует такой запрос («Приложение заблокировано»; в логе gcloud: scopes will be blocked soon for the default client ID). Решение: передать --client-id-file=<ваш Desktop OAuth client.json>. В текущей установке ADC уже создан из нативного гранта с analytics.readonly, поэтому повторный вход для Analytics MCP не требуется.

## Осталось / ограничения

- Google Ads MCP: установлен, официальные навыки в реестре; строка MCP не активирована без developer token, доступа к Ads-аккаунту и ADC со scope adwords. Нужны GOOGLE_ADS_DEVELOPER_TOKEN, GOOGLE_CLOUD_PROJECT, при необходимости GOOGLE_ADS_LOGIN_CUSTOMER_ID.
- Workspace MCP: активны Gmail, Drive и Calendar (read-only, on-demand) — см. docs/MCP.md и docs/OAUTH.md. Остальные официальные remote MCP (Docs, Sheets, Slides, Chat, Tasks, People) не подключались; нативный Workspace и gwscli остаются основными.
- Реальная одновременная работа двух аккаунтов не проверялась (логика профилей готова и покрыта unit-проверками; второго аккаунта нет).
- Community-репозиторий Ads-навыков не вендорен.
- data-cloud-plugins (индекс) не вендорен целиком; BigQuery/Cloud SQL/AlloyDB/Spanner/Storage покрыты google-skills, Firestore — Firebase.
