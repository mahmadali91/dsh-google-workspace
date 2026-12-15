# Установка Google Ecosystem

## 1. Менеджер

```sh
dsh plugin add dsh-google-workspace@0.9.0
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

## 7. Официальные Workspace MCP (опционально)

Только если нужен официальный MCP-путь (нативные инструменты dsh-google-workspace уже работают):
- включите MCP API в Google Cloud (для каждого продукта, см. docs/MCP.md);
- создайте OAuth-клиент AI-агента;
- добавьте выбранные remote-серверы (`streamable-http`) через MCP-настройки DSH с `toolLoading: on-demand`.
Не включайте все 9 сразу — начните с Gmail/Drive/Calendar.

## Проверка

```sh
# после установки плагина
google_integrations_status
```
Ожидаемо: версия менеджера, установленный dsh-google-workspace, найденные CLI, 5 групп навыков и MCP-статусы.
