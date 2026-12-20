# Changelog

## [0.12.1] — 2026-12-20

### Актуальная модель Gemini по умолчанию и живая проверка после смены региона

- После переключения интернет-выхода на Нидерланды живые запросы через `dsh-google-workspace` прошли: `gemini_models` вернул 61 модель Developer API; `gemini_count_tokens` для `gemini-3.5-flash-lite` вернул 9 токенов; `gemini_generate` на `gemini-3.5-flash-lite` вернул осмысленный ответ на русском, `finishReason: STOP`, usage 20+22=42 токена.
- Обнаружено, что прежняя модель по умолчанию `gemini-2.5-flash` отклоняется Google для новых пользователей: HTTP 404 «This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite». Модель по умолчанию `DEFAULT_GEMINI_MODEL` заменена на **`gemini-3.5-flash-lite`**; подсказка/описание поля и документация обновлены.
- Тестовые заглушки `checks/gemini.flow.mjs` используют новый id по умолчанию. Все семь наборов `npm run check` проходят, версия 0.12.1 синхронизирована в package/manifest/локалях/smoke/ecosystem.
- Дополнительно проверена попытка вызвать `gemini-4-hydrogen` через наш `generateContent`: Google ответил временной ошибкой 503 «high demand»; `countTokens` для этой модели прошёл. Это ограничение доступности модели у провайдера, а не ошибка плагина; Interactions API в плагин не добавлялся.
- Живой вызов выполнен с разрешения пользователя через DSH approval; API-ключ хранится только в DSH credentials и в этой записи не раскрывается.
## [0.12.0] — 2026-12-20

### Простая настройка Gemini без поиска полей в интерфейсе DSH

- Практическая проверка DSH Desktop 0.3.0-rc.4 показала: поля `Config` нашего плагина в карточке плагина/окне настроек не отрисовываются, поэтому инструкция «впишите geminiApiKey в настройках» вводила в заблуждение. Теперь основной путь — новая команда `gemini_auth action=setup`.
- `action=setup` поднимает временный локальный HTTP-сервер только на `127.0.0.1` со случайным state и CSP. На странице есть прямая ссылка на Google AI Studio → API keys, поля «API-ключ Gemini Developer API», «ID проекта Google Cloud для Vertex AI» (необязательно) и «Регион Vertex AI».
- Введённый ключ сохраняется в DSH credentials `dsh-google-workspace/gemini` (для профиля — `<profile>-gemini`) и сразу подхватывается работающим сервисом без перезапуска. Повторная форма показывает, что ключ уже сохранён, не раскрывает его и при пустом поле сохраняет прежний ключ, позволяя добавить проект/регион. Таймаут формы — `authWaitMin`, сервер закрывается после сохранения или `dispose`.
- Валидация: ключ — строка без пробелов 8–512 символов, ID проекта — латиница/цифры/точки/двоеточие/подчёркивание/дефис, регион — `global` или `us-*`-подобный идентификатор. Тело ограничено 32 КБ; ключ вырезается из сообщений об ошибках и не возвращается в HTML. Перезапуск/новый экземпляр сервиса читает сохранённое из credentials.
- Новый `checks/gemini.setup.mjs` (`npm run check:gemini-setup`) поднимает настоящий loopback-сервер и проверяет форму, отказ чужому state, ошибки валидации, сохранение и немедленное применение ключа/проекта, сохранение ключа при пустом поле, повторное чтение после пересоздания. Набор добавлен в `npm run check` и CI.
- README, README.zh, docs/GEMINI, OAUTH, SECURITY, STATUS исправлены: рекомендуемый способ — `gemini_auth action=setup`; альтернативы — переменные окружения/config. Число инструментов остаётся 74, версия 0.12.0.
## [0.11.0] — 2026-12-20

### Gemini внутри того же плагина: Developer API по API-ключу и Vertex AI по OAuth

- В существующий `dsh-google-workspace` добавлены 5 инструментов (итого 74): `gemini_auth`, `gemini_models`, `gemini_generate`, `gemini_count_tokens`, `gemini_embed`. Отдельный плагин не нужен; прежние 69 инструментов и 24 навыка сохранены.
- **Gemini Developer API:** поля `geminiApiKey` (секретное) или `GEMINI_API_KEY` / `GOOGLE_API_KEY`, по умолчанию модель `gemini-2.5-flash`. Запросы идут на `generativelanguage.googleapis.com/v1beta`, ключ — только в заголовке `x-goog-api-key`; ключ и Bearer-токены вырезаются из ошибок и не пишутся в auditLog.
- **Vertex AI:** поля `vertexProject`, `vertexLocation` (по умолчанию `global`), та же OAuth-консоль, но отдельный грант `cloud-platform` + `openid` + e-mail. Согласие — `gemini_auth action=start` без `include_granted_scopes`, поэтому доступ Workspace не расширяется. Грант хранится как credentials `dsh-google-workspace/vertex` (или `grant.vertex.json`), `action=forget` удаляет только его.
- **Единый интерфейс:** `provider=auto` (ключ → Developer API, иначе проект → Vertex AI) либо явный `developer`/`vertex`. Поддержаны списки моделей, `generateContent` с `prompt`/`contents`, системной инструкцией, температурой, лимитом токенов и JSON Schema (`responseJsonSchema`), `countTokens`, embeddings (`batchEmbedContents` у Developer, `gemini-embedding-001:predict` по одному тексту у Vertex). До 8 текстов и размерность по умолчанию 768.
- **Безопасность и стоимость:** `gemini_generate` и `gemini_embed` помечены `billable`; новое поле `confirmGemini` (по умолчанию `true`) спрашивает подтверждение DSH. `readOnly`/`confirmMutations` по-прежнему отвечают только за изменения данных Google. Добавлены таймаут `geminiTimeoutMs` (120000), лимит `geminiMaxOutputTokens` (2048) и редактирование временных 429/5xx.
- **Проверки:** новый `checks/gemini.flow.mjs` (и `npm run check:gemini`) покрывает оба провайдера на заглушке: URL, заголовки, модели, генерацию/JSON-схему, `countTokens`, embeddings, валидацию, подтверждения, read-only, отдельный OAuth, `forget` и сокрытие ключа. CI запускает Gemini и ecosystem потоки.
- **Документация:** новый [docs/GEMINI.md](docs/GEMINI.md), обновлены README, README.zh, локали en/ru/zh, конфигурация, FAQ и ограничения. Счётчики: 74 инструмента (71 Google API + 3 Integration Manager), 24 навыка, 38 официальных Google Agent Skills.
- **Ограничения 0.11.0:** только нестриминговый `generateContent` (первый candidate), без Files API, кеша, tuning, function calling, Imagen/Veo и Live API. Живые платные запросы требуют API-ключ или проект Vertex с включённым API и биллингом; автоматическая проверка выполняется на заглушках.
## [0.10.1] — 2026-12-16

### Исправление документации: автопереподключение Workspace MCP

- Зафиксировано фактическое исправление Gmail, Drive и Calendar MCP: для всех трёх grants получены refresh-токены отдельным offline-согласием (`access_type=offline`, `prompt=consent`, PKCE, `resource`). DSH сам обновляет истёкший access-токен при первом вызове — проверено принудительным обнулением срока, естественным истечением через час и полной перезагрузкой `mcp-manager`.
- Документация OAUTH, MCP, STATUS и INSTALL исправлена: штатный OAuth-вход DSH не передаёт Google `access_type=offline`; объяснены сохранение `grant.clientKey`, независимость обновления от случайного порта DSH Desktop (50362 → 50515) и срок refresh-токена у Testing-приложений. Версия 0.10.1 синхронизирована в метаданных, README, документации и проверках.
- Это документационный патч: код инструментов, схемы и OAuth-логика плагина относительно 0.10.0 не менялись.

## [0.10.0] — 2026-12-16

### Локализация, полное описание и каталог

- Добавлен упрощённый китайский: `locale/zh.json` (название и описание для Plugin Manager) и `README.zh.md`; в `locale/en.json` и `locale/ru.json` обновлены название и описание. Поддерживаются локали `en`, `ru`, `zh`.
- Метаданные пакета, бандла и локалей синхронизированы с фактическим набором: 69 инструментов (66 Google API + 3 Google Integration Manager), 24 навыка в каталоге DSH (19 сценариев/ролей + 5 router-навыков), 38 официальных Google Agent Skills, MCP для Firebase, Analytics, Ads и Workspace (Gmail, Drive, Calendar — read-only, on-demand), защита readOnly/confirmMutations/auditLog и профили аккаунтов.
- README дополнен полным перечнем инструментов и навыков, менеджером, разделами локализации, MCP и всеми полями конфигурации. Обновлены версии в INSTALL, UPDATE, STATUS, AUDIT, OAUTH и MCP; исправлена ссылка на `lib/integrations.manifest.js`.
- Smoke-проверки теперь проверяют версию 0.10.0, три локали, китайский README и счётчики 69/24. Нативные инструменты и OAuth-логика не менялись.

## [0.9.0] — 2026-12-16

### Google Ecosystem полностью внутри dsh-google-workspace

- Отдельный dsh-google-integrations не используется: его возможности перенесены в этот плагин.
- Google Integration Manager: `google_integrations_status`, `google_integrations_registry`, `google_integrations_skill` (ленивое чтение официальных инструкций).
- Реестр 38 официальных навыков: Google Cloud 17, Firebase 15, Google Ads API 3, Google Analytics 2, gwscli 1; 5 router-скиллов (всего 24 навыка в каталоге DSH).
- MCP-строки бандла: Firebase MCP и Google Analytics MCP (stdio, `toolLoading: on-demand`); пресеты Ads MCP и Workspace MCP описаны.
- Безопасность: `readOnly`, `confirmMutations` (DSH approvals, по умолчанию включено), журнал `auditLog` JSONL; классификация Workspace и MCP-инструментов Google.
- Профили Google-аккаунтов: поле `profile` и отдельные credential-записи/файлы грантов.
- Документация Google Ecosystem в docs/ и THIRD_PARTY_NOTICES.md; проверки smoke/api/expanded/ecosystem/oauth.

## [0.8.0] — 2026-12-16

### Добавлено

- Поле `profile` в настройках: отдельные записи credentials `dsh-google-workspace/<profile>` и отдельный файл гранта для каждого Google-аккаунта (`default` или имя профиля). `gws_auth` возвращает профиль.
- Тесты и API-потоки проходят без изменений; номер версии 0.8.0.

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/),
версии — [Semantic Versioning](https://semver.org/lang/ru/).

## [0.7.4] — 2026-12-16

### Исправлено

- Регистрация 19 скиллов-сценариев и ролей: плагин теперь объявляет `inject = ['tools', 'skills']` и регистрирует скиллы напрямую через `ctx.skills.register`, как `dsh-remotion`. Прежний вариант с `ctx.inject(['skills'], …)` в работающем DSH не регистрировал скиллы, поэтому в каталоге они не появлялись даже после перезапуска.

## [0.7.3] — 2026-12-16

### Исправлено

- `contacts_list` обращается к правильному адресу People API — `/v1/people/me/connections` (прежний путь `/v1/me/connections` возвращал 404). Проверено на реальном аккаунте после обновления.
- Подсказка при 403 по-прежнему указывает включить нужный API в Google Cloud; для новых сервисов нужны Slides API, Forms API, Google Chat API и Google Meet API.

## [0.7.2] — 2026-12-16

### Исправлено

- Функционально совпадает с 0.7.1. Версия выпущена, чтобы тег `latest` в npm указывал на исправленную сборку: 0.7.0 была опубликована по ошибке (позже 0.7.1) и содержит устаревшее служебное выражение в `lib/google.js`. Используйте 0.7.2 или 0.7.1.

## [0.7.1] — 2026-12-16

Версия объединяет утверждённые этапы 0.4.0–0.7.0. Инструментов стало **66** (было 27), добавлены **19 скиллов** — 15 сценариев и 4 роли. Версия 0.7.1 — исправление: последнее служебное выражение проверки регулярного выражения в `lib/google.js` заменено на `.match`; поведение не изменилось.

### Добавлено

- **Gmail — полный цикл:** `gmail_thread` (вся переписка), `gmail_reply` (ответ и reply-all в цепочке), `gmail_forward` (с исходным текстом и вложениями), `gmail_draft` (создать, список, отправить, удалить), `gmail_modify` (ярлыки, архив, прочитано, звезда, корзина, удаление), `gmail_attachment` (скачать вложение). `gmail_send` получил скрытую копию и вложения до 24 МБ; `gmail_read` — получателей, Message-ID и список вложений; `gmail_labels` — создание, переименование и удаление; `gmail_search` — пагинацию до 100 писем.
- **Календарь:** `calendar_list`, `calendar_update` (перенос, участники, ответ на приглашение, повторяемость RRULE, напоминания), `calendar_delete`, `calendar_freebusy`. `calendar_events` умеет выбирать календарь, собирать события всех календарей (`calendarId=all`), показывает участников, ссылку Meet и продолжение выдачи; `calendar_create_event` — участников, повторяемость, напоминания и ссылку Google Meet.
- **Задачи:** `tasks_update`, `tasks_delete`, `tasks_move` (в другой список, под родителя или после соседа), `tasks_clear`; `tasks_lists` — создание, переименование и удаление списков; `tasks_list` — заметки, сроки и продолжение выдачи.
- **Диск:** `gdrive_list`, `gdrive_create_folder`, `gdrive_move`, `gdrive_copy`, `gdrive_trash`, `gdrive_share` (права доступа для user/group/domain/anyone), `gdrive_comments` (список, добавление, ответ). `gdrive_search` ищет любые типы файлов, по содержимому и папке, с владельцами, размером и пагинацией; `drive_upload` конвертирует в Docs/Sheets/Slides; `drive_download` экспортирует Slides и другие форматы.
- **Таблицы:** `gsheet_sheets` (добавить, переименовать, удалить, копировать лист), `gsheet_format` (шрифт, цвета, выравнивание, перенос, числовой формат, ширины, закрепление), `gsheet_rows` (вставка и удаление строк/столбцов).
- **Документы:** `gdoc_insert` — форматированная вставка заголовков, списков, жирного и курсива; `gdoc_read` получил `format=markdown` — структуру с заголовками и списками.
- **Новые сервисы:** Google Slides (`gslides_read`, `gslides_create`, `gslides_add_slide`, `gslides_replace_text`), Google Forms (`gforms_get`, `gforms_responses`), Google Chat (`gchat_spaces`, `gchat_messages`, `gchat_send`), Google Meet (`gmeet_create_space`, `gmeet_records`), Контакты (`contacts_list`, `contacts_save`, `contacts_groups`).
- **Скиллы:** 15 сценариев (`gws-mail-triage`, `gws-email-to-task`, `gws-reply-from-doc`, `gws-weekly-digest`, `gws-meeting-prep`, `gws-find-free-time`, `gws-save-attachments`, `gws-share-doc`, `gws-expense-tracker`, `gws-events-from-sheet`, `gws-compare-sheets`, `gws-sheet-to-csv`, `gws-report-from-sheet`, `gws-overdue-tasks`, `gws-postmortem`) и 4 роли (`gws-persona-executive-assistant`, `gws-persona-project-manager`, `gws-persona-team-lead`, `gws-persona-sales-ops`). Регистрируются в сервисе skills DSH.
- **Сквозное:** повторы запросов при 429/5xx с паузой, пагинация и смещения для Gmail, Диска, Календаря, Задач, GA4 (`offset`) и Search Console (`startRow`), общие помощники в `lib/helpers.js`, инструменты разнесены по `lib/services/*.js`.
- **Проверки:** новый набор `checks/expanded.flow.mjs` (новые инструменты и 19 скиллов на заглушке Google API); в smoke добавлены Markdown-чтение и регистрация скиллов. Все проверки проходят на Node 20 и 22.

### Изменено

- Заголовок плагина в RU/EN и описания обновлены: 66 инструментов, 19 скиллов-сценариев, все сервисы, вложения до 24 МБ, Chat и Meet только для Google Workspace. README переписан по сервисам, добавлен раздел о скиллах и ролях, обновлены разрешения, ограничения и разработка.
- Набор разрешений расширен: `gmail.modify` (вместо `gmail.readonly`), `contacts` (вместо `contacts.readonly`), добавлены `presentations`, `forms.body.readonly`, `forms.responses.readonly`, `chat.spaces.readonly`, `chat.messages`, `chat.messages.create`, `meetings.space.created`, `meetings.space.readonly`. После обновления нужно один раз выполнить `gws_auth action=forget` и `action=start`; `gws_auth status` показывает недостающие разрешения.
- `gdrive_search` теперь ищет файлы всех типов, а не только Docs и Sheets; `calendar_events` по умолчанию, как и раньше, показывает основной календарь.
- `drive_download` проверяет допустимость формата для типа файла; `tasks_list` возвращает `nextPageToken`, `ga4_report` — `limit`, `offset` и общее число строк.

### Ограничения

- Не добавлены: Google Keep, Classroom, Admin SDK Reports, Apps Script, Model Armor, Workspace Events/watch, Google Cloud CLI/IAM; формы только читаются, фильтры и автоответ Gmail не поддерживаются. Подробнее — в README.

## [0.3.2] — 2026-12-15

### Изменено

- Описание плагина переписано: заголовок и описание в локалях RU/EN, README и npm-описание
  теперь говорят одно и то же — 27 инструментов, что входит, как войти и что запрашивается.
- README: два раздела установки объединены в «Установка» и «Настройка», лишний раздел удалён.
- Удалена отдельная страница-описание с иллюстрацией (`docs/`), поле `detail` в локалях больше
  не задаётся; из `files` убрана `docs`. Описание в настройках и README полностью заменяют её.
## [0.3.1] — 2026-12-15

### Изменено

- Служебный каталог проверок переименован в `checks/`, команды запуска — `npm run check`,
  `npm run check:smoke`, `npm run check:api`, `npm run check:oauth`; README, CHANGELOG,
  шаблоны GitHub и CI обновлены под новые имена.
- Из комментариев в исходниках убраны лишние формулировки. Поведение инструментов не изменилось.

## [0.3.0] — 2026-12-14

### Добавлено

- **Google Analytics 4**: `ga4_properties` (аккаунты и свойства из Analytics Admin API) и
  `ga4_report` (Analytics Data API: `runReport` и `runRealtimeReport` с метриками, разрезами,
  периодом, сортировкой и лимитом строк).
- **Google Search Console**: `gsc_sites` (подтверждённые сайты и уровень доступа) и
  `gsc_query` (клики, показы, CTR, позиция в разрезах query/page/country/device/date).
- Новые разрешения: `analytics.readonly` и `webmasters.readonly` — только чтение.
- Всего инструментов: **27**.

### Обновлено

- README, локали и экран настроек перечисляют новые API, которые нужно включить в Google Cloud:
  Analytics Admin API, Analytics Data API и Search Console API.
- При смене набора разрешений `gws_auth status` показывает недостающие, а ошибка 403
  подсказывает выполнить `forget` + `start`.

## [0.2.2] — 2026-12-05

Текущая версия в npm (`latest`). Содержимое то же, что 0.2.1; версия поднята из-за задержки
распространения тарбола при staged-публикации (файл появился позже, чем метаданные).

## [0.2.1] — 2026-12-05

### Добавлено

- GitHub Actions: проверки на Node 20 и 22 при каждом push и pull request.
- Шаблоны issue (ошибка, идея) и pull request с чек-листом «нет секретов в диффе».
- Раздел «Разработка» в README, бейджи CI/лицензии/Node.

## [0.2.0] — 2026-12-05

Первая публичная версия.

### Добавлено

- 23 инструмента для агента: `gws_auth`, `gdrive_search`, `gdoc_read/append/replace/create`,
  `gsheet_read/write/append/create`, `gmail_search/read/send/labels`,
  `calendar_events/create_event`, `tasks_lists/list/add/complete`,
  `contacts_search`, `drive_upload/download`.
- Собственный OAuth-вход внутри плагина: loopback-редирект + PKCE, без MCP-сервера.
- Refresh-токен хранится записью credentials (fallback — файл `0600`), access-токен обновляется сам.
- `gws_auth status` показывает аккаунт и недостающие разрешения.
- Настройка через «Настройки → Плагины»: `clientId`, `clientSecret`, `clientFile`, `port`,
  `maxChars`, `timeoutMs`, `authWaitMin`.
- Проверки: 15 смоук-проверок, поток OAuth и все 23 инструмента на заглушке Google API.

### Исправлено

- `gdoc_append` приклеивал текст к последней строке документа — теперь вставка идёт новым абзацем.
- Канонические значения инструментов больше не содержат `undefined`-полей (реестр DSH
  отклонял такие результаты как «value is not lossless JSON»).
- Понятные подсказки на 401/403/insufficient scope, 404 и таймаут.