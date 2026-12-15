---
name: "google-cloud"
description: "Официальные навыки Google Cloud: gcloud CLI, IAM, Cloud Run, Cloud Storage, BigQuery, Cloud SQL, AlloyDB, Spanner, Terraform, CI/CD, безопасность и агенты. Загружай при работе с GCP."
---

# google-cloud

Официальные инструкции Google лежат рядом с этим файлом (в каталоге скилла, `resourceBase.path`). Не загружай их все сразу: выбери подходящий навык по запросу и получи инструкцию через инструмент google_integrations_skill({ group: "google-cloud", name: "<имя>" }) или прочитай `upstream/<имя>/SKILL.md` инструментом чтения файла. При необходимости открывай соседние справочные файлы из той же папки.

## Установленные официальные навыки

- `upstream/alloydb-basics/SKILL.md` — AlloyDB: основы
- `upstream/bigquery-basics/SKILL.md` — BigQuery: основы
- `upstream/bigquery-optimization/SKILL.md` — BigQuery: оптимизация
- `upstream/cloud-databases-onboarding/SKILL.md` — Онбординг облачных баз данных
- `upstream/cloud-run-basics/SKILL.md` — Cloud Run: основы
- `upstream/cloud-sql-basics/SKILL.md` — Cloud SQL: основы
- `upstream/gcloud/SKILL.md` — gcloud CLI
- `upstream/google-cicd-deploy/SKILL.md` — CI/CD: деплой
- `upstream/google-cicd-terraform/SKILL.md` — Terraform GCP
- `upstream/google-cloud-recipe-auth/SKILL.md` — Аутентификация и авторизация в Google Cloud (IAM)
- `upstream/google-cloud-recipe-onboarding/SKILL.md` — Онбординг в Google Cloud
- `upstream/google-cloud-solution-build-deploy-agents/SKILL.md` — Разработка и деплой AI-агентов в Google Cloud
- `upstream/google-cloud-storage-basics/SKILL.md` — Cloud Storage: основы
- `upstream/google-cloud-waf-security/SKILL.md` — Well-Architected: безопасность
- `upstream/iam-helper-for-policy-management/SKILL.md` — IAM: управление политиками
- `upstream/iam-helper-for-troubleshooting/SKILL.md` — IAM: диагностика
- `upstream/spanner-basics/SKILL.md` — Spanner: основы

## Правила

- Сначала прочитай выбранный официальный SKILL.md целиком.
- Для операций Google Workspace предпочитай нативные инструменты `gws_*` из dsh-google-workspace; `gwscli` — официальный CLI-путь, если он настроен.
- Для изменений в Cloud, Firebase и Ads сначала согласуй план с пользователем. Реальные изменения — только после явного подтверждения; бюджеты, IAM, правила безопасности и производственные данные не меняй без отдельного разрешения.
- Никогда не печатай токены, ключи и содержимое credentials.
