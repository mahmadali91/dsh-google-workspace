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
import { buildTools } from './lib/tools.js';
import { registerSkills, bundledSkillsDir } from './lib/skills.js';

export const name = 'google-workspace';

/** Нужен только реестр инструментов; credentials находится через ctx.get и потому необязателен. */
export const inject = ['tools'];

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
  const disposers = buildTools({ cfg, oauth, google }).map((definition) =>
    ctx.tools.register(definition),
  );

  const warn = (message) => {
    const output = '[dsh-google-workspace] ' + message;
    if (ctx.logger?.warn) ctx.logger.warn(output);
    else console.warn(output);
  };
  let disposeSkills = () => {};
  const installSkills = (scope) => {
    try {
      disposeSkills = registerSkills(scope?.skills ?? ctx.skills, bundledSkillsDir(), warn);
      if (typeof scope?.effect === 'function') scope.effect(() => disposeSkills(), 'google-workspace.skills()');
      else if (typeof ctx.effect === 'function') ctx.effect(() => disposeSkills(), 'google-workspace.skills()');
    } catch (error) {
      warn('Не удалось установить набор скиллов: ' + String(error?.message ?? error));
    }
  };
  // Сервис skills может отсутствовать в урезанном профиле — тогда плагин просто без сценариев.
  if (typeof ctx.inject === 'function') ctx.inject(['skills'], installSkills);
  else if (ctx.skills !== undefined) installSkills(ctx);

  const teardown = () => {
    try {
      disposeSkills();
    } catch {
      // Скиллы уже могли быть выгружены хостом.
    }
    oauth.dispose();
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
