# Безопасность

- **Секреты:** DSH credentials или файл 0600; в Git, README, npm-пакет и логи токены не попадают. Для MCP — `${credential:REF}` DSH; не вставляйте токены в `cordis.patch.yml` открытым текстом. Gemini Developer API: `geminiApiKey` — секретное поле настроек или переменная окружения, не аргумент инструмента; ключ идёт только в `x-goog-api-key` и вырезается из текстов ошибок. Vertex: отдельный грант `dsh-google-workspace/vertex` / `grant.vertex.json` со scope `cloud-platform`; он не расширяет Workspace-доступ.
- **Платные Gemini-вызовы:** `gemini_generate` и `gemini_embed` требуют подтверждения `confirmGemini` (по умолчанию true) и помечаются в auditLog как `billable: true`. `readOnly` защищает только данные Google; отключайте `confirmGemini` осознанно. Не передавайте секреты в prompt/contents: аргументы (усечённо) пишутся в auditLog.
- **Минимальные права:** для gwscli используйте `--bundle=readonly`; для Analytics MCP не включайте `--allow-write`; для Ads MCP используйте read-only и встроенный Propose & Confirm.
- **Read-only и подтверждения:** в dsh-google-workspace 0.8+ предусмотрены read-only режим и запрос подтверждения через approval-механизм DSH для отправки писем, удаления, выдачи прав, календарных изменений, изменения данных/кампаний.
- **Опасные операции:** изменения в Cloud, Firebase, Ads, IAM, Security Rules, бюджетах и производственных базах — только после явного подтверждения пользователя. Никаких реальных записей на этапе проверки.
- **Аудит:** журнал операций Google-инструментов (JSONL) хранится в `~/.dsh/google-workspace/audit.log`.
- **Поставщики:** официальные Google-навыки закреплены по коммитам и лицензиям; community-репозитории не подключаются как зависимости. Пароли/OTP не запрашиваются и не сохраняются.
- **Отзыв:** `gws_auth action=forget`; `gwscli auth logout` / `auth reset`; `gcloud auth revoke`; `firebase logout`; отзыв приложения на https://myaccount.google.com/permissions.
