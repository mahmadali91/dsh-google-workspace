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

Remote MCP-серверы требуют OAuth-клиент «AI-агента» и OAuth-поток в DSH mcp-client. Токены хранятся в credentials провайдера DSH и подставляются через `${credential:REF}`; не копируйте секреты в config-файлы или Git.

## Мультиаккаунтность

Поддерживается в dsh-google-workspace 0.8+: отдельные профили/записи credentials на аккаунт. Google может ограничивать несколько аккаунтов на одном OAuth-клиенте — при необходимости используйте отдельный OAuth-клиент на аккаунт.
