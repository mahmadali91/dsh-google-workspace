/**
 * Хранение OAuth-гранта: запись credentials, если сервис доступен, иначе файл 0600.
 *
 * @module dsh-google-workspace/store
 */
import { chmod, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Пара «владелец/id» записи credentials; владелец — имя этого плагина. */
export const RECORD_KEY = 'dsh-google-workspace/default';

/**
 * Доступ к сохранённому гранту.
 * @param ctx контекст хоста (ctx.get('credentials') может отсутствовать).
 * @param cfg нормализованная конфигурация.
 */
export function createStore(ctx, cfg) {
  let service;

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
        const record = await credentialsService.readRecord(RECORD_KEY);
        if (record && record.payload && typeof record.payload === 'object') return record.payload;
      } catch {
        // Падение сервиса не должно отнимать доступ у файлового пути.
      }
    }
    try {
      const raw = await readFile(cfg.tokenFile, 'utf8');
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
        await credentialsService.modifyRecord(RECORD_KEY, async () => ({
          kind: 'grant',
          payload,
        }));
        return 'credentials';
      } catch {
        // Переходим к файлу: вход важнее способа хранения.
      }
    }
    await mkdir(dirname(cfg.tokenFile), { recursive: true });
    await writeFile(cfg.tokenFile, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 });
    try {
      await chmod(cfg.tokenFile, 0o600);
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
        await credentialsService.deleteRecord(RECORD_KEY);
      } catch {
        // Удаление из файла ниже остаётся запасным путём.
      }
    }
    try {
      await unlink(cfg.tokenFile);
    } catch {
      // Файла может не быть — это не ошибка.
    }
  }

  return { read, write, clear };
}
