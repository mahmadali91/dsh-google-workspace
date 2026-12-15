# Реестр официальных навыков

В каталог DSH регистрируются 5 router-скиллов; полные официальные инструкции лежат в `skills/<group>/upstream/<name>/` и загружаются по требованию через `google_integrations_skill({group,name})`.

## google-cloud (17)
- `alloydb-basics`
- `bigquery-basics`
- `bigquery-optimization`
- `cloud-databases-onboarding`
- `cloud-run-basics`
- `cloud-sql-basics`
- `gcloud`
- `google-cicd-deploy`
- `google-cicd-terraform`
- `google-cloud-recipe-auth`
- `google-cloud-recipe-onboarding`
- `google-cloud-solution-build-deploy-agents`
- `google-cloud-storage-basics`
- `google-cloud-waf-security`
- `iam-helper-for-policy-management`
- `iam-helper-for-troubleshooting`
- `spanner-basics`

## google-firebase (15)
- `extension-to-functions-codebase`
- `firebase-ai-logic-basics`
- `firebase-analytics`
- `firebase-app-hosting-basics`
- `firebase-auth-basics`
- `firebase-basics`
- `firebase-crashlytics`
- `firebase-data-connect-basics`
- `firebase-firestore`
- `firebase-hosting-basics`
- `firebase-remote-config-basics`
- `firebase-security-rules-auditor`
- `firebase-ssr`
- `firestore-rules-creation`
- `xcode-project-setup`

## google-ads (3)
- `google-ads-api-account-diagnostics`
- `google-ads-api-mcp-setup`
- `google-ads-api-quickstart`

## google-analytics (2)
- `google-analytics-admin-api-basics`
- `google-analytics-data-api-basics`

## google-workspace-cli (1)
- `gwscli`

## Принцип Progressive Disclosure

1. DSH показывает только описания 5 router-скиллов.
2. Агент выбирает группу по запросу и вызывает `skill` для router-скилла.
3. Router указывает нужный официальный навык; агент вызывает `google_integrations_skill` и получает полный SKILL.md.
4. При необходимости читает соседние reference-файлы того же навыка.

Полные тексты и лицензии — в папке `skills/` и `THIRD_PARTY_NOTICES.md`. Источники и коммиты — в `lib/manifest.js`.
