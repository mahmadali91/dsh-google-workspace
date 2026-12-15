/**
 * Разбор строки плагина и значения по умолчанию.
 *
 * @module dsh-google-workspace/config
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Набор доступов ко всем сервисам плагина: Docs, Sheets, Drive, Gmail (чтение, отправка,
 * ярлыки, черновики, вложения), Календарь, Задачи, Контакты, Slides, Forms, Chat, Meet,
 * GA4 и Search Console.
 */
export const DEFAULT_SCOPES = [
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/forms.body.readonly',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages',
  'https://www.googleapis.com/auth/chat.messages.create',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.readonly',
];

/** Порт loopback-редиректа: непривилегированный диапазон. */
export const DEFAULT_PORT = 53682;

/** Поля, которые обязаны быть заданы до первого входа, если клиент не в clientFile. */
export const CLIENT_SETUP_HINT =
  'OAuth-клиент Google ещё не задан. В Google Cloud включите нужные API (Docs, Sheets, Drive, Gmail, ' +
  'Calendar, Tasks, People, Analytics Admin, Analytics Data, Search Console, Slides, Forms, Google Chat, Meet), ' +
  'создайте OAuth-клиент типа «Desktop app», затем впишите его clientId и clientSecret ' +
  'в «Настройки → Плагины» для строки google-workspace (или в config в cordis.patch.yml профиля, ' +
  'или в переменные DSH_GOOGLE_CLIENT_ID и DSH_GOOGLE_CLIENT_SECRET).';

/** Подсказка, когда ключи уже есть, но пользователь не входил в Google. */
export const SIGN_IN_HINT =
  'Ключи Google на месте, но аккаунт ещё не подключён. Вызовите gws_auth с action=start, ' +
  'откройте ссылку и подтвердите доступ.';

/** Путь к JSON-ключу OAuth-клиента, который плагин подхватывает без настройки. */
export function defaultClientFile() {
  const candidate = join(homedir(), '.dsh', 'google-workspace', 'client.json');
  try {
    return existsSync(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

/** Значение поля volatile-конфигурации: у него может быть доступ через .get(). */
function unwrap(value) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
    try {
      return value.get();
    } catch {
      return undefined;
    }
  }
  return value;
}

/** Строковое значение из конфигурации: пустая строка считается отсутствующей. */
function text(value) {
  const raw = unwrap(value);
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
}

/** Целое число в допустимом диапазоне или undefined. */
function bool(value, fallback) {
  const raw = unwrap(value);
  return typeof raw === 'boolean' ? raw : fallback;
}

function int(value, min, max) {
  const raw = unwrap(value);
  return Number.isInteger(raw) && raw >= min && raw <= max ? raw : undefined;
}

/**
 * Сводит конфигурацию строки плагина с переменными окружения и значениями по умолчанию.
 * @param config config строки плагина (может отсутствовать); поля могут быть volatile.
 * @returns нормализованная конфигурация.
 */
export function resolveConfig(config) {
  const raw = config !== null && typeof config === 'object' ? config : {};
  const profileRaw = text(raw.profile) ?? text(process.env.DSH_GOOGLE_PROFILE) ?? 'default';
  const profile = /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(profileRaw) ? profileRaw : 'default';
  const scopes = Array.isArray(unwrap(raw.scopes))
    ? unwrap(raw.scopes).map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
    : [];
  return {
    profile,
    readOnly: bool(raw.readOnly, false),
    confirmMutations: bool(raw.confirmMutations, true),
    auditLog: text(raw.auditLog) ?? join(homedir(), '.dsh', 'google-workspace', 'audit.log'),
    clientId: text(raw.clientId) ?? text(process.env.DSH_GOOGLE_CLIENT_ID),
    clientSecret: text(raw.clientSecret) ?? text(process.env.DSH_GOOGLE_CLIENT_SECRET),
    clientFile: text(raw.clientFile) ?? defaultClientFile(),
    port: int(raw.port, 1024, 65535) ?? DEFAULT_PORT,
    scopes: scopes.length > 0 ? scopes : DEFAULT_SCOPES,
    tokenFile:
      text(raw.tokenFile) ?? join(homedir(), '.dsh', 'google-workspace', 'grant.json'),
    maxChars: int(raw.maxChars, 1000, 200000) ?? 20000,
    timeoutMs: int(raw.timeoutMs, 1000, 120000) ?? 30000,
    authWaitMin: int(raw.authWaitMin, 1, 60) ?? 15,
  };
}
