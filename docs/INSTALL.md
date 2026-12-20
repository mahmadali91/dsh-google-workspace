# Установка Google Ecosystem

## 1. Менеджер

```sh
dsh plugin add dsh-google-workspace@0.11.0
```
или через Plugins → Add plugin → dsh-google-workspace. После установки перезапустите DSH. Всё уже включено в один плагин; отдельный dsh-google-integrations не нужен.

## 2. Google Workspace CLI (официальный gwscli)

Требуется Node.js >= 22. Установка в изолированный префикс (не затрагивает системный npm):
```sh
npm install -g --prefix <папка> @googleworkspace/gwscli
```
Бинарник при первом запуске скачивает себя с dl.google.com в `~/.gwscli/npm/...`. Если `~/.gwscli` недоступен для записи, задайте отдельный `HOME` или установите CLIs способом из официальной документации.

Пакетные навыки:
```sh
gwscli skills list
gwscli skills install --dir ~/.agents/skills
gwscli skills install --dir ~/.agents/skills --overwrite   # после обновления
```
В нашем реестре уже лежит официальный навык `gwscli`; после установки бинарника войдите через `gwscli auth setup --oauth_client_file=...` и `gwscli auth login --bundle=readonly`. Точные команды — в официальном SKILL.md (группа `google-workspace-cli`, навык `gwscli`).

## 3. Google Cloud SDK (gcloud)

Официальная установка: https://cloud.google.com/sdk/docs/install. После установки:
```sh
gcloud auth login
# для Analytics/Ads MCP — свой Desktop OAuth-клиент, иначе Google блокирует analytics.readonly для default client ID
gcloud auth application-default login --client-id-file=<путь к client.json> --scopes=https://www.googleapis.com/auth/analytics.readonly,https://www.googleapis.com/auth/cloud-platform
gcloud config set project <PROJECT_ID>
```
Для Analytics/Ads MCP ADC должен включать нужные scope (см. docs/OAUTH.md).

## 4. Firebase CLI и MCP

```sh
npm install -g firebase-tools
firebase login
```
Firebase MCP — локальный stdio-сервер:
```json
{"command":"npx","args":["-y","firebase-tools@latest","mcp"]}
```
В DSH добавьте его через настройки MCP или как строку `@deepseek-ai/dsh-mcp-client` с `toolLoading: on-demand`.

## 5. Analytics MCP

Требуется Python 3.10+ и ADC с `analytics.readonly` (или сервис-аккаунт), включённые Analytics Admin API и Analytics Data API. Через uv:
```sh
uvx --from analytics-mcp analytics-mcp
```
Для DSH — строка `@deepseek-ai/dsh-mcp-client` (stdio) с командой `uvx` и аргументами `["--from","analytics-mcp","analytics-mcp"]`, `toolLoading: on-demand`. `--allow-write` не добавлять без явного разрешения.

## 6. Google Ads MCP

Требуется Python 3.11+, developer token Google Ads API, доступ к Ads-аккаунту, ADC со scope `adwords`, `GOOGLE_CLOUD_PROJECT` и при необходимости `GOOGLE_ADS_LOGIN_CUSTOMER_ID`. Через uv:
```sh
uvx --from google-ads-mcp google-ads-mcp
```
Для DSH — строка `@deepseek-ai/dsh-mcp-client` (stdio) с `toolLoading: on-demand`. Изменения — только через Propose & Confirm и после подтверждения пользователя.

## 7. Официальные Workspace MCP (Gmail, Drive, Calendar)

В текущем профиле DSH уже настроены и авторизованы remote MCP `google-gmail`, `google-drive` и `google-calendar`: Streamable HTTP, `toolLoading: on-demand`, только read-only scopes (`gmail.readonly`, `drive.readonly`, `calendar.readonly`). Конфигурация и живые проверки — в [MCP.md](MCP.md), OAuth-клиент и redirect URI — в [OAUTH.md](OAUTH.md).

Чтобы повторить на другом профиле или аккаунте:
1. Включите `gmailmcp.googleapis.com`, `drivemcp.googleapis.com` и `calendarmcp.googleapis.com` в Google Cloud (у остальных продуктов свои MCP API).
2. Создайте OAuth-клиент типа **Web application** с пометкой «Use this client for an AI-powered agent» и сохраните скачанный JSON локально в `~/.dsh/google-workspace/workspace-mcp-client.json` с правами `0600` (в Git не коммитить). Этот файл — локальная копия для сверки; `mcp-manager` читает `clientId` из конфига и OAuth-данные из credentials (см. п. 4 и OAUTH.md).
3. Зарегистрируйте redirect URI для каждого `credentialKey` (`mcp-client/google-gmail`, `mcp-client/google-drive`, `mcp-client/google-calendar`): `http://127.0.0.1:<порт-DSH-Web>/mcp/oauth/callback/<SHA-256(credentialKey)>`. DSH Desktop поднимает Web с `--port 0`, поэтому порт меняется при перезапуске (на 16.12.2026 — `50515`, а не `50362`, на котором выполнялось первоначальное согласие). Уже выданный грант с `refresh_token` от порта не зависит; новый redirect URI нужен только для нового согласия.
4. Добавьте три сервера в `mcp-manager.servers` в `~/.dsh/profiles/desktop/cordis.patch.yml` (пример — в [MCP.md](MCP.md)), перезагрузите `mcp-manager` и пройдите OAuth-согласие для каждого сервера. `clientId` нужен в каждом oauth-блоке; для Google Web-клиента в текущем DSH требуется предзапись `mcp-oauth-client` в credentials — подробности в [OAUTH.md](OAUTH.md). **Проверьте, что в каждом grant появился `tokens.refresh_token`:** штатный OAuth DSH не передаёт Google `access_type=offline`, поэтому без отдельного offline-согласия grant истечёт через час и сервер перейдёт в `waiting-authorization`. Как получить refresh-токен — в [OAUTH.md](OAUTH.md).
5. Проверьте `google_integrations_status`: у всех трёх серверов должно быть `configured: true`, `status: connected`. Затем загрузите инструменты по требованию через `mcp__google-<server>__load_tools`.

Не включайте все 9 MCP сразу. Docs, Sheets, Slides, Chat, Tasks и People не активированы: для них нужно отдельное OAuth-согласие на свои scopes и отдельные redirect URI. Нативные инструменты dsh-google-workspace и gwscli остаются основными.

## Проверка

```sh
# после установки плагина
google_integrations_status
```
Ожидаемо: версия менеджера, установленный dsh-google-workspace, найденные CLI, 5 групп навыков и MCP-статусы. В текущей установке `mcpServers` содержит `google-gmail`, `google-drive` и `google-calendar` со статусом `connected`.
