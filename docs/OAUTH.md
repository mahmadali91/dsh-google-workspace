# OAuth и разрешения

## dsh-google-workspace (нативный Workspace/GA4/GSC)

- OAuth 2.0 loopback + PKCE, собственный Desktop OAuth-клиент Google Cloud.
- `gws_auth action=start|status|forget`.
- Refresh-токен хранится как запись credentials DSH (`dsh-google-workspace/default`), fallback-файл 0600; в Git не попадает.
- Текущий набор: documents, spreadsheets, drive, gmail.modify, gmail.send, calendar, tasks, contacts, analytics.readonly, webmasters.readonly, presentations, forms.body.readonly, forms.responses.readonly, chat.spaces.readonly, chat.messages, chat.messages.create, meetings.space.created, meetings.space.readonly, userinfo.email (+ openid).
- При изменении набора прав: `gws_auth action=forget`, затем `action=start`; `status` покажет missingScopes.

## Gemini: Developer API и Vertex AI (внутри dsh-google-workspace 0.11+)

- **Developer API** не использует OAuth плагина. В 0.12.0 основной способ — `gemini_auth action=setup`: локальная страница на `127.0.0.1` со случайным state сохраняет ключ в credentials `dsh-google-workspace/gemini` и сразу применяет его. Альтернативы — `GEMINI_API_KEY` / `GOOGLE_API_KEY`, config. Ключ передаётся в заголовке `x-goog-api-key`, не пишется в auditLog, не возвращается в HTML формы и редактируется в ошибках.
- **Vertex AI** переиспользует тот же Desktop OAuth-клиент, но проходит отдельное согласие `gemini_auth action=start`. Запрашиваются только `cloud-platform`, `openid` и `userinfo.email`; ссылка Vertex не включает `include_granted_scopes` и не наследует права Workspace.
- Грант Vertex хранится отдельно: credentials `dsh-google-workspace/vertex` (для другого `profile` — `dsh-google-workspace/<profile>-vertex`), fallback `grant.vertex.json` с правами 0600.
- `gemini_auth action=forget` очищает только Vertex-грант; `gws_auth action=forget` — только Workspace. API-ключ хранится отдельно в credentials `dsh-google-workspace/gemini`; автоматического удаления ключа нет — переопределите его через `action=setup` или удалите запись/переменную окружения вручную.
- Vertex использует проекты `vertexProject` и регион `vertexLocation`; включите `aiplatform.googleapis.com`, биллинг и роль `roles/aiplatform.user`. Подробнее — [GEMINI.md](GEMINI.md).

## gwscli

Собственный OAuth-клиент, настраивается `gwscli auth setup --oauth_client_file=...`, затем `gwscli auth login`. Рекомендуемый первый вход — `--bundle=readonly`. Токены gwscli хранит в своём каталоге (`~/.gwscli`), отдельно от dsh-google-workspace.

## Firebase

`firebase login` (браузер) или ADC. Firebase MCP использует креды Firebase CLI. Не храните токены в Git и не передавайте их в промпт.

## Analytics MCP / Ads MCP (ADC)

```sh
gcloud auth application-default login \
  --client-id-file=<путь к Desktop OAuth client.json своего проекта> \
  --scopes=https://www.googleapis.com/auth/analytics.readonly,https://www.googleapis.com/auth/cloud-platform
```
**Важно:** без `--client-id-file` gcloud использует стандартный OAuth-клиент Google Cloud SDK; для `analytics.readonly` Google блокирует такой запрос экраном «Приложение заблокировано» (в логе gcloud: `scopes will be blocked soon for the default client ID`). Используйте собственный Desktop OAuth-клиент. В текущей установке ADC уже создан локально из нативного гранта dsh-google-workspace с `analytics.readonly` (файл 0600), поэтому повторный OAuth для Analytics MCP не нужен.

Для Ads замените scope на `https://www.googleapis.com/auth/adwords`, добавьте `cloud-platform`; учтите `GOOGLE_CLOUD_PROJECT` и `GOOGLE_ADS_DEVELOPER_TOKEN`.

## Workspace MCP

В текущей установке авторизованы три официальных remote-сервера: `google-gmail`, `google-drive`, `google-calendar`. Выданы только read-only scopes: `gmail.readonly`, `drive.readonly`, `calendar.readonly`. `mcp-manager` хранит их в `~/.dsh/profiles/desktop/cordis.patch.yml` с `toolLoading: on-demand`; секреты в конфиг не записываются.

**OAuth-клиент.** Использован Google Cloud проект personal-mode-app (`909260855324`), клиент типа Web application с флажком «Use this client for an AI-powered agent». Скачанный JSON лежит локально в `~/.dsh/google-workspace/workspace-mcp-client.json` с правами 0600 и в Git не попадает. DSH хранит гранты в `~/.dsh/.credentials.yaml` как записи `mcp-oauth-grant`; не копируйте их в config-файлы, логи или Git.

**Redirect URI и смена порта.** В Google Cloud зарегистрированы три URI вида `http://127.0.0.1:50362/mcp/oauth/callback/<hash>`, где `<hash> = SHA-256(credentialKey)`, по одному для `mcp-client/google-gmail`, `mcp-client/google-drive` и `mcp-client/google-calendar`. `50362` — порт, на котором выполнялось первоначальное согласие. DSH Desktop запускает web-сервер с `--port 0`, поэтому порт меняется при каждом перезапуске (на 16.12.2026 — `50515`). Уже выданный грант от порта не зависит: `mcp-client` хранит в нём `clientKey` старой client-записи и обновляет токен по ней, не сверяя redirect URI с текущим origin. Новый redirect URI нужен только для нового интерактивного согласия.

**Особенность конфигурации DSH.** Штатный OAuth в `mcp-manager` принимает публичный `clientId` и регистрирует клиент динамически, а Google Web-клиент является конфиденциальным (`client_secret_post`). Для этой установки данные OAuth-клиента были добавлены в credentials DSH как запись `mcp-oauth-client` (включая `client_secret` и `token_endpoint_auth_method: client_secret_post`), после чего `mcp-client` сам выполнил обмен кода/refresh и сохранил гранты. Это обходное ограничение текущей версии DSH — при обновлениях проверяйте, не появилась ли штатная поддержка `clientSecret` для MCP OAuth, и не удаляйте существующие записи грантов без необходимости.

**Refresh-токены и автопереподключение.** Штатный OAuth-вход DSH для Google не передаёт `access_type=offline` (в discovery Google нет `offline_access`), поэтому первое согласие сохранило только `access_token`, `token_type`, `expires_in` и `scope`. Через час access-токены истекли, и 16.12.2026 все три сервера оказались в `waiting-authorization`. Исправление: для каждого сервера отдельно выполнено одноразовое согласие на его зарегистрированном loopback-redirect с `access_type=offline`, `prompt=consent`, PKCE S256 и `resource` = URL сервера. В существующие grants добавлены `tokens.refresh_token`, новый `expiresAt` и новый `id` (чтобы watcher `credentials/record-updated` инициировал переподключение); `clientKey`, `issuer` и metadata не менялись. Временный OAuth-helper после этого удалён.

**Проверка автопереподключения.** После записи grant-ов `google_integrations_status` без перезапуска показал `connected` для всех трёх серверов. Затем `expiresAt` всех трёх был искусственно сдвинут в прошлое: первый же read-only вызов каждого сервера прошёл, DSH сам получил новые access-токены (их SHA-256-отпечатки изменились), сохранил прежние refresh-токены и новые `expiresAt`. После этого `mcp-manager` был полностью выключен и снова включён: все три сервера снова стали `connected` из сохранённых credentials, живые вызовы Gmail `list_labels`, Drive `list_recent_files` и Calendar `list_calendars` прошли. Новый redirect URI и повторное согласие при смене порта не требовались.

**Если доступ снова нужно подтвердить.** Штатный OAuth-вход DSH может опять выдать grant без `refresh_token`; после такого входа проверьте наличие `tokens.refresh_token`. Для восстановления нужно отдельное offline-согласие на зарегистрированном redirect с параметрами из раздела выше. Не удаляйте `tokens.refresh_token` при ручных правках credentials. Если OAuth-приложение находится в статусе Testing, Google ограничивает срок refresh-токена примерно семью днями — это ограничение Google, а не DSH; для долгого срока нужно опубликованное приложение.

## Мультиаккаунтность

Поддерживается в dsh-google-workspace 0.8+: отдельные профили/записи credentials на аккаунт. Google может ограничивать несколько аккаунтов на одном OAuth-клиенте — при необходимости используйте отдельный OAuth-клиент на аккаунт.
