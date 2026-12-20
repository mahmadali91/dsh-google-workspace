# dsh-google-workspace

Русский · [中文](README.zh.md)

[![npm version](https://img.shields.io/npm/v/dsh-google-workspace.svg)](https://www.npmjs.com/package/dsh-google-workspace)
[![checks](https://github.com/mahmadali91/dsh-google-workspace/actions/workflows/ci.yml/badge.svg)](https://github.com/mahmadali91/dsh-google-workspace/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

Google Ecosystem для DeepSeek Harness в одном плагине: **74 инструмента и 24 навыка** — Google Workspace (Документы, Таблицы, Презентации, Диск, Gmail, Календарь, Задачи, Контакты, Формы, Google Chat, Google Meet), отчёты Google Analytics 4, данные Google Search Console, **Gemini** (Developer API по API-ключу и Vertex AI по OAuth) и **Google Integration Manager**. Встроенный реестр содержит 38 официальных Google Agent Skills (Google Cloud, Firebase, Google Ads API, Google Analytics, gwscli), пресеты MCP-серверов (Firebase, Google Analytics, Google Ads, официальные Workspace MCP) и защиту read-only/подтверждения/аудит. Навыки и MCP-инструменты загружаются по требованию.

Работает от имени вашего аккаунта Google: один раз входите через OAuth, дальше агент читает и правит файлы, отвечает на письма, планирует встречи и собирает отчёты. Refresh-токен хранится как запись credentials (а если сервис недоступен — в файле с правами 0600), в конфигурацию он не попадает.

## Google Ecosystem (0.12.1)

Всё находится в этом плагине, отдельный плагин не нужен.

- **Менеджер:** `google_integrations_status` (CLI, навыки, MCP, безопасность), `google_integrations_registry` (источники и пресеты), `google_integrations_skill` (ленивая загрузка официального SKILL.md).
- **Официальные навыки:** 38 в 5 router-группах (`google-cloud` 17, `google-firebase` 15, `google-ads` 3, `google-analytics` 2, `google-workspace-cli` 1); router-навыки: `google-cloud`, `google-firebase`, `google-ads`, `google-analytics`, `google-workspace-cli`. Всего в каталоге DSH 24 навыка: 19 сценариев/ролей + 5 router-навыков.
- **MCP:** Firebase MCP и Google Analytics MCP (stdio) подключаются строками бандла с `toolLoading: on-demand`; для Google Ads MCP нужен developer token/ADC. Официальные Workspace MCP (`google-gmail`, `google-drive`, `google-calendar`) постоянно настроены в `mcp-manager` текущего профиля: Streamable HTTP, on-demand, только `gmail.readonly`, `drive.readonly`, `calendar.readonly`. Остальные Workspace MCP (Docs, Sheets, Slides, Chat, Tasks, People) не активированы. Конфигурация и живые проверки — в [docs/MCP.md](docs/MCP.md), OAuth — в [docs/OAUTH.md](docs/OAUTH.md). У всех трёх Workspace MCP есть refresh-токены: DSH сам обновляет истёкший access-токен и переподключает их после перезагрузки (проверено 16.12.2026).
- **Безопасность:** `readOnly`, `confirmMutations` (DSH approval через `tools/pre-execute`, по умолчанию включено), журнал JSONL `auditLog`. Подтверждение требуется для отправки писем, удаления, выдачи прав, изменения файлов/календаря/задач и MCP-инструментов Google с изменяющими действиями.
- **Gemini внутри этого же плагина:** Developer API по API-ключу и Vertex AI по OAuth — 5 инструментов `gemini_auth`, `gemini_models`, `gemini_generate`, `gemini_count_tokens`, `gemini_embed`. Самый простой старт — `gemini_auth action=setup`: локальная страница с полем API-ключа и ссылкой на AI Studio. Ключ хранится в credentials `dsh-google-workspace/gemini`; Vertex получает отдельный грант `cloud-platform` и не расширяет доступ Workspace. Платные вызовы по умолчанию подтверждаются `confirmGemini`.
- **Профили аккаунтов:** поле `profile` (по умолчанию `default`) — отдельные записи credentials `dsh-google-workspace/<profile>` и отдельный файл гранта.
- **CLI:** `gwscli`, `gcloud`, `firebase-tools`, `analytics-mcp`, `google-ads-mcp` устанавливаются отдельно; см. [docs/INSTALL.md](docs/INSTALL.md), [docs/OAUTH.md](docs/OAUTH.md), [docs/MCP.md](docs/MCP.md), [docs/STATUS.md](docs/STATUS.md).
- **Локализация:** `en`, `ru`, `zh` — `locale/en.json`, `locale/ru.json`, `locale/zh.json`; китайское руководство — [README.zh.md](README.zh.md).

## Установка

Из npm — одна команда:

```sh
dsh plugin add dsh-google-workspace@0.12.1
```

Или через интерфейс: **Plugins → Add plugin** → вставить `dsh-google-workspace` (npm)
либо ссылку на репозиторий `https://github.com/mahmadali91/dsh-google-workspace`;
можно указать и папку пакета — ту, где лежит `package.json`.

Плагин ставится в профиль DSH как обычный бандл. После установки заполните
`clientId`/`clientSecret` (см. ниже) и перезапустите DSH — инструменты и скиллы появятся
в новой сессии.

Плагин неофициальный: не связан с Google и не входит в поставку DeepSeek Harness.
Лицензия — [MIT](LICENSE).

## Настройка

### OAuth-клиент Google

Плагину нужен собственный OAuth-клиент Google — без него Google не пустит приложение к вашим файлам:

1. Откройте [Personal mode onboarding](https://console.cloud.google.com/auth/overview/personal) в Google Cloud Console (кнопка создаёт проект и OAuth-клиент для личного использования).
2. Тип приложения — **Desktop app**. С типом «Web application» вход упадёт с `redirect_uri_mismatch`: плагин слушает loopback-адрес.
3. В том же проекте включите нужные API: **Google Docs API**, **Google Sheets API**, **Google Slides API**, **Google Drive API**, **Gmail API**, **Google Calendar API**, **Google Tasks API**, **People API** (контакты), **Google Forms API**, **Google Chat API**, **Google Meet API**, **Analytics Admin API**, **Analytics Data API** и **Search Console API**.
4. Скопируйте `client_id` и `client_secret`.

Google Chat API и Google Meet API доступны только аккаунтам Google Workspace; для личного Gmail эти два сервиса могут быть недоступны, остальные инструменты работают.

Для нативных инструментов этого раздела нужен Desktop-клиент. Официальные remote Workspace MCP используют отдельный **Web application** OAuth-клиент с пометкой «Use this client for an AI-powered agent» и свои read-only scopes — см. [docs/OAUTH.md](docs/OAUTH.md) и [docs/INSTALL.md](docs/INSTALL.md).

Для **Gemini Developer API** отдельный Google Cloud OAuth не нужен: получите API-ключ в [Google AI Studio](https://aistudio.google.com/apikey) и выполните `gemini_auth action=setup` — он выдаст ссылку на простую локальную страницу, куда вставить ключ (альтернатива — `GEMINI_API_KEY`). Для **Vertex AI** включите Vertex AI API (`aiplatform.googleapis.com`) и биллинг; используется тот же OAuth-клиент, но отдельное согласие `gemini_auth action=start` с `cloud-platform`, проект `vertexProject` и регион `vertexLocation`. Подробно — в [docs/GEMINI.md](docs/GEMINI.md).

### Ключи и вход

1. Откройте **Настройки → Плагины → Google Workspace: Документы, таблицы, презентации, почта, аналитика**
   и заполните `clientId` и `clientSecret`. Поля редактируются без перезапуска.
   Альтернативы: `config` в `~/.dsh/profiles/<профиль>/cordis.patch.yml`
   (для этой сборки профиль называется `desktop`, то есть
   `~/.dsh/profiles/desktop/cordis.patch.yml`) либо переменные окружения
   `DSH_GOOGLE_CLIENT_ID` и `DSH_GOOGLE_CLIENT_SECRET`.
2. Запустите вход: попросите агента выполнить `gws_auth` с `action=start` и откройте
   полученную ссылку. В браузере появится экран «Google не проверил это приложение» —
   **Дополнительно → Перейти к … (небезопасно)**. Это ожидаемо для личного OAuth-клиента.
3. После «Доступ выдан: <почта>» вернитесь в DSH и попросите проверить вход
   (`gws_auth` с `action=status`).

Если плагин обновлён с версии 0.3.x, набор разрешений стал шире: `gws_auth action=status`
покажет недостающие, после чего выполните `gws_auth action=forget`, затем `action=start`
и подтвердите новый список.

Строка `google-workspace` уже появляется в собранном профиле из патча пакета.
Свой `cordis.patch.yml` нужен только чтобы переопределить `config` — и помните, что
`config` перекрывает строку **целиком**, поэтому копируйте нужные поля полностью:

```yaml
- id: google-workspace
  name: 'dsh-google-workspace'
  config:
    clientId: '<id>.apps.googleusercontent.com'
    clientSecret: '<secret>'
    port: 53682
```

### Первый запрос

> Найди мой документ «Квартальный отчёт», прочитай его и добавь раздел «Итоги» жирным заголовком.

> В таблице «Бюджет» добавь строку: декабрь, 120000, план — и выдели шапку жирным.

> Проверь непрочитанные письма, ответь Анне по документу и поставь задачу на пятницу.

## Gemini: Developer API и Vertex AI — в одном плагине

Оба варианта работают через одни и те же инструменты; отдельный плагин не нужен.

- **Gemini Developer API (Google AI Studio) — самый простой путь:** вызовите `gemini_auth action=setup`. Плагин выдаст ссылку на локальную страницу (только `127.0.0.1`), где есть прямая ссылка **Google AI Studio → API keys** и поле для ключа. Вставьте ключ и нажмите «Сохранить»: он запишется в DSH credentials `dsh-google-workspace/gemini` и сразу станет активным, без перезапуска и без поиска полей в настройках. Страница не показывает сохранённый ключ и не возвращает его в ответе. Альтернатива: переменная `GEMINI_API_KEY` / `GOOGLE_API_KEY`. В DSH Desktop 0.3.0-rc.4 поля `Config` нашего плагина в карточке не отображаются, поэтому `action=setup` — рекомендуемый способ. Ключ уходит только в заголовке `x-goog-api-key`, не пишется в auditLog и вырезается из текстов ошибок.
- **Vertex AI (Google Cloud):** в той же локальной форме `gemini_auth action=setup` укажите **ID проекта** (`vertexProject`) и при необходимости регион (`vertexLocation`, по умолчанию `global`, например `us-central1`). Поле ключа при повторном открытии можно оставить пустым — сохранённый ключ не изменится. В проекте включите `aiplatform.googleapis.com`, биллинг и роль `roles/aiplatform.user`. Затем выполните `gemini_auth action=start`, откройте ссылку и подтвердите отдельное согласие. Грант хранится отдельно: credentials `dsh-google-workspace/vertex` или файл `grant.vertex.json`; он запрашивает только `cloud-platform`, `openid` и e-mail и не расширяет существующий доступ Workspace. `gemini_auth action=forget` удаляет только грант Vertex, API-ключ остаётся. Альтернатива — переменные `GOOGLE_CLOUD_PROJECT` / `vertexProject`.
- **Явный выбор провайдера:** передайте `provider: "developer"` или `provider: "vertex"` в `gemini_models`, `gemini_generate`, `gemini_count_tokens`, `gemini_embed`. Без `provider` при наличии ключа используется Developer API, иначе Vertex AI (если ключа нет, а проект задан). Статус — `gemini_auth action=status`.
- **Стоимость и лимиты:** `gemini_generate` и `gemini_embed` — платные операции. По умолчанию `confirmGemini: true` просит подтверждение DSH; `readOnly` по-прежнему запрещает только изменяющие операции с данными Google. Лимит ответа задаётся `maxOutputTokens` параметром вызова или `geminiMaxOutputTokens` (по умолчанию 2048). Embeddings по умолчанию сжимаются до 768 измерений; за вызов можно передать до 8 текстов, для Vertex каждый текст отправляется отдельным `predict` (так требует `gemini-embedding-001`).
- **Настройка и проверка:** `gemini_auth action=setup` (если ещё не настроено) → `gemini_auth action=status` → `gemini_models` → `gemini_generate`. Подробные примеры, форматы JSON-схемы и ответов — в [docs/GEMINI.md](docs/GEMINI.md).

## Инструменты (74)

71 инструмент обращается к Google API (66 Workspace/GA4/Search Console + 5 Gemini/Vertex), ещё 3 — инструменты Google Integration Manager.

### Gmail

| Инструмент | Что делает |
|---|---|
| `gmail_search` | Поиск писем запросом Gmail (`from:`, `subject:`, `newer_than:7d`, `is:unread`), постранично до 100 |
| `gmail_read` | Письмо целиком: отправители, копии, дата, текст (HTML → текст), список вложений |
| `gmail_thread` | Вся переписка по threadId: письма по порядку с отправителем и текстом |
| `gmail_reply` | Ответ в той же цепочке: сам подставляет получателя и «Re: …»; `replyAll` — всем участникам |
| `gmail_forward` | Пересылка с темой «Fwd: …», исходным текстом и вложениями |
| `gmail_draft` | Черновики: `create`, `list`, `send`, `delete` |
| `gmail_modify` | Ярлыки, архив, прочитано/непрочитано, звезда, корзина, восстановление, удаление — по ids или запросу |
| `gmail_send` | Отправить письмо: копия, скрытая копия, вложения до 24 МБ |
| `gmail_labels` | Список ярлыков, `create`, `rename`, `delete` |
| `gmail_attachment` | Скачать вложение письма в рабочую папку или указанный файл |

### Календарь и задачи

| Инструмент | Что делает |
|---|---|
| `calendar_list` | Календари аккаунта с id, часовым поясом и ролью |
| `calendar_events` | События одного календаря, `primary` или `all` — всех; участники, ссылка Meet, продолжение выдачи |
| `calendar_create_event` | Создать событие: участники, повторяемость RRULE, напоминания, ссылка Google Meet |
| `calendar_update` | Перенести или изменить событие, добавить/убрать участников, ответить на приглашение |
| `calendar_delete` | Удалить событие с уведомлением участников |
| `calendar_freebusy` | Занятость нескольких календарей за период — для поиска свободного времени |
| `tasks_lists` | Списки задач: `list`, `create`, `rename`, `delete` |
| `tasks_list` | Задачи списка, включая заметки и сроки, с продолжением выдачи |
| `tasks_add` / `tasks_complete` | Добавить задачу и закрыть её |
| `tasks_update` / `tasks_delete` | Изменить название, заметку, срок или статус; удалить задачу |
| `tasks_move` | Переместить задачу в другой список, под родителя или после соседа |
| `tasks_clear` | Очистить список от выполненных задач |

### Диск, Документы, Таблицы, Презентации

| Инструмент | Что делает |
|---|---|
| `gdrive_search` | Поиск любых файлов по названию, содержимому и типу; владельцы, размер, ссылка, страницы |
| `gdrive_list` | Содержимое папки (по умолчанию корень «Мой диск») |
| `gdrive_create_folder` / `gdrive_move` | Создать папку; переместить или переименовать файл |
| `gdrive_copy` / `gdrive_trash` | Копия файла; корзина, восстановление, удаление навсегда |
| `gdrive_share` | Права доступа: `list`, `add` (user/group/domain/anyone, reader/commenter/writer), `update`, `remove` |
| `gdrive_comments` | Комментарии Диска: `list`, `add`, `reply` |
| `drive_upload` | Загрузить файл; `convertTo=doc/sheet/slide` конвертирует в формат Google |
| `drive_download` | Скачать файл; экспорт Docs, Sheets, Slides в docx/xlsx/pptx/pdf/csv/md/… |
| `gdoc_read` | Документ как текст или `format=markdown` — с заголовками и списками |
| `gdoc_append` | Дописать текст в конец отдельным абзацем |
| `gdoc_insert` | Вставить с оформлением: заголовок 1–6, title, subtitle, список, жирный, курсив |
| `gdoc_replace` / `gdoc_create` | Заменить все вхождения; создать документ, сразу с текстом |
| `gsheet_read` / `gsheet_write` | Листы и значения диапазона; записать значения (формулы и типы — `USER_ENTERED`) |
| `gsheet_append` / `gsheet_create` | Добавить строки после последней заполненной; создать таблицу |
| `gsheet_sheets` | Листы: `add`, `rename`, `delete`, `duplicate` |
| `gsheet_format` | Жирный/курсив, размер и цвета, выравнивание, перенос, числовой формат, ширины, закрепление |
| `gsheet_rows` | Вставить или удалить строки и столбцы |
| `gslides_read` / `gslides_create` | Текст слайдов с заметками; создать презентацию |
| `gslides_add_slide` / `gslides_replace_text` | Добавить слайд с заголовком и текстом; заменить текст по всей презентации |

### Формы, Chat, Meet, Контакты

| Инструмент | Что делает |
|---|---|
| `gforms_get` / `gforms_responses` | Структура формы и вопросы; ответы с названиями вопросов, постранично |
| `gchat_spaces` / `gchat_messages` | Пространства Google Chat; сообщения пространства |
| `gchat_send` | Отправить сообщение в пространство или ветку |
| `gmeet_create_space` | Создать пространство Google Meet и получить ссылку |
| `gmeet_records` | Записи конференций; с `conferenceRecord` — участники и длительность |
| `contacts_search` / `contacts_list` | Поиск контактов; полный список с продолжением выдачи |
| `contacts_save` / `contacts_groups` | Создать или обновить контакт; группы контактов |

### Аналитика и доступ

| Инструмент | Что делает |
|---|---|
| `ga4_properties` | Аккаунты и свойства GA4 с id `properties/...` |
| `ga4_report` | Отчёт GA4: метрики и разрезы за период или в реальном времени, `limit`/`offset` |
| `gsc_sites` | Сайты, подтверждённые в Search Console, с уровнем доступа |
| `gsc_query` | Клики, показы, CTR и позиции из Search Console; `startRow` для продолжения |
| `gws_auth` | `start` — ссылка согласия Google, `status` — аккаунт и недостающие разрешения, `forget` — удалить доступ |

### Gemini и Vertex AI (5)

| Инструмент | Что делает |
|---|---|
| `gemini_auth` | `setup` — локальная страница для API-ключа и проекта; `status` — настроены ли Developer API и Vertex; `start` — отдельная OAuth-ссылка Vertex AI; `forget` — удалить только грант Vertex |
| `gemini_models` | Список Gemini-моделей Developer API или publisher-моделей Vertex; `provider`, `pageSize`, `pageToken` |
| `gemini_generate` | `generateContent`: `prompt` или `contents`, `system`, `temperature`, `maxOutputTokens`, `jsonSchema` (JSON Schema → `responseMimeType` + `responseJsonSchema`); возвращает `text`, `json`, `finishReason`, `usage` |
| `gemini_count_tokens` | `countTokens` для `prompt` или `contents` до платной генерации |
| `gemini_embed` | `text` или `texts` (до 8), `taskType`, `title`, `dimensions` (по умолчанию 768), `autoTruncate`; Developer — `batchEmbedContents`, Vertex — `gemini-embedding-001:predict` |

Все инструменты, которые работают с файлами, принимают `fileId` как id, так и обычную ссылку из браузера.

### Google Integration Manager (3)

| Инструмент | Что делает |
|---|---|
| `google_integrations_status` | Состояние установленного пакета, CLI, групп официальных навыков, MCP-серверов и защиты |
| `google_integrations_registry` | Источники и закреплённые коммиты 38 официальных навыков, 5 групп и пресеты MCP |
| `google_integrations_skill` | Ленивая загрузка официального `SKILL.md` из реестра |

## Навыки в каталоге DSH (24)

Плагин регистрирует в каталоге скиллов DSH 19 готовых сценариев/ролей (15 сценариев и 4 роли) и 5 router-навыков для официальных Google Agent Skills. Они загружаются по мере надобности и не раздувают каждый запрос; попросите агента использовать нужный скилл или назовите его по имени.

**Сценарии:** `gws-mail-triage` (разбор входящих), `gws-email-to-task` (письмо → задача), `gws-reply-from-doc` (ответ по документу), `gws-weekly-digest` (дайджест недели), `gws-meeting-prep` (подготовка к встрече), `gws-find-free-time` (поиск свободного слота), `gws-save-attachments` (сохранить вложения), `gws-share-doc` (поделиться и уведомить), `gws-expense-tracker` (трекер расходов), `gws-events-from-sheet` (события из таблицы), `gws-compare-sheets` (сравнить листы), `gws-sheet-to-csv` (выгрузка CSV), `gws-report-from-sheet` (отчёт из таблицы в документ), `gws-overdue-tasks` (просроченные задачи), `gws-postmortem` (разбор инцидента).

**Роли:** `gws-persona-executive-assistant` (ассистент руководителя), `gws-persona-project-manager` (руководитель проекта), `gws-persona-team-lead` (тимлид), `gws-persona-sales-ops` (sales-ops).

**Router-навыки (5):** `google-cloud` (17 официальных навыков), `google-firebase` (15), `google-ads` (3), `google-analytics` (2), `google-workspace-cli` (1) — всего 38 официальных навыков из закреплённых источников; подробности в [docs/SKILLS.md](docs/SKILLS.md).

## Конфигурация

| Поле | По умолчанию | Смысл |
|---|---|---|
| `clientId` / `clientSecret` | env `DSH_GOOGLE_CLIENT_ID` / `DSH_GOOGLE_CLIENT_SECRET` | OAuth-клиент Google |
| `clientFile` | `~/.dsh/google-workspace/client.json`, если файл есть | JSON-ключ клиента из Google Cloud вместо пары полей |
| `profile` | `default` (env `DSH_GOOGLE_PROFILE`) | Профиль аккаунта: запись credentials `dsh-google-workspace/<profile>` и отдельный файл гранта |
| `readOnly` | `false` | Запретить изменяющие Google-инструменты |
| `confirmMutations` | `true` | Подтверждать изменения через DSH approvals |
| `auditLog` | `~/.dsh/google-workspace/audit.log` | Журнал действий JSONL |
| `port` | `53682` | Начальный loopback-порт для входа (10 попыток) |
| `scopes` | `DEFAULT_SCOPES` — все сервисы (см. `lib/config.js`) | Запрашиваемые разрешения (задаётся через config) |
| `tokenFile` | `~/.dsh/google-workspace/grant.json` | Файл доступа, если сервис credentials недоступен |
| `geminiApiKey` | credentials `dsh-google-workspace/gemini` (или env `GEMINI_API_KEY` / `GOOGLE_API_KEY`) | API-ключ Developer API; проще всего сохранить через `gemini_auth action=setup` |
| `geminiModel` | `gemini-3.5-flash-lite` | Модель генерации по умолчанию (проверена живым вызовом); можно переопределить аргументом `model` |
| `geminiEmbedModel` | `gemini-embedding-001` | Модель embeddings по умолчанию |
| `vertexProject` | env `GOOGLE_CLOUD_PROJECT` / `GCLOUD_PROJECT` | ID проекта Google Cloud для Vertex AI |
| `vertexLocation` | `global` (env `GOOGLE_CLOUD_LOCATION`) | Регион Vertex AI, например `us-central1` |
| `geminiTimeoutMs` | `120000` | Таймаут одного запроса Gemini, мс (1–600000) |
| `geminiMaxOutputTokens` | `2048` | Лимит токенов ответа по умолчанию (1–65536) |
| `confirmGemini` | `true` | Спрашивать подтверждение перед платными `gemini_generate` и `gemini_embed` |
| `maxChars` | `20000` | Предел текста в `gdoc_read` |
| `timeoutMs` | `30000` | Таймаут одного запроса к Google |
| `authWaitMin` | `15` | Сколько минут действует ссылка входа |

Если изменили `scopes`, старый доступ останется со старыми правами: выполните
`gws_auth` с `action=forget`, затем `action=start`.

`scopes` относится к нативному входу Workspace/GA4/Search Console. Отдельное согласие Vertex AI всегда запрашивает собственный минимальный набор (`cloud-platform`, `openid`, e-mail) и настраивается только `gemini_auth action=start`.

## Разрешения и данные

- Запрашиваются: документы Docs (`documents`), таблицы Sheets (`spreadsheets`),
  презентации Slides (`presentations`), **полный доступ к Google Диску** (`drive`),
  **Gmail** `gmail.modify` (чтение, ярлыки, черновики, корзина) и `gmail.send`,
  полный доступ к Календарю (`calendar`), Задачам (`tasks`) и Контактам (`contacts`),
  структура и ответы Forms только на чтение (`forms.body.readonly`, `forms.responses.readonly`),
  чтение пространств и сообщения Google Chat (`chat.spaces.readonly`, `chat.messages`, `chat.messages.create`),
  создание пространств Meet и чтение конференций (`meetings.space.created`, `meetings.space.readonly`),
  **чтение Google Analytics 4** (`analytics.readonly`), **чтение Google Search Console** (`webmasters.readonly`) и e-mail аккаунта.
- GA4 и Search Console доступны **только на чтение**: плагин не меняет настройки свойств,
  не создаёт цели и не правит карты сайта. Формы тоже только читаются: создать или изменить форму нельзя.
- Официальные Workspace MCP (`google-gmail`, `google-drive`, `google-calendar`) запрашивают только `gmail.readonly`, `drive.readonly`, `calendar.readonly`; их OAuth-клиент и токены хранятся отдельно от нативного входа. Токены и `client_secret` не записываются в `cordis.patch.yml` и Git; см. [docs/OAUTH.md](docs/OAUTH.md). У всех трёх серверов есть refresh-токены; DSH обновляет их автоматически.
- `gmail_send`, `gmail_reply`, `gmail_forward`, `gchat_send` отправляют сообщение сразу и без отмены: агент должен показать адресата, тему и текст до вызова. `gmail_modify` с `trash`/`delete`, `gdrive_trash` с `delete`, `calendar_delete`, `tasks_delete`, `contacts_save` и `gdrive_share` меняют данные необратимо или дают доступ другим — проверяйте объект до вызова.
- Gmail-вложения ограничены 24 МБ на письмо; файлы больше не принимаются. Письма отправляются обычным текстом (UTF-8).
- Плагин не хранит копии документов: каждый инструмент делает запрос к Google API в момент вызова.
- `gdoc_replace`, `gsheet_write`, `gdoc_insert`, `gslides_replace_text` и `gsheet_format` меняют данные сразу; откат возможен только через историю версий Google. Поэтому агент должен сначала сверить id или ссылку с нужным файлом.
- **Gemini Developer API:** API-ключ вводится на локальной странице `gemini_auth action=setup` (loopback `127.0.0.1`, случайный state, CSP, без возврата ключа в HTML) и хранится в DSH credentials `dsh-google-workspace/gemini`, а не в обычном `cordis.patch.yml` и не в auditLog. Альтернатива — переменная окружения. Он передаётся только в заголовке `x-goog-api-key`; плагин вырезает ключ и Bearer-токены из текстов ошибок. В журнал попадает усечённый `prompt`/`contents` (как аргументы других инструментов), поэтому не передавайте в Gemini секреты, если не хотите их видеть в auditLog.
- **Vertex AI:** отдельный OAuth-грант запрашивает `cloud-platform`, `openid` и `userinfo.email` и хранится в credentials `dsh-google-workspace/vertex` (fallback — `grant.vertex.json`, 0600). Он не входит в `DEFAULT_SCOPES` и не расширяет доступ Workspace; отзыв — `gemini_auth action=forget` или страница разрешений Google. Для отзыва только Workspace используйте `gws_auth action=forget`.
- **Стоимость:** `gemini_generate` и `gemini_embed` передают данные в Google AI Studio или Vertex AI и расходуют квоту/биллинг. По умолчанию включено подтверждение `confirmGemini`; `readOnly` и `confirmMutations` относятся к изменениям данных Google и платные Gemini-запросы не блокируют. Ответы не стримингуются и не сохраняются плагином, кроме усечённого входа в auditLog и самого ответа в истории DSH.
- Отзыв доступа: `gws_auth` с `action=forget` и/или страница [разрешений Google](https://myaccount.google.com/permissions).
- Пока OAuth-приложение не опубликовано (обычное состояние личного проекта), Google ограничивает срок refresh-токена примерно 7 днями; это относится к нативному OAuth и к Workspace MCP. Если истёк нативный токен, повторите вход: `gws_auth` с `action=forget`, затем `action=start`; для Workspace MCP потребуется новое offline-согласие по [docs/OAUTH.md](docs/OAUTH.md).

## Если что-то не работает

| Симптом | Что делать |
|---|---|
| «OAuth-клиент Google ещё не задан» | Заполните `clientId`/`clientSecret` в настройках плагина |
| `redirect_uri_mismatch` на странице Google | OAuth-клиент создан как «Web application» — нужен «Desktop app» |
| «Google не проверил это приложение» | Дополнительно → Перейти к … (небезопасно) |
| 403 «нет нужного разрешения» или `gws_auth status` пишет о недостающих | Выполните `gws_auth action=forget`, затем `action=start` и подтвердите новый набор прав |
| 403 при чтении или записи | Не включён нужный API в проекте или файл не расшарен этому аккаунту |
| 403 в Chat/Meet | Нужен аккаунт Google Workspace и включённый Google Chat API или Google Meet API в проекте |
| 404 | Неверный id, чужой файл или это другой тип файла — найдите файл через `gdrive_search` |
| `invalid_grant` / доступ перестал работать | `gws_auth action=forget`, затем `action=start` |
| Gemini пишет «не настроен» | Выполните `gemini_auth action=setup`, вставьте API-ключ (и при желании ID проекта Vertex), затем проверьте `gemini_auth action=status` |
| Vertex 403 или `API not enabled` | Включите `aiplatform.googleapis.com` и биллинг, дайте роли `roles/aiplatform.user`, проверьте `vertexProject`/`vertexLocation`; затем `gemini_auth action=start` |
| Gemini 401/400 «ключ не принят» | Проверьте `geminiApiKey` и ограничения ключа в Google AI Studio; для Vertex выполните `gemini_auth action=forget`, затем `action=start` |
| Gemini 404 «модель не найдена» | Возьмите id из `gemini_models` для нужного `provider`; для Vertex проверьте регион |
| Gemini 429 | Исчерпана квота/частота: проверьте тариф и лимиты AI Studio или проекта Cloud, затем повторите |
| «Не удалось занять loopback-порт» | Укажите свободный `port` в настройках |
| После согласия страница не открылась | DSH должен быть запущен, ссылку нельзя открывать с телефона: редирект идёт на 127.0.0.1 |

## Разработка

```sh
npm run check            # все проверки: смоук, API, расширенный поток, Gemini/Vertex, форма настройки, экосистема, OAuth
npm run check:smoke      # конфигурация, OAuth-ссылка, разбор документов, схемы, скиллы
npm run check:api        # исходные 27 инструментов на заглушке Google API
npm run check:expanded   # инструменты 0.4–0.6 и скиллы на заглушке Google API
npm run check:gemini     # Gemini Developer API по ключу и Vertex AI по отдельному OAuth — на заглушке
npm run check:gemini-setup # локальная форма настройки: HTTP, валидация, credentials, немедленное применение
npm run check:ecosystem  # менеджер, реестр, read-only/подтверждения/аудит
npm run check:oauth      # ссылка → редирект → обмен → хранение → refresh → forget
```

- Зависимостей нет: только стандартная библиотека Node (>= 20).
- `index.js` — вход плагина; `lib/helpers.js` — общие помощники и сборка писем;
  `lib/google.js` — авторизованный REST-клиент с повторами при 429/5xx; `lib/gemini.js` — общий клиент Gemini Developer API и Vertex AI (ключ/отдельный OAuth, модели, generateContent, countTokens, embeddings); `lib/oauth.js` — вход и refresh;
  `lib/store.js` — хранение доступа; `lib/text.js` — разбор документов Docs; `lib/gmail.js` — разбор писем и вложений.
- `lib/services/*.js` — определения инструментов по сервисам: gmail, calendar, tasks, drive, sheets, docs, slides, forms, chat, meet, contacts, analytics, gemini; `lib/tools.js` собирает их вместе и регистрирует `gws_auth` и `gemini_auth`.
- `checks/gemini.flow.mjs` проверяет оба провайдера на подменённом API: заголовки авторизации, тела запросов, JSON-схему, embeddings, подтверждения, отдельный OAuth и отсутствие ключа в ошибках.
- `checks/gemini.setup.mjs` поднимает настоящий loopback-сервер формы `gemini_auth action=setup` и проверяет валидацию, сохранение ключа и проекта в credentials, немедленное применение без перезапуска, сохранение старого ключа при пустом поле и чтение после пересоздания сервиса.
- `lib/skills.js` и `skills/<имя>/SKILL.md` — сценарии и роли; они регистрируются в сервисе `skills` хоста напрямую (`ctx.skills.register`), а плагин объявляет `inject = ['tools', 'skills']` — так же, как `dsh-remotion` и другие DSH-плагины с навыками.
- Новый инструмент = метод в соответствующем `lib/services/<сервис>.js` (+ адрес в `lib/google.js`, если нужен новый запрос) + строка в наборе проверок `checks/expanded.flow.mjs`; схемы параметров проверяет отдельная проверка на поддерживаемое подмножество JSON Schema.
- CI (GitHub Actions) гоняет все семь наборов на Node 20 и 22 при каждом push и pull request.

## Ограничения

- Вход запускается инструментом `gws_auth`, отдельной кнопки в интерфейсе нет.
- **Docs:** чтение текста и Markdown-структуры (заголовки, списки, таблицы); запись — абзацы, заголовки, маркированные и нумерованные списки, жирный/курсив, замена текста. Вставка изображений, новых таблиц и диаграмм, точное воспроизведение стилей не поддерживаются. Колонтитулы, сноски, вкладки и комментарии в `gdoc_read` не читаются; изображения видны как `[изображение]`.
- **Sheets:** значения, формулы, добавление и запись, листы, базовое форматирование (шрифт, цвета, выравнивание, перенос, числовой формат, ширины, закрепление), вставка/удаление строк и столбцов. Диаграммы, условное форматирование, сводные таблицы, фильтры, именованные диапазоны и проверка данных не поддерживаются.
- **Slides:** чтение текста слайдов и заметок, создание презентации, добавление слайда с заголовком и текстом в плейсхолдеры, замена текста. Стили, изображения, диаграммы и таблицы не создаются.
- **Forms:** только чтение структуры и ответов; создать или изменить форму нельзя.
- **Gmail:** нет фильтров, автоответа и подписки watch на новые письма; письма отправляются обычным текстом (HTML-вёрстка не поддерживается); вложения — до 24 МБ. Черновики создаются как новое письмо (можно привязать к существующей переписке через `threadId`).
- **Chat и Meet:** только аккаунты Google Workspace; нужен включённый API в проекте. В Meet доступны создание пространства и чтение записей конференций, но не управление расписанием/настройками встреч.
- **Контакты:** работа с личными контактами (создание, правка, группы); чтение справочника организации и «Других контактов» не поддерживается.
- **GA4 и Search Console:** только отчёты и чтение списков; изменение свойств, аудиторий, целей, карт сайта и запросы на переобход не поддерживаются.
- **Gemini и Vertex AI:** generateContent без стриминга; один ответ (первый candidate), без загрузки файлов, контекстного кеша, tuning и tool calling. `jsonSchema` использует `responseMimeType`/`responseJsonSchema`; новые возможности моделей, не описанные параметрами инструмента, недоступны. Embeddings: до 8 текстов за вызов, у Vertex — отдельный `predict` на каждый текст. Провайдеры работают только с аккаунтом Developer API или проектом, который указан в настройках.
- Сознательно не входят: Google Keep (корпоративный API), Classroom, Admin SDK Reports, Apps Script, Model Armor, подписки Workspace Events/watch (нужен Pub/Sub), Google Cloud CLI/IAM. Google Vault и Google Photos тоже не поддерживаются.
- Ссылка входа живёт на 127.0.0.1, поэтому открывать её нужно на той же машине.
- В locale-файлах локализованы название и описание плагина для Plugin Manager, а также README; тексты описаний инструментов и полей настроек в DSH пока на русском.
