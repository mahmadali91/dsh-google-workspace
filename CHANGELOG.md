# Changelog

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/),
версии — [Semantic Versioning](https://semver.org/lang/ru/).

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
