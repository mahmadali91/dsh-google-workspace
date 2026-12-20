# Обновление

1. Обновите плагин DSH: `dsh plugin add dsh-google-workspace@0.11.0` / Plugin Manager.
2. `gwscli`: обновляется сам (не чаще раза в сутки через dl.google.com); после обновления бинарника выполните `gwscli skills install --dir <staging> --overwrite` и обновите вендоренную копию в плагине.
3. Официальные навыки Google/Firebase: обновите закреплённые коммиты в `lib/integrations.manifest.js`, скачайте репозитории на эти коммиты, повторите копирование выбранных навыков, обновите `THIRD_PARTY_NOTICES.md` и выполните `npm run check`.
4. `gcloud components update`, `npm install -g firebase-tools`, `uv tool upgrade analytics-mcp`, `uv tool upgrade google-ads-mcp` — по необходимости.
5. Проверьте `google_integrations_status` и read-only операции.
