# Состояние Google Ecosystem (2026-12-20, dsh-google-workspace 0.12.1)

Всё реализовано в одном плагине dsh-google-workspace. Отдельный плагин dsh-google-integrations не используется: удалён из профиля и локальной папки; его прежний GitHub-репозиторий архивирован (удаление недоступно без scope delete_repo).

## 0.12.1 — живая проверка Gemini и актуальная модель по умолчанию

- Пользователь сохранил новый API-ключ через `gemini_auth action=setup`; `gemini_auth action=status` показывает `apiKeyConfigured: true`, `defaultProvider: developer`.
- После смены сетевого региона (интернет-выход теперь NL, Амстердам) `gemini_models` успешно вернул 61 модель Developer API. `gemini_count_tokens` для `gemini-3.5-flash-lite` и `gemini-4-hydrogen` и `gemini-4-carbon` прошёл.
- Живой `gemini_generate` на `gemini-3.5-flash-lite` (с подтверждением DSH) успешно вернул: «Искусственный интеллект — это способность компьютерных систем выполнять задачи, обычно требующие человеческого интеллекта.» `finishReason: STOP`, usage prompt20/candidates22/total42. Это подтверждает, что сохранённый ключ, плагин 0.12.0 и сетевой путь Developer API работают в поддерживаемом регионе.
- **Исправлено в 0.12.1:** прежняя модель по умолчанию `gemini-2.5-flash` получила от Google 404 «no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite». `DEFAULT_GEMINI_MODEL` заменена на `gemini-3.5-flash-lite`, документация и тестовые заглушки обновлены. Все семь наборов проверок проходят, версия 0.12.1.
- Попытка `generateContent` на `gemini-4-hydrogen` (модель из примера пользователя) вернула 503 «currently experiencing high demand»; `countTokens` для неё проходил. Это временная доступность модели у Google; поддержка Interactions API в 0.12.1 не добавлялась.
- Vertex AI пока не настроен: OAuth-грант и проект не создавались, проверен только Developer API.

## История: 0.12.0 — простая локальная настройка Gemini

- Практическая проверка DSH Desktop 0.3.0-rc.4: поля `Config` нашего плагина в карточке Plugins и окне Settings не отображаются. Пользователь не мог найти `geminiApiKey`/`vertexProject`; это была ошибка инструкций 0.11.0, а не пользователя.
- Добавлено действие `gemini_auth action=setup`: временный HTTP-сервер только на `127.0.0.1` со случайным state, CSP и страницей на русском. На странице прямая ссылка на AI Studio → API keys, поле API-ключа (парольное, не показывается повторно), необязательные ID проекта и регион Vertex.
- Ключ и проект сохраняются в DSH credentials `dsh-google-workspace/gemini` (или `<profile>-gemini`), работающий экземпляр подхватывает их сразу, без перезапуска; новый экземпляр читает их при следующем вызове. Пустое поле ключа сохраняет прежний ключ. Сервер закрывается после сохранения, по `authWaitMin` или при выгрузке плагина.
- Безопасность: ключ не возвращается в HTML и вырезается из ошибок, state случаен, тело ограничено 32 КБ, проверяются длина/форма ключа, проекта и региона. Инструменты, их число (74) и живые Workspace-интеграции не менялись.
- Проверки 20.12.2026: `npm run check` — все семь наборов проходят, включая новый `checks/gemini.setup.mjs` (реальный loopback HTTP): ссылка, CSP, чужой state, ошибки валидации, сохранение, немедленное применение, сохранение ключа при пустом поле, чтение после пересоздания, dispose.
- Релиз 0.12.0: версия обновлена в package/manifest/локалях/документации; npm и GitHub выпускаются из этого коммита. Число инструментов остаётся 74, навыков 24, официальных навыков 38.

## История: 0.11.0 — Gemini Developer API и Vertex AI внутри того же плагина

- Реализованы 5 новых инструментов в существующем `dsh-google-workspace`: `gemini_auth`, `gemini_models`, `gemini_generate`, `gemini_count_tokens`, `gemini_embed`. Итого 74 инструмента (71 Google API + 3 Integration Manager), 24 навыка и 38 официальных Google Agent Skills. Отдельного плагина нет.
- **Developer API:** секретное поле `geminiApiKey` или `GEMINI_API_KEY` / `GOOGLE_API_KEY`; запросы на `generativelanguage.googleapis.com/v1beta` с заголовком `x-goog-api-key`; ключ не пишется в логи и вырезается из ошибок.
- **Vertex AI:** `vertexProject` + `vertexLocation` (по умолчанию `global`), тот же Desktop OAuth-клиент, но отдельный грант: credentials `dsh-google-workspace/vertex` (fallback `grant.vertex.json`, 0600), scopes только `cloud-platform`, `openid`, e-mail, без `include_granted_scopes`. `gemini_auth action=start|status|forget`; forget удаляет только Vertex-грант, API-ключ не меняется.
- **Возможности:** явный или автоматический провайдер, списки моделей Developer API и Vertex publishers, `generateContent` с prompt/contents/system/temperature/maxOutputTokens/jsonSchema, `countTokens`, embeddings (`batchEmbedContents` у Developer; `gemini-embedding-001:predict` по одному тексту на запрос у Vertex), до 8 текстов, размерность по умолчанию 768.
- **Защита и стоимость:** `confirmGemini: true` по умолчанию требует DSH-подтверждение для платных `gemini_generate`/`gemini_embed`; auditLog получает `billable: true` и усечённые аргументы без ключа. `readOnly`/`confirmMutations` относятся к изменениям данных Google. Новые настройки: `geminiModel`, `geminiEmbedModel`, `geminiTimeoutMs` (120000), `geminiMaxOutputTokens` (2048).
- **Проверки 20.12.2026:** `npm run check` — все шесть наборов проходят: smoke (19 проверок, регистрация 74 инструментов, схемы, локали en/ru/zh, версия 0.11.0), api flow (27), expanded flow, новый gemini flow (оба провайдера, авторизация, генерация/JSON-схема, токены, embeddings, подтверждения, OAuth-ссылка, редактирование ключа), ecosystem flow, oauth flow. CI запускает эти шесть наборов на Node 20 и 22.
- **Релиз 20.12.2026:** npm `dsh-google-workspace@0.11.0` опубликован (dist-tag latest; gitHead f57546c357f4426cfd615672a55b542fbc6a8c02). GitHub main — f57546c, аннотированный тег и релиз v0.11.0 опубликованы. В профиле desktop установлен из registry пакет 0.11.0 (не link); все три строки бандла (google-workspace, mcp-google-firebase, mcp-google-analytics) активны, Google MCP connected, gws_auth verified. При обновлении учтён сбой зеркала npmmirror: установка выполнена с registry npmjs.
- **Живые платные вызовы:** требуют API-ключ Gemini и/или проект Vertex с включённым API, биллингом и согласием пользователя. В этой проверке ключ Gemini не предоставлен, Vertex OAuth-грант не выдавался — оба провайдера проверены на заглушках официальных REST-ответов, но не оплаченными живыми запросами. Для включения: `geminiApiKey` → `gemini_models`; либо `vertexProject` → `gemini_auth action=start` → `status` → `gemini_models` с `provider=vertex`.

## История проверок Workspace (0.10.1)


- На 0.10.1: npm dsh-google-workspace@0.10.1 опубликован и установлен в профиль DSH из registry как пакет (не локальная ссылка): 69 инструментов и 24 навыка (19 сценариев/ролей + 5 router-скиллов), 3 инструмента менеджера. В 0.11.0 к ним добавлены 5 инструментов Gemini с сохранением прежних.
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
