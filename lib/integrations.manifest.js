/**
 * Реестр официальных источников и вендоренных навыков dsh-google-integrations.
 * Коммиты зафиксированы на дату сборки; обновление — только через ревизию и проверки.
 */
export const PACKAGE = { name: 'dsh-google-workspace', version: '0.10.0' };

export const SOURCES = [
  {
    id: 'google-skills',
    title: 'Google Agent Skills',
    repository: 'https://github.com/google/skills',
    commit: 'a971ccc41adbc0dba995820afeaf496b32fb3087',
    license: 'Apache-2.0',
    note: 'Взят отобранный набор: Google Cloud, Google Ads API, Google Analytics.',
    paths: ['skills/cloud', 'skills/ads', 'skills/analytics'],
  },
  {
    id: 'firebase-agent-skills',
    title: 'Firebase Agent Skills',
    repository: 'https://github.com/firebase/agent-skills',
    commit: '2b37ae267308d9d608b61ee04de775442c6e6560',
    license: 'Apache-2.0',
    note: 'Взят весь официальный каталог навыков Firebase (15 шт.).',
    paths: ['skills'],
  },
  {
    id: 'gwscli-packaged',
    title: 'Google Workspace CLI (gwscli) packaged skills',
    repository: 'https://developers.google.com/workspace/guides/workspace-cli',
    version: '1.0.21.1044502611',
    package: '@googleworkspace/gwscli',
    license: 'Google — условия gwscli и Google APIs',
    note: 'Официальный бинарник gwscli установлен в .google-tools; навык извлечён через gwscli skills install.',
    paths: ['skills/gwscli'],
  },
  {
    id: 'data-cloud-plugins',
    title: 'Google Cloud Data Cloud plugins (ссылка на каталог)',
    repository: 'https://github.com/GoogleCloudPlatform/data-cloud-plugins',
    commit: '9bc7d66be86874ed9f10e54044f241ffbbfdf4b9',
    license: 'Apache-2.0',
    note: 'Каталог является индексом плагинов для Claude Code/Gemini CLI/Codex; его подмодули не вендорены. Покрытие BigQuery, Cloud SQL, AlloyDB, Spanner и Storage — через google-skills; Firestore — через Firebase Agent Skills. Looker/Data Agent Kit — опционально позже.',
  },
];

/** Группы официальных навыков, доступные через router-скиллы (ленивая загрузка). */
export const SKILL_GROUPS = {
  "google-workspace-cli": [
    "gwscli"
  ],
  "google-cloud": [
    "alloydb-basics",
    "bigquery-basics",
    "bigquery-optimization",
    "cloud-databases-onboarding",
    "cloud-run-basics",
    "cloud-sql-basics",
    "gcloud",
    "google-cicd-deploy",
    "google-cicd-terraform",
    "google-cloud-recipe-auth",
    "google-cloud-recipe-onboarding",
    "google-cloud-solution-build-deploy-agents",
    "google-cloud-storage-basics",
    "google-cloud-waf-security",
    "iam-helper-for-policy-management",
    "iam-helper-for-troubleshooting",
    "spanner-basics"
  ],
  "google-firebase": [
    "extension-to-functions-codebase",
    "firebase-ai-logic-basics",
    "firebase-analytics",
    "firebase-app-hosting-basics",
    "firebase-auth-basics",
    "firebase-basics",
    "firebase-crashlytics",
    "firebase-data-connect-basics",
    "firebase-firestore",
    "firebase-hosting-basics",
    "firebase-remote-config-basics",
    "firebase-security-rules-auditor",
    "firebase-ssr",
    "firestore-rules-creation",
    "xcode-project-setup"
  ],
  "google-ads": [
    "google-ads-api-account-diagnostics",
    "google-ads-api-mcp-setup",
    "google-ads-api-quickstart"
  ],
  "google-analytics": [
    "google-analytics-admin-api-basics",
    "google-analytics-data-api-basics"
  ]
};

/** Пресеты MCP-серверов Google. Конфигурация — через встроенный DSH mcp-manager/mcp-client. */
export const MCP_PRESETS = {
  firebase: {
    serverName: 'google-firebase',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'firebase-tools@latest', 'mcp'],
    requires: ['Node.js и npx', 'firebase login или ADC', 'Firebase-проект'],
    mode: 'read-write; изменения только с подтверждением',
    docs: 'https://firebase.google.com/docs/ai-assistance/mcp-server',
  },
  analytics: {
    serverName: 'google-analytics',
    transport: 'stdio',
    command: 'uvx',
    args: ['--from', 'analytics-mcp', 'analytics-mcp'],
    requires: ['uv (Python 3.10+ изолированно)', 'ADC с analytics.readonly', 'включённые Analytics Admin API и Data API'],
    mode: 'read-only; --allow-write не включать без разрешения',
    docs: 'https://github.com/googleanalytics/google-analytics-mcp',
  },
  ads: {
    serverName: 'google-ads',
    transport: 'stdio',
    command: 'uvx',
    args: ['--from', 'google-ads-mcp', 'google-ads-mcp'],
    requires: ['uv (Python 3.11+ изолированно)', 'Google Ads API developer token', 'OAuth/ADC с adwords', 'GOOGLE_CLOUD_PROJECT'],
    mode: 'read-only по умолчанию; Propose & Confirm для изменений',
    docs: 'https://github.com/googleads/google-ads-mcp',
  },
  workspace: {
    serverName: 'google-workspace-mcp',
    transport: 'streamable-http',
    mode: 'выборочно; read-only scopes и on-demand; в текущем профиле активны google-gmail, google-drive, google-calendar, нативный dsh-google-workspace остаётся основным',
    servers: {
      gmail: 'https://gmailmcp.googleapis.com/mcp/v1',
      drive: 'https://drivemcp.googleapis.com/mcp/v1',
      docs: 'https://docsmcp.googleapis.com/mcp/v1',
      sheets: 'https://sheetsmcp.googleapis.com/mcp/v1',
      slides: 'https://slidesmcp.googleapis.com/mcp/v1',
      calendar: 'https://calendarmcp.googleapis.com/mcp/v1',
      chat: 'https://chatmcp.googleapis.com/mcp/v1',
      tasks: 'https://tasksmcp.googleapis.com/mcp/v1',
      people: 'https://people.googleapis.com/mcp/v1',
    },
    requires: ['Включённые *mcp.googleapis.com и API продуктов', 'OAuth-клиент AI-агента', 'toolLoading: on-demand'],
    docs: 'https://developers.google.com/workspace/guides/configure-mcp-servers',
  },
};

export const DOCS = ['README.md', 'docs/AUDIT.md', 'docs/INSTALL.md', 'docs/OAUTH.md', 'docs/SECURITY.md', 'docs/SKILLS.md', 'docs/MCP.md', 'docs/UPDATE.md', 'docs/DISABLE.md', 'docs/STATUS.md', 'THIRD_PARTY_NOTICES.md'];
