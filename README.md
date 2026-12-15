# dsh-google-workspace

[![npm version](https://img.shields.io/npm/v/dsh-google-workspace.svg)](https://www.npmjs.com/package/dsh-google-workspace)
[![checks](https://github.com/mahmadali91/dsh-google-workspace/actions/workflows/ci.yml/badge.svg)](https://github.com/mahmadali91/dsh-google-workspace/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)

Google Workspace для DeepSeek Harness: Документы, Таблицы, Диск, Gmail, Календарь, Задачи, Контакты, а также отчёты Google Analytics 4 и данные Google Search Console — из обычного диалога с агентом.

Работает от имени вашего аккаунта Google: один раз входите через OAuth, дальше агент читает и правит файлы без вашего участия. Refresh-токен хранится как запись credentials (а если сервис недоступен — в файле с правами 0600), в конфигурацию он не попадает.

## Установка

Из npm — одна команда:

```sh
dsh plugin add dsh-google-workspace
```

Или через интерфейс: **Plugins → Add plugin** → вставить
`dsh-google-workspace` (npm) либо ссылку на репозиторий
`https://github.com/mahmadali91/dsh-google-workspace`.

Плагин ставится в профиль DSH как обычный бандл. После установки заполните
`clientId`/`clientSecret` (см. ниже) и перезапустите DSH — инструменты появятся
в новой сессии.

Плагин неофициальный: не связан с Google и не входит в поставку DeepSeek Harness.
Лицензия — [MIT](LICENSE).

## Что нужно подготовить

Плагину нужен собственный OAuth-клиент Google — без него Google не пустит приложение к вашим файлам:

1. Откройте [Personal mode onboarding](https://console.cloud.google.com/auth/overview/personal) в Google Cloud Console (кнопка создаёт проект и OAuth-клиент для личного использования).
2. Тип приложения — **Desktop app**. С типом «Web application» вход упадёт с `redirect_uri_mismatch`: плагин слушает loopback-адрес.
3. В том же проекте включите нужные API: **Google Docs API**, **Google Sheets API**,
   **Google Drive API**, **Gmail API**, **Google Calendar API**, **Google Tasks API**,
   **People API** (контакты), **Analytics Admin API**, **Analytics Data API**
   и **Search Console API**.
4. Скопируйте `client_id` и `client_secret`.

## Установка

1. **Plugins → Add plugin** и укажите папку этого пакета — ту, где лежит `package.json`
   (например `~/Downloads/dsh-google-workspace`).
2. Впишите ключи: **Настройки → Плагины → Google Документы и таблицы** и заполните
   `clientId` и `clientSecret`. Поля редактируются без перезапуска.
   Альтернативы: `config` в `~/.dsh/profiles/<профиль>/cordis.patch.yml`
   (для этой сборки профиль называется `desktop`, то есть
   `~/.dsh/profiles/desktop/cordis.patch.yml`) либо переменные окружения
   `DSH_GOOGLE_CLIENT_ID` и `DSH_GOOGLE_CLIENT_SECRET`.
3. Запустите вход: попросите агента выполнить `gws_auth` с `action=start` и откройте
   полученную ссылку. В браузере появится экран «Google не проверил это приложение» —
   **Дополнительно → Перейти к … (небезопасно)**. Это ожидаемо для личного OAuth-клиента.
4. После «Доступ выдан: <почта>» вернитесь в DSH и попросите проверить вход
   (`gws_auth` с `action=status`).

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

> Найди мой документ «Квартальный отчёт», прочитай его и допиши в конец строку «Обновлено 5 декабря».

Или для таблицы:

> В таблице «Бюджет» добавь строку: декабрь, 120000, план.

## Инструменты

| Инструмент | Что делает |
|---|---|
| `gws_auth` | `start` — ссылка согласия Google, `status` — под каким аккаунтом вход, `forget` — удалить доступ |
| `gdrive_search` | Поиск документов и таблиц по названию: id, ссылки, дата изменения |
| `gdoc_read` | Текст документа: абзацы, таблицы построчно, картинки как `[изображение]` |
| `gdoc_append` | Дописать текст в конец документа отдельным абзацем |
| `gdoc_replace` | Заменить все вхождения текста (удобно для шаблонов) |
| `gdoc_create` | Создать документ, при желании сразу с текстом |
| `gsheet_read` | Список листов с размерами или значения диапазона |
| `gsheet_write` | Записать значения, начиная с левого верхнего угла диапазона |
| `gsheet_append` | Добавить строки после последней заполненной |
| `gsheet_create` | Создать таблицу, при желании с листами |
| `ga4_properties` | Аккаунты и свойства GA4 с id `properties/...` |
| `ga4_report` | Отчёт GA4: метрики и разрезы за период или в реальном времени |
| `gsc_sites` | Сайты, подтверждённые в Search Console, с уровнем доступа |
| `gsc_query` | Клики, показы, CTR и позиции из Search Console по запросам, страницам, странам, устройствам, датам |
| `gmail_search` | Поиск писем запросом Gmail (`from:`, `subject:`, `newer_than:7d`, `is:unread`) |
| `gmail_read` | Письмо целиком: отправитель, тема, дата, текст (HTML → текст) |
| `gmail_send` | Отправить письмо от вашего имени (вложения не поддерживаются) |
| `gmail_labels` | Ярлыки Gmail для запросов `label:` |
| `calendar_events` | События календаря за период или по запросу |
| `calendar_create_event` | Создать событие: со временем или на весь день |
| `tasks_lists` / `tasks_list` | Списки задач и задачи в них |
| `tasks_add` / `tasks_complete` | Добавить задачу и закрыть её |
| `contacts_search` | Поиск контактов: почта и телефоны |
| `drive_upload` | Загрузить локальный файл в Google Диск |
| `drive_download` | Скачать файл; документы и таблицы — в docx/xlsx/pdf/csv |

Все инструменты принимают `fileId` как id, так и обычную ссылку из браузера.

## Конфигурация

| Поле | По умолчанию | Смысл |
|---|---|---|
| `clientId` / `clientSecret` | env `DSH_GOOGLE_CLIENT_ID` / `DSH_GOOGLE_CLIENT_SECRET` | OAuth-клиент Google |
| `clientFile` | — | JSON-ключ клиента из Google Cloud вместо пары полей |
| `port` | `53682` | Начальный loopback-порт для входа (10 попыток) |
| `scopes` | Docs + Sheets + Drive + e-mail | Запрашиваемые разрешения |
| `tokenFile` | `~/.dsh/google-workspace/grant.json` | Файл доступа, если сервис credentials недоступен |
| `maxChars` | `20000` | Предел текста в `gdoc_read` |
| `timeoutMs` | `30000` | Таймаут одного запроса к Google |
| `authWaitMin` | `15` | Сколько минут действует ссылка входа |

Если изменили `scopes`, старый доступ останется со старыми правами: выполните
`gws_auth` с `action=forget`, затем `action=start`.

## Разрешения и данные

- Запрашиваются: документы Docs, таблицы Sheets, **полный доступ к Google Диску** (поиск по названию,
  загрузка и скачивание файлов), **чтение и отправка почты Gmail**, полный доступ к календарю,
  задачи, чтение контактов, **чтение Google Analytics 4** (`analytics.readonly`) и
  **чтение Google Search Console** (`webmasters.readonly`), плюс e-mail аккаунта.
- GA4 и Search Console доступны **только на чтение**: плагин не меняет настройки свойств,
  не создаёт цели и не правит карты сайта.
- `gmail_send` отправляет письмо сразу и без отмены: агент должен показать адресата, тему и текст до вызова.
- Плагин не хранит копии документов: каждый инструмент делает запрос к Google API в момент вызова.
- `gdoc_replace` и `gsheet_write` меняют данные сразу; откат возможен только через историю
  версий Google. Поэтому агент должен сначала сверить id или ссылку с нужным файлом.
- Отзыв доступа: `gws_auth` с `action=forget` и/или страница
  [разрешений Google](https://myaccount.google.com/permissions).
- Пока OAuth-клиент не опубликован (обычное состояние личного проекта), Google
  выдаёт refresh-токен примерно на 7 дней. Когда доступ перестал работать, повторите
  вход: `gws_auth` с `action=forget`, затем `action=start`.

## Если что-то не работает

| Симптом | Что делать |
|---|---|
| «OAuth-клиент Google ещё не задан» | Заполните `clientId`/`clientSecret` в настройках плагина |
| `redirect_uri_mismatch` на странице Google | OAuth-клиент создан как «Web application» — нужен «Desktop app» |
| «Google не проверил это приложение» | Дополнительно → Перейти к … (небезопасно) |
| 403 при чтении или записи | Не включён нужный API в проекте или файл не расшарен этому аккаунту |
| 404 | Неверный id, чужой файл или это таблица, а документ ждут как документ — найдите файл через `gdrive_search` |
| `invalid_grant` / доступ перестал работать | `gws_auth action=forget`, затем `action=start` |
| «Не удалось занять loopback-порт» | Укажите свободный `port` в настройках |
| После согласия страница не открылась | DSH должен быть запущен, ссылку нельзя открывать с телефона: редирект идёт на 127.0.0.1 |

## Разработка

```sh
npm run check       # все проверки: смоук, API-поток, OAuth-поток
npm run check:api   # только инструменты на заглушке Google API
```

- Зависимостей нет: только стандартная библиотека Node (>= 20).
- `lib/tools.js` — описания инструментов, `lib/google.js` — REST-эндпоинты,
  `lib/oauth.js` — вход и refresh, `lib/store.js` — хранение доступа.
- Новый инструмент = функция в `lib/google.js` + определение в `lib/tools.js` +
  строка в наборе проверок `checks/api.flow.mjs`; схемы параметров проверяет отдельная
  проверка на поддерживаемое подмножество JSON Schema.
- CI (GitHub Actions) гоняет все три набора на Node 20 и 22 при каждом push и pull request,
  поэтому чужие изменения в OAuth-потоке не пройдут молча.

## Скриншоты

Реальный скриншот диалога содержал бы ваши письма и таблицы, поэтому в репозитории только
схема работы — [docs/preview.svg](docs/preview.svg). Обезличенные скриншоты приветствуются
в pull request.

## Ограничения

- Вход запускается инструментом `gws_auth`, отдельной кнопки в интерфейсе нет.
- Правки только текстовые: стили, вставка изображений и форматирование не поддерживаются.
- `gdoc_read` не читает колонтитулы, сноски, комментарии и вкладки; изображения видны как `[изображение]`.
- Вложения в письмах не читаются и не отправляются; стили и картинки в Docs не поддерживаются.
- Slides, Forms, Keep и Google Photos в эту версию не входят.
- В GA4 доступны отчёты (`runReport`, `runRealtimeReport`) и список аккаунтов; изменение
  свойств, аудиторий и целей не поддерживается. В Search Console — список сайтов и
  `searchAnalytics/query`; карты сайта, индексирование и запросы на переобход не поддерживаются.
- Ссылка входа живёт на 127.0.0.1, поэтому открывать её нужно на той же машине.
