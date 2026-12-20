/**
 * dsh-google-workspace — Google Docs и Sheets для DeepSeek Harness.
 *
 * Плагин регистрирует инструменты gws_auth / gdrive_search / gdoc_* / gsheet_* в реестре
 * инструментов хоста. OAuth-вход выполняется один раз через loopback-редирект с PKCE;
 * refresh-токен хранится как запись credentials (или в файле с правами 0600), а не в конфигурации.
 *
 * @module dsh-google-workspace
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolveConfig } from './lib/config.js';
import { createStore } from './lib/store.js';
import { createOAuth } from './lib/oauth.js';
import { createGoogle } from './lib/google.js';
import { createGemini, VERTEX_SCOPES } from './lib/gemini.js';
import { buildTools } from './lib/tools.js';
import { buildEcosystemTools } from './lib/integrations.js';
import { classifyGoogleTool, sanitizeArgs } from './lib/safety.js';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { registerSkills, bundledSkillsDir } from './lib/skills.js';

export const name = 'google-workspace';

/** Нужны реестр инструментов и сервис скиллов; credentials находится через ctx.get и потому необязателен. */
export const inject = ['tools', 'skills'];

/**
 * schemastery ищется у запущенного harness (рядом с его bin), затем у самого плагина:
 * локально установленный бандл может не иметь собственного node_modules.
 */
function loadSchemastery() {
  const anchors = [];
  const argv1 = process.argv?.[1];
  if (typeof argv1 === 'string' && argv1 !== '') {
    try {
      anchors.push(pathToFileURL(argv1).href);
    } catch {
      // Некорректный argv[1] — остаётся якорь самого модуля.
    }
  }
  anchors.push(import.meta.url);
  for (const anchor of anchors) {
    try {
      const mod = createRequire(anchor)('@deepseek-ai/schemastery');
      if (mod) return mod.default ?? mod;
    } catch {
      // Этот якорь не разрешил пакет — пробуем следующий.
    }
  }
  return undefined;
}

const Schema = loadSchemastery();

/** .volatile() есть только у schemastery из состава хоста; иначе поля формы не отрисовать. */
function supportsVolatile(schema) {
  if (!schema) return false;
  try {
    return typeof schema.boolean().volatile === 'function';
  } catch {
    return false;
  }
}

/** Строковое поле формы; секретный вид включается, если schemastery понимает role. */
function textField(description, secret = false) {
  const field = Schema.string().description(description);
  if (!secret) return field;
  try {
    return typeof field.role === 'function' ? field.role('secret') ?? field : field;
  } catch {
    return field;
  }
}

/**
 * Схема строки плагина: поля появляются в «Настройки → Плагины».
 * Все поля volatile, поэтому их можно менять без перезапуска.
 */
export const Config = supportsVolatile(Schema)
  ? Schema.object({
      clientId: textField('OAuth client id из Google Cloud (…apps.googleusercontent.com)').volatile(),
      clientSecret: textField('OAuth client secret из Google Cloud', true).volatile(),
      clientFile: textField('Путь к JSON-ключу OAuth-клиента вместо пары clientId/clientSecret').volatile(),
      tokenFile: textField('Файл для хранения доступа, если сервис credentials недоступен').volatile(),
      geminiApiKey: textField('Gemini Developer API: API-ключ из Google AI Studio (секрет; можно задать GEMINI_API_KEY в окружении)', true).volatile(),
      geminiModel: textField('Модель Gemini для генерации по умолчанию (id из gemini_models; по умолчанию gemini-3.5-flash-lite)').volatile(),
      geminiEmbedModel: textField('Модель embeddings по умолчанию (по умолчанию gemini-embedding-001)').volatile(),
      vertexProject: textField('Vertex AI: ID проекта Google Cloud (можно задать GOOGLE_CLOUD_PROJECT)').volatile(),
      vertexLocation: textField('Vertex AI: регион, например global или us-central1 (по умолчанию global)').volatile(),
      profile: textField('Профиль Google-аккаунта (default или имя профиля, например work)').volatile(),
      readOnly: Schema.boolean().description('Read-only: запретить изменяющие Google-инструменты (отправка, удаление, создание, изменение, выдача прав).').default(false).volatile(),
      confirmMutations: Schema.boolean().description('Подтверждать через DSH изменяющие Google-инструменты (по умолчанию включено).').default(true).volatile(),
      auditLog: textField('Путь к журналу действий Google (JSONL)').volatile(),
      port: Schema.number()
        .description('Начальный loopback-порт для входа (по умолчанию 53682)')
        .default(53682)
        .volatile(),
      maxChars: Schema.number()
        .description('Предел длины текста в gdoc_read (по умолчанию 20000)')
        .default(20000)
        .volatile(),
      timeoutMs: Schema.number()
        .description('Таймаут одного запроса к Google, мс (по умолчанию 30000)')
        .default(30000)
        .volatile(),
      authWaitMin: Schema.number()
        .description('Сколько минут действует ссылка входа (по умолчанию 15)')
        .default(15)
        .volatile(),
      geminiTimeoutMs: Schema.number()
        .description('Таймаут одного запроса Gemini, мс (по умолчанию 120000)')
        .default(120000)
        .volatile(),
      geminiMaxOutputTokens: Schema.number()
        .description('Предел токенов ответа Gemini по умолчанию, 1–65536 (по умолчанию 2048)')
        .default(2048)
        .volatile(),
      confirmGemini: Schema.boolean()
        .description('Подтверждать через DSH платные запросы Gemini: генерацию и embeddings (по умолчанию включено).')
        .default(true)
        .volatile(),
    })
  : undefined;

/**
 * Вход плагина: собирает зависимости, регистрирует инструменты и набор скиллов-сценариев.
 * @param ctx контекст хоста (нужен ctx.tools.register).
 * @param config строка плагина из cordis.patch.yml.
 */
export function apply(ctx, config) {
  const cfg = resolveConfig(config);
  const store = createStore(ctx, cfg);
  const oauth = createOAuth(ctx, cfg, store);
  const google = createGoogle(cfg, oauth);
  // Vertex AI получает отдельный грант cloud-platform: он не расширяет и не ломает доступ Workspace.
  const vertexCfg = { ...cfg, profile: cfg.profile === 'default' ? 'vertex' : cfg.profile + '-vertex', scopes: VERTEX_SCOPES };
  const vertexStore = createStore(ctx, vertexCfg);
  const vertexOAuth = createOAuth(ctx, vertexCfg, vertexStore, {
    toolName: 'gemini_auth',
    includeGrantedScopes: false,
    signInHint: 'Vertex AI: вход не выполнен. Вызовите gemini_auth action=start, откройте ссылку и подтвердите доступ cloud-platform.',
    clientSetupHint: 'Vertex AI использует тот же OAuth-клиент, что и Google Workspace. Укажите clientId и clientSecret в настройках плагина google-workspace.',
    successMessage:
      'Vertex AI подключён. Закройте эту вкладку и вернитесь в DeepSeek Harness — агент проверит вход через gemini_auth action=status. ' +
      'Если это не тот аккаунт, выполните gemini_auth action=forget и войдите снова.',
  });
  const gemini = createGemini(cfg, vertexOAuth, ctx);
  const disposers = buildTools({ cfg, oauth, google, gemini }).map((definition) =>
    ctx.tools.register(definition),
  );
  for (const definition of buildEcosystemTools({ ctx, cfg })) disposers.push(ctx.tools.register(definition));

  // Google Ecosystem approval/read-only gate and JSONL audit log.
  const cleanups = [];
  const auditAppend = (entry) => {
    try { mkdirSync(dirname(cfg.auditLog), { recursive: true }); appendFileSync(cfg.auditLog, JSON.stringify(entry) + '\n'); } catch { /* журнал не должен ломать инструмент */ }
  };
  try {
    if (typeof ctx.on === 'function') {
      const offPre = ctx.on('tools/pre-execute', async (exec, next) => {
        let decision;
        try { decision = classifyGoogleTool(exec.name, exec.arguments); } catch { decision = { google: false, mutating: false }; }
        if (!decision.google) return next();
        if (decision.mutating) {
          if (cfg.readOnly) return { kind: 'deny', reason: 'Google Workspace: включён read-only режим. Изменяющие Google-операции запрещены; отключите readOnly в настройках плагина, чтобы разрешить их с подтверждением.' };
          if (cfg.confirmMutations) return { kind: 'ask', reason: 'Подтвердите изменение Google: ' + exec.name + '. Проверьте параметры операции; отмена оставит данные без изменений.', displayReason: { en: 'Confirm Google change: ' + exec.name, ru: 'Подтвердите изменение Google: ' + exec.name } };
          return next();
        }
        if (decision.billable && cfg.confirmGemini) return { kind: 'ask', reason: 'Подтвердите платный запрос Gemini: ' + exec.name + '. Он расходует квоту или средства Google AI Studio / Vertex AI. Проверьте модель и параметры запроса.', displayReason: { en: 'Confirm billable Gemini request: ' + exec.name, ru: 'Подтвердите платный запрос Gemini: ' + exec.name } };
        return next();
      });
      if (typeof offPre === 'function') cleanups.push(offPre);
      const offResult = ctx.on('tools/result', (exec, result) => {
        let decision;
        try { decision = classifyGoogleTool(exec.name, exec.arguments); } catch { return; }
        if (!decision.google) return;
        const entry = { ts: new Date().toISOString(), tool: exec.name, mutating: decision.mutating, args: sanitizeArgs(exec.arguments), isError: Boolean(result?.isError) };
        if (decision.billable) entry.billable = true;
        auditAppend(entry);
      });
      if (typeof offResult === 'function') cleanups.push(offResult);
    }
  } catch (error) { /* warn ещё не объявлен; сообщим после */ }

  const warn = (message) => {
    const output = '[dsh-google-workspace] ' + message;
    if (ctx.logger?.warn) ctx.logger.warn(output);
    else console.warn(output);
  };
  let disposeSkills = () => {};
  try {
    disposeSkills = registerSkills(ctx.skills, bundledSkillsDir(), warn);
  } catch (error) {
    warn('Не удалось установить набор скиллов: ' + String(error?.message ?? error));
  }

  const teardown = () => {
    for (const off of cleanups.splice(0).reverse()) { try { off(); } catch { /* ignore */ } }
    try {
      disposeSkills();
    } catch {
      // Скиллы уже могли быть выгружены хостом.
    }
    oauth.dispose();
    vertexOAuth.dispose();
    gemini.dispose();
    for (const dispose of disposers) {
      if (typeof dispose === 'function') dispose();
    }
  };

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => teardown, 'google-workspace.tools()');
  } else if (typeof ctx.on === 'function') {
    ctx.on('dispose', teardown);
  }
}

export { resolveConfig, DEFAULT_SCOPES, CLIENT_SETUP_HINT, SIGN_IN_HINT } from './lib/config.js';
export { flattenDocument, documentEndIndex, appendPrefix } from './lib/text.js';
export { buildAuthUrl } from './lib/oauth.js';
export { normalizeValues, toRange, fileIdOf } from './lib/tools.js';
export { parseSkillText, readSkillPack, SKILL_NAMES, bundledSkillsDir } from './lib/skills.js';
