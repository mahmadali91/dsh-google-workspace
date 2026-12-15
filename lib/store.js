/**
 * Хранение OAuth-гранта: запись credentials, если сервис доступен, иначе файл 0600.
 *
 * @module dsh-google-workspace/store
 */
import { chmod, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Пара «владелец/id» записи credentials; владелец — имя этого плагина. */
export const RECORD_KEY = 'dsh-google-workspace/default';

/** Ключ записи credentials для выбранного профиля аккаунта. */
export function recordKey(cfg) {
  const profile = typeof cfg?.profile === 'string' && /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(cfg.profile) ? cfg.profile : 'default';
  return 'dsh-google-workspace/' + profile;
}

/** Файл гранта для выбранного профиля аккаунта. */
export function grantFile(cfg) {
  const profile = typeof cfg?.profile === 'string' && /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(cfg.profile) ? cfg.profile : 'default';
  const base = cfg?.tokenFile;
  if (profile === 'default' || typeof base !== 'string' || base === '') return base;
  return /\.json$/i.test(base) ? base.replace(/\.json$/i, '.' + profile + '.json') : base + '.' + profile;
}

/**
 * Доступ к сохранённому гранту.
 * @param ctx контекст хоста (ctx.get('credentials') может отсутствовать).
 * @param cfg нормализованная конфигурация.
 */
export function createStore(ctx, cfg) {
  let service;
  const key = recordKey(cfg);
  const file = grantFile(cfg);

  /** Ленивый поиск сервиса credentials: профиль может его не содержать. */
  function credentials() {
    if (service !== undefined) return service;
    try {
      service = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined;
    } catch {
      service = undefined;
    }
    return service;
  }

  /** Читает грант; отсутствие данных — это undefined, а не ошибка. */
  async function read() {
    const credentialsService = credentials();
    if (credentialsService && typeof credentialsService.readRecord === 'function') {
      try {
        const record = await credentialsService.readRecord(key);
        if (record && record.payload && typeof record.payload === 'object') return record.payload;
      } catch {
        // Падение сервиса не должно отнимать доступ у файлового пути.
      }
    }
    try {
      const raw = await readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed !== null && typeof parsed === 'object' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  /** Записывает грант; возвращает место сохранения для отчёта пользователю. */
  async function write(payload) {
    const credentialsService = credentials();
    if (credentialsService && typeof credentialsService.modifyRecord === 'function') {
      try {
        await credentialsService.modifyRecord(key, async () => ({
          kind: 'grant',
          payload,
        }));
        return 'credentials';
      } catch {
        // Переходим к файлу: вход важнее способа хранения.
      }
    }
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 });
    try {
      await chmod(file, 0o600);
    } catch {
      // Права могли быть заданы платформой; содержимое уже записано.
    }
    return 'file';
  }

  /** Удаляет грант из обоих хранилищ. */
  async function clear() {
    const credentialsService = credentials();
    if (credentialsService && typeof credentialsService.deleteRecord === 'function') {
      try {
        await credentialsService.deleteRecord(key);
      } catch {
        // Удаление из файла ниже остаётся запасным путём.
      }
    }
    try {
      await unlink(file);
    } catch {
      // Файла может не быть — это не ошибка.
    }
  }

  return { read, write, clear };
}
