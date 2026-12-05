# Changelog

Формат — [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/),
версии — [Semantic Versioning](https://semver.org/lang/ru/).

## [0.2.2] — 2026-12-05

Текущая версия в npm (`latest`). Содержимое то же, что 0.2.1; версия поднята из-за задержки
распространения тарбола при staged-публикации (файл появился позже, чем метаданные).

## [0.2.1] — 2026-12-05

### Добавлено

- GitHub Actions: тесты на Node 20 и 22 при каждом push и pull request.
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
- Тесты: 15 смоук-проверок, поток OAuth и все 23 инструмента на заглушке Google API.

### Исправлено

- `gdoc_append` приклеивал текст к последней строке документа — теперь вставка идёт новым абзацем.
- Канонические значения инструментов больше не содержат `undefined`-полей (реестр DSH
  отклонял такие результаты как «value is not lossless JSON»).
- Понятные подсказки на 401/403/insufficient scope, 404 и таймаут.
