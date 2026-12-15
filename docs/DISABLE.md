# Отключение и удаление

- Отключить плагин целиком: Plugin Manager → dsh-google-workspace → Disable.
- Отключить отдельный MCP: в настройках MCP DSH выключить/удалить соответствующую запись; либо не добавлять её.
- Удалить плагин: `plugin_manager remove_bundle dsh-google-workspace` (или через Plugin Manager). Вместе с ним исчезнут инструменты, скиллы и реестр Google Ecosystem. MCP-строки бандла также выгружаются.
- Отключить gwscli-доступ: `gwscli auth logout` или `gwscli auth reset`. Удалить бинарник: удалить установленный пакет/префикс.
- Отозвать доступ dsh-google-workspace: `gws_auth action=forget` и/или https://myaccount.google.com/permissions.
- MCP-креды удаляются из DSH credentials и настроек MCP. Данные навыков — только в составе плагина.
