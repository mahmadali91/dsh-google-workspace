# MCP-пресеты Google

DSH уже содержит `@deepseek-ai/dsh-mcp-client` и `mcp-manager` (stdio, streamable-http, OAuth, `${credential:REF}`, `toolLoading: on-demand`). Наш менеджер не дублирует транспорт, а хранит пресеты и помогает статусом.

## Firebase MCP (stdio)
```yaml
- id: mcp-google-firebase
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: google-firebase
    transport: stdio
    command: npx
    args: ['-y', 'firebase-tools@latest', 'mcp']
    toolLoading: on-demand
```
Требует `firebase login`/ADC и Firebase-проект.

## Google Analytics MCP (stdio)
```yaml
- id: mcp-google-analytics
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: google-analytics
    transport: stdio
    command: uvx
    args: ['--from', 'analytics-mcp', 'analytics-mcp']
    toolLoading: on-demand
```
Требует ADC с analytics.readonly и включённые Admin/Data API. Write-инструменты не включаются без `--allow-write`.

## Google Ads MCP (stdio)
```yaml
- id: mcp-google-ads
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: google-ads
    transport: stdio
    command: uvx
    args: ['--from', 'google-ads-mcp', 'google-ads-mcp']
    env:
      GOOGLE_CLOUD_PROJECT: '${credential:GOOGLE_CLOUD_PROJECT}'
      GOOGLE_ADS_DEVELOPER_TOKEN: '${credential:GOOGLE_ADS_DEVELOPER_TOKEN}'
    toolLoading: on-demand
```
Требует developer token, OAuth/ADC (`adwords` scope), доступ к Ads-аккаунту.

## Workspace MCP (remote): активны Gmail, Drive, Calendar
Официальные Streamable HTTP серверы:
- **gmail**: https://gmailmcp.googleapis.com/mcp/v1
- **drive**: https://drivemcp.googleapis.com/mcp/v1
- **docs**: https://docsmcp.googleapis.com/mcp/v1
- **sheets**: https://sheetsmcp.googleapis.com/mcp/v1
- **slides**: https://slidesmcp.googleapis.com/mcp/v1
- **calendar**: https://calendarmcp.googleapis.com/mcp/v1
- **chat**: https://chatmcp.googleapis.com/mcp/v1
- **tasks**: https://tasksmcp.googleapis.com/mcp/v1
- **people**: https://people.googleapis.com/mcp/v1

### Активная конфигурация: Gmail, Drive, Calendar

В текущем профиле DSH постоянно настроены три официальных сервера через `mcp-manager` в `~/.dsh/profiles/desktop/cordis.patch.yml`:

| Сервер | URL | credentialKey | OAuth scope |
|---|---|---|---|
| `google-gmail` | `https://gmailmcp.googleapis.com/mcp/v1` | `mcp-client/google-gmail` | `https://www.googleapis.com/auth/gmail.readonly` |
| `google-drive` | `https://drivemcp.googleapis.com/mcp/v1` | `mcp-client/google-drive` | `https://www.googleapis.com/auth/drive.readonly` |
| `google-calendar` | `https://calendarmcp.googleapis.com/mcp/v1` | `mcp-client/google-calendar` | `https://www.googleapis.com/auth/calendar.readonly` |

Все три используют `transport: streamable-http`, `toolLoading: on-demand` и `oauth.clientId` официального Web OAuth-клиента. Секрет клиента в YAML не записывается; подробности OAuth и привязки redirect URI — в [OAUTH.md](OAUTH.md).

```yaml
- id: mcp-manager
  config:
    servers:
      google-gmail:
        transport: streamable-http
        url: 'https://gmailmcp.googleapis.com/mcp/v1'
        toolLoading: on-demand
        oauth:
          credentialKey: mcp-client/google-gmail
          clientId: '<web-oauth-client-id>.apps.googleusercontent.com'
          scope: 'https://www.googleapis.com/auth/gmail.readonly'
      google-drive:
        transport: streamable-http
        url: 'https://drivemcp.googleapis.com/mcp/v1'
        toolLoading: on-demand
        oauth:
          credentialKey: mcp-client/google-drive
          clientId: '<web-oauth-client-id>.apps.googleusercontent.com'
          scope: 'https://www.googleapis.com/auth/drive.readonly'
      google-calendar:
        transport: streamable-http
        url: 'https://calendarmcp.googleapis.com/mcp/v1'
        toolLoading: on-demand
        oauth:
          credentialKey: mcp-client/google-calendar
          clientId: '<web-oauth-client-id>.apps.googleusercontent.com'
          scope: 'https://www.googleapis.com/auth/calendar.readonly'
```

После изменения patch-файла нужно перезагрузить именно `mcp-manager`: перечитывания только плагина google-workspace недостаточно. В текущей проверке помогло последовательное выключение и включение строки `include:mcp-manager`; затем `google_integrations_status` показал `configured: true, status: connected` для всех трёх серверов. Инструменты подключаются по требованию через `mcp__google-<server>__load_tools`; после загрузки они доступны в каталоге на следующем шаге.

Проверено после перезагрузки `mcp-manager` и удаления временного helper: Gmail `list_labels` и `search_threads` (1 входящая цепочка при pageSize 1), Drive `list_recent_files` (2 файла при pageSize 2), Calendar `list_calendars` (4 календаря). Временный helper в установленный пакет больше не входит; npm-версия 0.10.0 не содержит helper, код нативных инструментов не менялся.

**Автопереподключение (16.12.2026).** В credentials у всех трёх grants теперь есть `refresh_token` (получен отдельным offline-согласием на каждом сервере). Для проверки `expiresAt` был принудительно сдвинут в прошлое: первый же read-only вызов каждого сервера запустил штатный refresh DSH — access-токены заменились, refresh-токены сохранились. После полного выключения/включения `mcp-manager` все три сервера снова `connected`; Gmail `list_labels`, Drive `list_recent_files` и Calendar `list_calendars` ответили успешно. Redirect URI на порту 50362 при этом не использовался: обновление идёт через `grant.clientKey`, поэтому смена случайного порта DSH Desktop не мешает. Подробности и ограничение срока refresh-токена в Testing-приложении — в [OAUTH.md](OAUTH.md).

Остальные серверы из списка выше (Docs, Sheets, Slides, Chat, Tasks, People) не активированы: для них потребуются отдельные OAuth-согласия с их read-only scopes и добавление redirect URI в OAuth-клиент. Нативные инструменты `dsh-google-workspace` и gwscli остаются основными, чтобы не дублировать контекст.

Точная настройка: https://developers.google.com/workspace/guides/configure-mcp-servers
