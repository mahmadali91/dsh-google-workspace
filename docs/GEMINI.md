# Gemini внутри dsh-google-workspace

В плагине **два пути доступа к Gemini** и одни и те же пять инструментов. Отдельный плагин ставить не нужно; всё входит в `dsh-google-workspace` 0.12.1+.

| | Gemini Developer API | Vertex AI |
|---|---|---|
| Кто оплачивает / квота | Google AI Studio / проект ключа | проект Google Cloud |
| Авторизация | API-ключ, сохранённый формой `gemini_auth action=setup` в DSH credentials; также `GEMINI_API_KEY` / `GOOGLE_API_KEY` | OAuth, отдельный грант `cloud-platform`, тот же Desktop OAuth-клиент, что у плагина |
| Настройки | `gemini_auth action=setup` — локальная форма с ключом | `gemini_auth action=setup` — проект и регион (`global` по умолчанию); также `vertexProject` / `vertexLocation` |
| Вход | не нужен | `gemini_auth action=start` → открыть ссылку → подтвердить → `action=status` |
| Значение по умолчанию | если ключ задан, `provider=auto` выбирает Developer API | если ключа нет, но проект задан — Vertex AI |
| Явный выбор | `provider: "developer"` | `provider: "vertex"` |

Провайдера можно переключать для каждого вызова: можно держать настроенными оба и сравнивать ответы.

## 1. Gemini Developer API по API-ключу

1. В чате попросите агента выполнить `gemini_auth action=setup`. Он вернёт ссылку на **локальную страницу плагина** (`http://127.0.0.1:<порт>/setup?state=…`) и откроет её. В DSH Desktop 0.3.0-rc.4 поля `Config` нашего плагина в карточке плагина не отрисовываются, поэтому форма `action=setup` — основной и самый простой путь.
2. На странице нажмите **«Открыть Google AI Studio → API keys»** (прямая ссылка: https://aistudio.google.com/apikey), войдите в Google и нажмите **Create API key**. Если нужно, создайте новый проект. Скопируйте ключ.
3. Вернитесь на локальную страницу, вставьте ключ в поле **API-ключ Gemini Developer API** и нажмите **«Сохранить настройки Gemini»**. Поле ID проекта можно оставить пустым.
4. Ключ сохраняется в DSH credentials `dsh-google-workspace/gemini` и применяется сразу, без перезапуска. Страница его больше не показывает и не возвращает в ответе.
5. Выберите модель (необязательно): `geminiModel`, по умолчанию `gemini-3.5-flash-lite`; её можно переопределить аргументом `model` у `gemini_generate`/`gemini_embed`. Старая `gemini-2.5-flash` может быть недоступна новым ключам (Google отвечает 404 «no longer available to new users»). Актуальные для вашего ключа id покажет `gemini_models`.
6. Проверьте: `gemini_auth action=status` → `gemini_models` → `gemini_generate`.

Альтернатива для опытных: переменная окружения `GEMINI_API_KEY` или `GOOGLE_API_KEY` (нужен перезапуск DSH). Не вставляйте ключ в чат, в `cordis.patch.yml` или в Git. Если страница настройки осталась открытой, её сервер автоматически закрывается через `authWaitMin` минут или после сохранения.

Ключ передаётся только в заголовке `x-goog-api-key` к `generativelanguage.googleapis.com`. Плагин не пишет ключ в журнал, сообщения об ошибках очищаются от него. В `auditLog` попадает усечённый аргумент запроса (до 240 символов), как и у остальных инструментов.

## 2. Vertex AI по OAuth

1. В проекте Google Cloud включите **Vertex AI API** (`aiplatform.googleapis.com`) и биллинг. Аккаунту нужна роль `roles/aiplatform.user` (или шире).
2. Повторно выполните `gemini_auth action=setup` (или откройте ту же форму, пока она активна): поле API-ключа оставьте пустым, чтобы не менять сохранённый ключ, укажите **ID проекта** Google Cloud и при необходимости регион (`global` по умолчанию или `us-central1`). Нажмите «Сохранить». В проект можно также передать `GOOGLE_CLOUD_PROJECT` / `vertexProject` через окружение. Модель по умолчанию — `geminiModel`, embeddings — `geminiEmbedModel`.
3. Выполните `gemini_auth action=status`: убедитесь, что проект и регион видны.
4. Выполните `gemini_auth action=start`, откройте полученную ссылку, выберите аккаунт и подтвердите доступ. Если Google показывает предупреждение о непроверенном личном OAuth-приложении: **Дополнительно → Перейти к приложению**.
5. Вернитесь в DSH и проверьте `gemini_auth action=status`: должно быть `authorized: true`, `verified: true`. Затем `gemini_models` с `provider: "vertex"`.

Что важно знать про согласие:

- Запрашиваются только `https://www.googleapis.com/auth/cloud-platform`, `openid` и e-mail. Vertex-грант **отдельный**: credentials `dsh-google-workspace/vertex` (для профиля `work` — `dsh-google-workspace/work-vertex`), fallback-файл `grant.vertex.json` с правами 0600.
- OAuth-ссылка Vertex не включает `include_granted_scopes`, поэтому не наследует и не расширяет разрешения Workspace. Токен Workspace остаётся прежним; `gws_auth` не трогает Vertex-грант.
- `gemini_auth action=forget` удаляет **только Vertex-грант**. API-ключ Developer API хранится отдельно в credentials `dsh-google-workspace/gemini` и при этом не меняется. Автоматического удаления ключа в 0.12.0 нет — его можно удалить из записи credentials вручную или переопределить новым ключом через `action=setup`.
- Для биллинга и прав Vertex используется проект `vertexProject`. Ваш OAuth-клиент может быть создан в этом же или другом проекте; если Google требует квотный проект, добавьте его в настройки OAuth-проекта.
- Время жизни refresh-токена может ограничиваться политикой OAuth-приложения. При `invalid_grant` выполните `gemini_auth action=forget`, затем `action=start`.
- При `403` проверьте включённый API, биллинг, роль и доступность модели в выбранном регионе. При `429` — квоты и частоту запросов в Console.

## Инструменты

Все принимают `provider?: "developer" | "vertex"` (необязательный). Без него: Developer API, если задан ключ; иначе Vertex AI, если задан проект; иначе понятная ошибка настройки.

| Инструмент | Назначение | Основные параметры |
|---|---|---|
| `gemini_auth` | Локальная форма настройки, статус обоих путей, OAuth Vertex, забыть грант Vertex | `action`: `setup`, `status`, `start` или `forget` |
| `gemini_models` | Список моделей Gemini у выбранного провайдера | `provider? , pageSize? (1–100), pageToken?` |
| `gemini_generate` | Текстовый / JSON-ответ, `generateContent` | `prompt` или `contents`, `system?`, `model?`, `temperature?` (0–2), `maxOutputTokens?` (1–65536), `jsonSchema?` |
| `gemini_count_tokens` | Оценка входных токенов до генерации | `prompt` или `contents`, `model?` |
| `gemini_embed` | Векторы embeddings | `text` или `texts` (1–8), `taskType?`, `title?`, `dimensions?` (1–3072, по умолчанию 768), `autoTruncate?`, `model?` |

### gemini_generate

Упрощённый вызов:

```json
{
  "prompt": "Кратко объясни, что такое OAuth PKCE",
  "system": "Отвечай по-русски, структурированно",
  "temperature": 0.2,
  "maxOutputTokens": 1024
}
```

Полный `contents` нужен для истории диалога или мультимодальных частей:

```json
{
  "contents": [
    { "role": "user", "parts": [
      { "text": "Что на изображении?" },
      { "inlineData": { "mimeType": "image/png", "data": "<base64>" } }
    ] }
  ],
  "jsonSchema": {
    "type": "object",
    "properties": { "answer": { "type": "string" } },
    "required": ["answer"]
  }
}
```

`jsonSchema` — обычная JSON Schema; плагин включает `responseMimeType: "application/json"` и передаёт `responseJsonSchema`. Ответ возвращается в `text`, а если разобран — ещё и в `json`; ошибка разбора — в `jsonParseError`. При `finishReason: "MAX_TOKENS"` увеличьте `maxOutputTokens`. `thought`-части не попадают в итоговый текст, но учитываются в `usage`. При блокировке виден `blockReason`.

Учитывайте лимиты модели и тарифа: значение по умолчанию `maxOutputTokens` — `geminiMaxOutputTokens` (2048), таймаут — `geminiTimeoutMs` (120000 мс). Для ответов с длинными рассуждениями может понадобиться больше токенов и времени.

### gemini_count_tokens

Возвращает `totalTokens` для `prompt` или `contents`; у некоторых провайдеров может быть `cachedContentTokenCount`. Не заменяет фактический биллинг, но помогает не отправить слишком большой запрос.

### gemini_embed

- Developer API: один POST `:batchEmbedContents`, в каждом элементе `model`, `content` и `embedContentConfig` (`taskType`, `title`, `outputDimensionality`, `autoTruncate`).
- Vertex AI: `gemini-embedding-001:predict` по одному тексту в `instances` на запрос, потому что эта модель принимает один вход за вызов. Плагин проходит по `texts` последовательно; порядок `embeddings[].index` совпадает с порядком входа.
- Для поиска обычно `text` запроса — с `taskType: "RETRIEVAL_QUERY"`, документы — с `RETRIEVAL_DOCUMENT` (заголовок в `title`); для сходства — `SEMANTIC_SIMILARITY`. Другие значения: `CLASSIFICATION`, `CLUSTERING`, `QUESTION_ANSWERING`, `FACT_VERIFICATION`, `CODE_RETRIEVAL_QUERY`.
- Размерность по умолчанию — 768 (до 3072), чтобы не раздувать ответ. Возвращаются массивы чисел `embeddings[].values`.

## Стоимость, подтверждения и безопасность

- `gemini_generate` и `gemini_embed` расходуют квоту/деньги. `confirmGemini` (по умолчанию `true`) включает DSH-подтверждение для каждого такого вызова. `confirmGemini: false` отключает его для вашего профиля.
- `readOnly` и `confirmMutations` управляют изменениями данных Google. Они не являются финансовым лимитом Gemini: `gemini_generate`/`gemini_embed` не меняют данные Google, а платные вызовы регулируются `confirmGemini`.
- В `auditLog` записываются `tool`, `mutating: false`, `billable: true` для генерации/embeddings, усечённые аргументы и `isError`. Полные ответы и API-ключ в журнал не пишутся.
- Не отправляйте в Gemini секреты, пароли и токены, если не готовы к тому, что усечённый текст запроса попадёт в `auditLog` и история DSH.
- API-ключ и Vertex-токены не хардкодятся в коде. Ключ вводится на локальной странице `gemini_auth action=setup` (только `127.0.0.1`, случайный state, CSP, ключ не возвращается в HTML) и хранится в DSH credentials `dsh-google-workspace/gemini`; альтернатива — окружение. URL-параметр `?key=` не используется. Ошибки не содержат ключ/заголовок Authorization. Локальная форма принимает только валидированные значение ключа, ID проекта и региона; тело ограничено 32 КБ.
- `gemini_models` не списывает средства за генерацию, но проверяет ключ/грант реальным запросом к провайдеру.
- Сетевые вызовы идут только на `generativelanguage.googleapis.com` (Developer) или `{location}-aiplatform.googleapis.com` / `aiplatform.googleapis.com` для `global` (Vertex), плюс стандартные OAuth-хосты Google.

## Проверка без реальных ключей

```sh
npm run check:gemini
npm run check:gemini-setup
```

`checks/gemini.setup.mjs` поднимает настоящий loopback-сервер локальной формы и проверяет: ссылку со случайным state, CSP/no-store, отказ чужому state, ошибки валидации ключа и проекта, сохранение в credentials без возврата ключа в HTML, немедленное применение ключа и проекта без перезапуска, сохранение ключа при пустом поле во второй отправке, чтение сохранённого новым экземпляром сервиса и закрытие сервера после `dispose`.

`checks/gemini.flow.mjs` подменяет сеть и проверяет: авторизационные заголовки, оба URL-шаблона, списки моделей, Developer `generateContent` с системной инструкцией и JSON-схемой, Vertex multipart `contents`, `countTokens`, embeddings Developer и Vertex (по одному тексту), валидацию, подтверждения `confirmGemini`, read-only gate для Google-данных, отдельный OAuth-грант без `include_granted_scopes`, `forget`, повторное использование ссылки и редактирование ключа в ошибках.

Живые вызовы требуют вашего API-ключа или проекта Vertex с включённым API и биллингом. Без них проверка считается `unit/mocked`, а не подтверждением оплаченного доступа.

## Ограничения текущей версии

- Только `generateContent` без стриминга, первый candidate, без загрузки файлов через Files API, кеша контекста, tuning, function/tool calling и Live API.
- Нет отдельных инструментов для Imagen/Veo/Generative Speech. Их можно добавить позже через тот же `createGemini`-слой, если нужно.
- При очень больших embeddings ответ инструмента может быть объёмным; используйте меньшие `dimensions` или разбивайте `texts`.
- Схема `responseJsonSchema` зависит от возможностей конкретной модели/API; при ошибке 400 проверьте `gemini_models` и документацию модели или уберите `jsonSchema`.
