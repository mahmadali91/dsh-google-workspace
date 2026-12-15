# OAuth и разрешения

## dsh-google-workspace (нативный Workspace/GA4/GSC)

- OAuth 2.0 loopback + PKCE, собственный Desktop OAuth-клиент Google Cloud.
- `gws_auth action=start|status|forget`.
- Refresh-токен хранится как запись credentials DSH (`dsh-google-workspace/default`), fallback-файл 0600; в Git не попадает.
- Текущий набор: documents, spreadsheets, drive, gmail.modify, gmail.send, calendar, tasks, contacts, analytics.readonly, webmasters.readonly, presentations, forms.body.readonly, forms.responses.readonly, chat.spaces.readonly, chat.messages, chat.messages.create, meetings.space.created, meetings.space.readonly, userinfo.email (+ openid).
- При изменении набора прав: `gws_auth action=forget`, затем `action=start`; `status` покажет missingScopes.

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

**OAuth-клиент.** Использован Google Cloud проект personal-mode-app (`909260855324`), клиент типа Web application с флажком «Use this client for an AI-powered agent». Скачанный JSON лежит локально в `~/.dsh/google-workspace/workspace-mcp-client.json` с правами 0600 и в Git не попадает. DSH хранит refresh-гранты в своих credentials (`mcp-oauth-grant`); не копируйте их в config-файлы, логи или Git.

**Redirect URI.** В Google Cloud зарегистрированы три URI вида `http://127.0.0.1:50362/mcp/oauth/callback/<hash>`, где `<hash> = SHA-256(credentialKey)`, по одному для `mcp-client/google-gmail`, `mcp-client/google-drive` и `mcp-client/google-calendar`. Порт `50362` — текущий origin DSH Web (`http://127.0.0.1:50362`). При смене порта для повторной авторизации понадобится добавить новые redirect URI в тот же OAuth-клиент; уже выданные refresh-гранты при этом обычно продолжают работать.

**Особенность конфигурации DSH.** Штатный OAuth в `mcp-manager` принимает публичный `clientId` и регистрирует клиент динамически, а Google Web-клиент является конфиденциальным (`client_secret_post`). Для этой установки данные OAuth-клиента были добавлены в credentials DSH как запись `mcp-oauth-client` (включая `client_secret` и `token_endpoint_auth_method: client_secret_post`), после чего `mcp-client` сам выполнил обмен кода/refresh и сохранил гранты. Временный helper, который вносил эти записи и регистрировал серверы в памяти, удалён; установленный `dsh-google-workspace@0.10.0` не содержит helper и соответствует коду из npm. Это обходное ограничение текущей версии DSH — при обновлениях проверяйте, не появилась ли штатная поддержка `clientSecret` для MCP OAuth, и не удаляйте существующие записи грантов без необходимости.

## Мультиаккаунтность

Поддерживается в dsh-google-workspace 0.8+: отдельные профили/записи credentials на аккаунт. Google может ограничивать несколько аккаунтов на одном OAuth-клиенте — при необходимости используйте отдельный OAuth-клиент на аккаунт.
