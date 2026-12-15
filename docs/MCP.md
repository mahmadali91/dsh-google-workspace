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

## Workspace MCP (remote, опционально)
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

Требуют включения соответствующих MCP API и OAuth-клиента AI-агента. Включайте по одному, с `toolLoading: on-demand`. Нативные инструменты `dsh-google-workspace` остаются основными, чтобы не дублировать контекст.

Точная настройка: https://developers.google.com/workspace/guides/configure-mcp-servers
