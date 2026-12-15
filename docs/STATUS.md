# Состояние Google Ecosystem (2026-12-16, dsh-google-workspace 0.9.0)

Всё реализовано в одном плагине dsh-google-workspace. Отдельный плагин dsh-google-integrations не используется: удалён из профиля и локальной папки; его прежний GitHub-репозиторий архивирован (удаление недоступно без scope delete_repo).

## Работает и проверено

- Плагин 0.9.0 установлен в профиль DSH локальной ссылкой: 69 инструментов и 24 навыка (19 сценариев/ролей + 5 router-скиллов), 3 инструмента менеджера.
- Google Integration Manager: google_integrations_status, google_integrations_registry, google_integrations_skill. Ленивая загрузка официального gcloud SKILL.md проверена через инструмент.
- Реестр: 38 официальных навыков (Google Cloud 17, Firebase 15, Ads API 3, Analytics 2, gwscli 1) с закреплёнными коммитами, лицензиями и THIRD_PARTY_NOTICES.
- Безопасность: readOnly, confirmMutations (DSH tools/pre-execute, по умолчанию включено), auditLog JSONL; проверки классификации и deny/ask/allow; запись в audit.log работает.
- Профили аккаунтов: поле profile (default/work) даёт отдельные записи dsh-google-workspace/<profile> и отдельный файл гранта; покрыто проверками.
- Полный набор проверок: smoke (18), api flow, expanded flow (69 инструментов), ecosystem flow (38 официальных навыков + безопасность + профили), oauth flow — проходят.
- CLI установлены: gwscli 1.0.21.1044502611, gcloud 596.0.0, firebase-tools 15.40.0, analytics-mcp, google-ads-mcp; доступны через ~/.local/bin.
- MCP: Firebase MCP и Google Analytics MCP подключены строками cordis.patch.yml с toolLoading: on-demand; оба сервера видны DSH.
- GitHub: mahmadali91/dsh-google-workspace, main — коммит с 0.9.0.

## Ожидает действий пользователя

- npm publish 0.9.0: EOTP (нужно подтверждение 2FA). В npm пока 0.7.4.
- Firebase: firebase login (firebase_list_projects отвечает: not logged into Firebase CLI).
- Google Analytics MCP: ADC отсутствует (get_account_summaries: default credentials were not found). Нужен gcloud auth application-default login --scopes=...analytics.readonly,cloud-platform.
- gcloud: gcloud auth login; gwscli: gwscli auth setup + gwscli auth login --bundle=readonly (сейчас No logged in user found).
- Google Ads MCP: нужны developer token, доступ к Ads-аккаунту, ADC/adwords; строка MCP не активирована без них (пресет и docs/MCP.md готовы).
- Workspace MCP: нужны включённые *mcp.googleapis.com и OAuth-клиент AI-агента; нативный Workspace остаётся основным, MCP-пресеты описаны.

## Не сделано

- Реальная одновременная работа двух аккаунтов (логика профилей готова и проверена unit-проверками, живого второго аккаунта нет).
- Community-репозиторий Ads-навыков не вендорен.
- data-cloud-plugins (индекс) не вендорен целиком; BigQuery/Cloud SQL/AlloyDB/Spanner/Storage покрыты google-skills, Firestore — Firebase.
