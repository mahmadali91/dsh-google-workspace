---
name: "google-firebase"
description: "Официальные навыки Firebase: Firestore, Authentication, Hosting, App Hosting, Analytics, Crashlytics, AI Logic, Data Connect, Security Rules, Remote Config, SSR и Firebase CLI."
---

# google-firebase

Официальные инструкции Google лежат рядом с этим файлом (в каталоге скилла, `resourceBase.path`). Не загружай их все сразу: выбери подходящий навык по запросу и получи инструкцию через инструмент google_integrations_skill({ group: "google-firebase", name: "<имя>" }) или прочитай `upstream/<имя>/SKILL.md` инструментом чтения файла. При необходимости открывай соседние справочные файлы из той же папки.

## Установленные официальные навыки

- `upstream/extension-to-functions-codebase/SKILL.md` — Расширение: functions codebase
- `upstream/firebase-ai-logic-basics/SKILL.md` — Firebase AI Logic
- `upstream/firebase-analytics/SKILL.md` — Firebase Analytics
- `upstream/firebase-app-hosting-basics/SKILL.md` — Firebase App Hosting
- `upstream/firebase-auth-basics/SKILL.md` — Firebase Authentication
- `upstream/firebase-basics/SKILL.md` — Firebase: основы и CLI
- `upstream/firebase-crashlytics/SKILL.md` — Firebase Crashlytics
- `upstream/firebase-data-connect-basics/SKILL.md` — Firebase Data Connect
- `upstream/firebase-firestore/SKILL.md` — Cloud Firestore
- `upstream/firebase-hosting-basics/SKILL.md` — Firebase Hosting
- `upstream/firebase-remote-config-basics/SKILL.md` — Firebase Remote Config
- `upstream/firebase-security-rules-auditor/SKILL.md` — Аудит Security Rules
- `upstream/firebase-ssr/SKILL.md` — Firebase SSR
- `upstream/firestore-rules-creation/SKILL.md` — Правила безопасности Firestore
- `upstream/xcode-project-setup/SKILL.md` — Настройка Xcode-проекта Firebase

## Правила

- Сначала прочитай выбранный официальный SKILL.md целиком.
- Для операций Google Workspace предпочитай нативные инструменты `gws_*` из dsh-google-workspace; `gwscli` — официальный CLI-путь, если он настроен.
- Для изменений в Cloud, Firebase и Ads сначала согласуй план с пользователем. Реальные изменения — только после явного подтверждения; бюджеты, IAM, правила безопасности и производственные данные не меняй без отдельного разрешения.
- Никогда не печатай токены, ключи и содержимое credentials.
