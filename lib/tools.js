/**
 * Определения инструментов, которые плагин отдаёт модели.
 *
 * @module dsh-google-workspace/tools
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import { appendPrefix, documentEndIndex, flattenDocument } from './text.js';
import { messageText, summarizeMessage } from './gmail.js';
import { EXPORT_TYPES } from './google.js';
import { DOC_MIME, SHEET_MIME, documentUrl, spreadsheetUrl } from './google.js';

/** Schema канонического значения: набор полей у инструментов разный. */
const anyObject = { type: 'object', additionalProperties: true };

/** Ячейка таблицы: строка, число, логическое значение или пусто. */
const scalar = {
  oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' }],
};

/** Двумерный массив строк для записи в таблицу. */
const matrix = { type: 'array', items: { type: 'array', items: scalar } };

/** Собирает JSON Schema объекта. */
function objectSchema(properties, required) {
  const schema = { type: 'object', properties };
  if (Array.isArray(required) && required.length > 0) schema.required = required;
  return schema;
}

/** Текстовое представление результата: пустые строки отбрасываются. */
function text(lines) {
  return [{ type: 'text', text: lines.filter((line) => typeof line === 'string' && line !== '').join('\n') }];
}

/** Отбрасывает пустые значения из аргументов и обрезает пробелы у строк. */
function stringArg(args, key) {
  const value = args[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** Обязательный строковый аргумент с понятной ошибкой. */
function requiredString(args, key, label) {
  const value = stringArg(args, key);
  if (value === undefined) throw new Error('Нужен параметр ' + key + ': ' + label);
  return value;
}

/** Принимает id файла или ссылку на документ/таблицу и возвращает id. */
export function fileIdOf(value) {
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (raw === '') return undefined;
  const fromPath = raw.match(/\/d\/([A-Za-z0-9_-]{10,})/);
  if (fromPath) return fromPath[1];
  const fromQuery = raw.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (fromQuery) return fromQuery[1];
  return raw;
}

/** Обязательный id файла: принимает и id, и ссылку из браузера. */
function requiredFileId(args, key, label) {
  const value = fileIdOf(args[key]);
  if (value === undefined) {
    throw new Error('Нужен параметр ' + key + ': ' + label + ' — id файла или ссылка на него.');
  }
  return value;
}

const FILE_ID_DESCRIPTION = 'Id файла или ссылка на него из браузера.';

/**
 * Приводит аргумент values к двумерному массиву скаляров.
 * Одномерный массив трактуется как одна строка; объекты и массивы в ячейке — ошибка.
 */
export function normalizeValues(input) {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error('Параметр values должен быть непустым массивом: список строк, каждая строка — список ячеек.');
  }
  const rows = Array.isArray(input[0]) ? input : [input];
  return rows.map((row) => {
    if (!Array.isArray(row)) throw new Error('Каждая строка values должна быть массивом ячеек.');
    return row.map((cell) => {
      if (cell === null || cell === undefined) return '';
      if (typeof cell === 'string' || typeof cell === 'number' || typeof cell === 'boolean') return cell;
      throw new Error('Ячейка values должна быть строкой, числом, логическим значением или null.');
    });
  });
}

/** Нормализует A1-диапазон; пустая строка означает запасное значение. */
export function toRange(range, fallback) {
  if (typeof range === 'string' && range.trim() !== '') return range.trim();
  if (typeof fallback === 'string' && fallback.trim() !== '') return fallback.trim();
  throw new Error('Нужен параметр range: A1-диапазон или имя листа, например «Лист1!A1:C10».');
}

/** Список листов для отчёта. */
function tabList(spreadsheet) {
  const sheets = Array.isArray(spreadsheet?.sheets) ? spreadsheet.sheets : [];
  return sheets.map((sheet, index) => ({
    index: index + 1,
    title: sheet?.properties?.title,
    rows: sheet?.properties?.gridProperties?.rowCount,
    columns: sheet?.properties?.gridProperties?.columnCount,
  }));
}

/** Режим отображения значений Google Sheets по имени режима инструмента. */
function renderOption(mode) {
  if (mode === 'unformatted') return 'UNFORMATTED_VALUE';
  if (mode === 'formulas') return 'FORMULA';
  return 'FORMATTED_VALUE';
}

/** Режим ввода значений: USER_ENTERED разбирает «=A1+1» как формулу. */
function inputOption(mode) {
  return mode === 'RAW' ? 'RAW' : 'USER_ENTERED';
}

const CONFIRM_TARGET =
  'Изменение необратимо без истории версий Google, поэтому сначала убедитесь, что id или ссылка указывают на нужный файл.';

/** Дата в формате YYYY-MM-DD со сдвигом назад на days дней. */
export function isoDaysAgo(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const pad = (value) => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

/** Рабочая папка сессии или текущий каталог хоста. */
function sessionCwd(exec) {
  return exec?.agent?.session?.header?.cwd ?? process.cwd();
}

/** Абсолютный путь: относительный считается от рабочей папки сессии. */
export function resolveLocalPath(value, exec) {
  return isAbsolute(value) ? value : join(sessionCwd(exec), value);
}

/** Имя файла без разделителей пути и запрещённых символов. */
export function sanitizeName(name) {
  return basename(String(name)).replace(/[\\/:*?"<>|]/g, '_');
}

const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.zip': 'application/zip',
  '.docx': EXPORT_TYPES.docx,
  '.xlsx': EXPORT_TYPES.xlsx,
  '.doc': 'application/msword',
  '.xls': 'application/vnd.ms-excel',
  '.mp4': 'video/mp4',
};

/** MIME-тип по расширению файла. */
export function mimeFromName(name) {
  return MIME_BY_EXT[extname(String(name)).toLowerCase()] ?? 'application/octet-stream';
}

/** Часовой пояс хоста для событий календаря. */
export function hostTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Смещение хоста в виде +03:00. */
function hostOffset() {
  const minutes = -new Date().getTimezoneOffset();
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return sign + hh + ':' + mm;
}

/** Приводит дату или ISO-время к RFC3339, который ждёт Calendar API. */
export function toRfc3339(value) {
  const text = String(value).trim();
  if (text.match(/^\d{4}-\d{2}-\d{2}$/)) return text + 'T00:00:00' + hostOffset();
  return text;
}

/** Конец события по умолчанию: +1 час для времени, +1 день для даты. */
export function defaultEventEnd(start, allDay) {
  const text = String(start).trim();
  if (allDay) {
    const date = new Date(text + 'T00:00:00');
    date.setDate(date.getDate() + 1);
    const pad = (value) => String(value).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return new Date(date.getTime() + 3600 * 1000).toISOString();
}

/** Тема письма в RFC 2047, если в ней есть не-ASCII. */
function encodeHeaderValue(value) {
  const text = String(value);
  return text.match(/^[\x20-\x7E]*$/) ? text : '=?UTF-8?B?' + Buffer.from(text, 'utf8').toString('base64') + '?=';
}

/** Готовит письмо в формате RFC 2822 и кодирует его для Gmail API. */
export function buildRawMessage({ to, cc, subject, body }) {
  const lines = ['To: ' + to];
  if (typeof cc === 'string' && cc.trim() !== '') lines.push('Cc: ' + cc.trim());
  lines.push('Subject: ' + encodeHeaderValue(subject));
  lines.push('MIME-Version: 1.0');
  lines.push('Content-Type: text/plain; charset=UTF-8');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  const encoded = Buffer.from(String(body), 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
  lines.push(encoded);
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

/** Формат экспорта по умолчанию для файла Google. */
export function defaultExportFor(mime) {
  if (mime.includes('spreadsheet')) return 'xlsx';
  if (mime.includes('presentation')) return 'pdf';
  if (mime.includes('document')) return 'docx';
  return 'pdf';
}

/**
 * Собирает список определений инструментов.
 * @param deps нормализованная конфигурация, OAuth и клиент Google API.
 */
export function buildTools({ cfg, oauth, google }) {
  const definitions = [
    {
      name: 'gws_auth',
      description:
        'Доступ к Google Docs и Sheets. action=status показывает, под каким аккаунтом выполнен вход; action=start даёт ссылку согласия Google; action=forget удаляет сохранённый доступ.',
      parameters: objectSchema(
        {
          action: {
            type: 'string',
            enum: ['start', 'status', 'forget'],
            description: 'start — начать вход, status — проверить доступ, forget — удалить доступ.',
          },
        },
        ['action'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'start') {
            return text([
              'Откройте ссылку и подтвердите доступ к Google Docs и Sheets:',
              value.url,
              '',
              'Ссылка действует ' + value.waitMinutes + ' мин. После подтверждения напишите «готово» — я проверю вход.' +
                (value.reused ? ' Это та же ссылка, что была выдана раньше.' : ''),
            ]);
          }
          if (value.action === 'forget') {
            return text(['Сохранённый доступ удалён. Для новой работы нужен новый вход: gws_auth action=start.']);
          }
          if (value.authorized === true) {
            const missing = Array.isArray(value.missingScopes) ? value.missingScopes : [];
            return text([
              'Вход выполнен' + (value.email ? ': ' + value.email : '') + '.',
              missing.length > 0
                ? 'Не хватает разрешений: ' +
                  missing
                    .map((scope) => String(scope).replace('https://www.googleapis.com/auth/', ''))
                    .join(', ') +
                  '. Выполните gws_auth action=forget, затем action=start, чтобы подтвердить их.'
                : '',
              value.verified === false ? 'Проверка у Google не удалась, но сохранённый доступ на месте.' : '',
              value.obtainedAt ? 'Доступ получен: ' + value.obtainedAt : '',
            ]);
          }
          return text([
            'Доступ к Google ещё не выдан.',
            value.pendingAuth === true ? 'Сейчас открыт вход: подтвердите доступ по выданной ссылке.' : '',
            value.hint ?? '',
          ]);
        },
      },
      async execute(args, exec) {
        const action = requiredString(args, 'action', 'start, status или forget');
        if (action === 'start') {
          const info = await oauth.start();
          return {
            action: 'start',
            url: info.url,
            redirectUri: info.redirectUri,
            waitMinutes: info.waitMinutes,
            reused: info.reused === true,
          };
        }
        if (action === 'forget') {
          await oauth.forget();
          return { action: 'forget', authorized: false };
        }
        if (action !== 'status') throw new Error('Неизвестное действие: ' + action);
        return { action: 'status', ...(await oauth.status(exec?.signal)) };
      },
    },
    {
      name: 'gdrive_search',
      description:
        'Ищет документы Google Docs и таблицы Google Sheets по названию и возвращает id, ссылки и время изменения. Нужен, когда известен только заголовок файла.',
      parameters: objectSchema({
        query: { type: 'string', description: 'Часть названия файла; пустая строка — последние изменённые файлы.' },
        type: { type: 'string', enum: ['any', 'doc', 'sheet'], description: 'Тип файла: doc, sheet или any (по умолчанию).' },
        limit: { type: 'integer', description: 'Сколько файлов вернуть, 1-50 (по умолчанию 20).' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Ничего не найдено. Измените запрос или проверьте доступ к файлу.']);
          return text([
            'Найдено ' + value.count + ':',
            ...value.files.map(
              (file) =>
                '- ' +
                (file.type === 'sheet' ? 'таблица' : 'документ') +
                ' «' +
                file.name +
                '» — ' +
                file.id +
                (file.modifiedTime ? ' — ' + file.modifiedTime : '') +
                (file.webViewLink ? ' — ' + file.webViewLink : ''),
            ),
          ]);
        },
      },
      async execute(args, exec) {
        const query = stringArg(args, 'query') ?? '';
        const type = stringArg(args, 'type') ?? 'any';
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 50) : 20;
        const clauses = ['trashed = false'];
        if (type === 'doc') clauses.push("mimeType = '" + DOC_MIME + "'");
        else if (type === 'sheet') clauses.push("mimeType = '" + SHEET_MIME + "'");
        else clauses.push("(mimeType = '" + DOC_MIME + "' or mimeType = '" + SHEET_MIME + "')");
        if (query !== '') clauses.push("name contains '" + query.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'");
        const payload = await google.searchFiles(clauses.join(' and '), limit, exec?.signal);
        const files = (Array.isArray(payload.files) ? payload.files : []).map((file) => ({
          id: file.id,
          name: file.name,
          type: file.mimeType === SHEET_MIME ? 'sheet' : 'doc',
          modifiedTime: file.modifiedTime,
          webViewLink: file.webViewLink,
        }));
        return { count: files.length, files };
      },
    },
    {
      name: 'gdoc_read',
      description:
        'Читает документ Google Docs как обычный текст: абзацы и таблицы построчно, изображения как [изображение]. Колонтитулы, сноски и вкладки не читаются.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          maxChars: { type: 'integer', description: 'Предел длины текста, 1000-200000 (по умолчанию из настроек).' },
        },
        ['fileId'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const limit = Number.isFinite(value.maxChars) ? value.maxChars : cfg.maxChars;
          return text([
            'Документ «' + value.title + '» (' + value.length + ' символов' + (value.truncated ? ', показано ' + limit : '') + '):',
            value.url,
            '',
            value.text,
            value.truncated ? '\n[текст обрезан: повторите с большим maxChars]' : '',
          ]);
        },
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'документ Google Docs');
        const maxChars = Number.isInteger(args.maxChars) ? Math.min(Math.max(args.maxChars, 1000), 200000) : cfg.maxChars;
        const document = await google.getDocument(fileId, exec?.signal);
        const flat = flattenDocument(document, maxChars);
        return {
          documentId: document.documentId ?? fileId,
          title: typeof document.title === 'string' ? document.title : '',
          url: documentUrl(document.documentId ?? fileId),
          maxChars,
          length: flat.length,
          truncated: flat.truncated,
          text: flat.text,
        };
      },
    },
    {
      name: 'gdoc_append',
      description:
        'Дописывает текст в конец документа Google Docs отдельным абзацем, не трогая существующее содержимое.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          text: { type: 'string', description: 'Текст для добавления; переводы строк сохраняются.' },
        },
        ['fileId', 'text'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) =>
          text(['Дописано ' + value.chars + ' символов в документ «' + value.title + '» отдельным абзацем.', value.url]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'документ Google Docs');
        const body = requiredString(args, 'text', 'текст для добавления');
        const document = await google.getDocument(fileId, exec?.signal);
        const index = documentEndIndex(document);
        const prefix = appendPrefix(document);
        await google.batchUpdateDocument(fileId, [{ insertText: { location: { index }, text: prefix + body } }], exec?.signal);
        return {
          documentId: fileId,
          title: typeof document.title === 'string' ? document.title : '',
          url: documentUrl(fileId),
          chars: body.length,
          newParagraph: prefix !== '',
        };
      },
    },
    {
      name: 'gdoc_replace',
      description:
        'Заменяет все вхождения текста в документе Google Docs — удобно для правки формулировок и подстановки значений в шаблон. ' +
        CONFIRM_TARGET,
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          find: { type: 'string', description: 'Искомый текст.' },
          replace: { type: 'string', description: 'Замена; пустая строка удаляет вхождения.' },
          matchCase: { type: 'boolean', description: 'Учитывать регистр (по умолчанию true).' },
        },
        ['fileId', 'find', 'replace'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) =>
          text([
            'Заменено вхождений: ' + value.occurrencesChanged + '.',
            value.occurrencesChanged === 0 ? 'Совпадений не найдено — проверьте регистр и точный текст.' : '',
            value.url,
          ]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'документ Google Docs');
        const find = requiredString(args, 'find', 'искомый текст');
        const replace = typeof args.replace === 'string' ? args.replace : '';
        const matchCase = args.matchCase !== false;
        const result = await google.batchUpdateDocument(
          fileId,
          [{ replaceAllText: { containsText: { text: find, matchCase }, replaceText: replace } }],
          exec?.signal,
        );
        const reply = Array.isArray(result.replies) ? result.replies[0] : undefined;
        const changed = reply?.replaceAllText?.occurrencesChanged;
        return {
          documentId: fileId,
          url: documentUrl(fileId),
          occurrencesChanged: Number.isFinite(changed) ? changed : 0,
        };
      },
    },
    {
      name: 'gdoc_create',
      description: 'Создаёт новый документ Google Docs на аккаунте пользователя и, если передан текст, сразу наполняет его.',
      parameters: objectSchema(
        {
          title: { type: 'string', description: 'Заголовок нового документа.' },
          text: { type: 'string', description: 'Начальный текст документа (необязательно).' },
        },
        ['title'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Создан документ «' + value.title + '»:', value.url]),
      },
      async execute(args, exec) {
        const title = requiredString(args, 'title', 'заголовок документа');
        const body = typeof args.text === 'string' ? args.text : '';
        const file = await google.createFile(title, DOC_MIME, exec?.signal);
        if (body !== '') {
          await google.batchUpdateDocument(file.id, [{ insertText: { location: { index: 1 }, text: body } }], exec?.signal);
        }
        return {
          documentId: file.id,
          title,
          url: file.webViewLink ?? documentUrl(file.id),
          chars: body.length,
        };
      },
    },
    {
      name: 'gsheet_read',
      description:
        'Читает таблицу Google Sheets: без range возвращает список листов и их размеры, с range — значения ячеек (форматированные, без формата или с формулами).',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          range: { type: 'string', description: 'A1-диапазон или имя листа, например «Лист1!A1:D20»; без него вернётся список листов.' },
          render: { type: 'string', enum: ['formatted', 'unformatted', 'formulas'], description: 'Вид значений: formatted (по умолчанию), unformatted, formulas.' },
        },
        ['fileId'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const header = ['Таблица «' + value.title + '»:', value.url, ''];
          if (value.range === undefined) {
            return text([
              ...header,
              'Листы:',
              ...value.tabs.map((tab) => '- ' + tab.index + '. ' + tab.title + ' — ' + tab.rows + ' строк × ' + tab.columns + ' столбцов'),
              '',
              'Укажите range, чтобы прочитать значения.',
            ]);
          }
          const rows = value.values ?? [];
          return text([
            ...header,
            'Диапазон ' + value.range + ' — ' + rows.length + ' строк:',
            ...rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join(' | ')),
          ]);
        },
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'таблица Google Sheets');
        const range = stringArg(args, 'range');
        const mode = stringArg(args, 'render') ?? 'formatted';
        const meta = await google.getSpreadsheet(fileId, exec?.signal);
        const result = {
          spreadsheetId: fileId,
          title: typeof meta.properties?.title === 'string' ? meta.properties.title : '',
          url: spreadsheetUrl(fileId),
          tabs: tabList(meta),
          range: undefined,
          values: undefined,
        };
        if (range === undefined) return result;
        const values = await google.getValues(fileId, range, renderOption(mode), exec?.signal);
        result.range = typeof values.range === 'string' ? values.range : range;
        result.values = Array.isArray(values.values) ? values.values : [];
        return result;
      },
    },
    {
      name: 'gsheet_write',
      description:
        'Записывает значения в таблицу Google Sheets. range задаёт левый верхний угол и ожидаемый размер; ' +
        'записываются ровно размеры values, ячейки вне их не меняются. ' +
        CONFIRM_TARGET,
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          range: { type: 'string', description: 'Левый верхний угол и размер, например «Лист1!A2:C2».' },
          values: matrix,
          mode: { type: 'string', enum: ['USER_ENTERED', 'RAW'], description: 'USER_ENTERED (по умолчанию) разбирает формулы и числа; RAW пишет как есть.' },
        },
        ['fileId', 'range', 'values'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) =>
          text([
            'Записано в «' + value.title + '»: ' + value.updatedRows + ' строк × ' + value.updatedColumns + ' столбцов (' + value.updatedCells + ' ячеек).',
            'Диапазон: ' + value.updatedRange,
            value.url,
          ]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'таблица Google Sheets');
        const range = toRange(args.range, undefined);
        const values = normalizeValues(args.values);
        const mode = stringArg(args, 'mode') ?? 'USER_ENTERED';
        const meta = await google.getSpreadsheet(fileId, exec?.signal);
        const updated = await google.updateValues(fileId, range, values, inputOption(mode), exec?.signal);
        return {
          spreadsheetId: fileId,
          title: typeof meta.properties?.title === 'string' ? meta.properties.title : '',
          url: spreadsheetUrl(fileId),
          updatedRange: typeof updated.updatedRange === 'string' ? updated.updatedRange : range,
          updatedRows: Number.isFinite(updated.updatedRows) ? updated.updatedRows : values.length,
          updatedColumns: Number.isFinite(updated.updatedColumns) ? updated.updatedColumns : values[0].length,
          updatedCells: Number.isFinite(updated.updatedCells) ? updated.updatedCells : 0,
        };
      },
    },
    {
      name: 'gsheet_append',
      description:
        'Добавляет строки в конец заполненной части листа Google Sheets. Новые строки встают после последней строки с данными, существующие не перезаписываются.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          range: { type: 'string', description: 'Лист или A1-диапазон для поиска последней строки, например «Лист1»; по умолчанию первый лист.' },
          values: matrix,
          mode: { type: 'string', enum: ['USER_ENTERED', 'RAW'], description: 'USER_ENTERED (по умолчанию) разбирает формулы и числа; RAW пишет как есть.' },
        },
        ['fileId', 'values'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) =>
          text([
            'Добавлено ' + value.addedRows + ' строк в «' + value.title + '».',
            'Диапазон: ' + value.updatedRange,
            value.url,
          ]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'таблица Google Sheets');
        const values = normalizeValues(args.values);
        const mode = stringArg(args, 'mode') ?? 'USER_ENTERED';
        const meta = await google.getSpreadsheet(fileId, exec?.signal);
        const firstTab = meta.sheets?.[0]?.properties?.title;
        const range = toRange(args.range, typeof firstTab === 'string' ? firstTab : undefined);
        const updated = await google.appendValues(fileId, range, values, inputOption(mode), exec?.signal);
        const updates = updated.updates ?? {};
        return {
          spreadsheetId: fileId,
          title: typeof meta.properties?.title === 'string' ? meta.properties.title : '',
          url: spreadsheetUrl(fileId),
          updatedRange: typeof updates.updatedRange === 'string' ? updates.updatedRange : range,
          addedRows: Number.isFinite(updates.updatedRows) ? updates.updatedRows : values.length,
          updatedCells: Number.isFinite(updates.updatedCells) ? updates.updatedCells : 0,
        };
      },
    },
    {
      name: 'gsheet_create',
      description: 'Создаёт новую таблицу Google Sheets на аккаунте пользователя, при необходимости с заданными листами.',
      parameters: objectSchema(
        {
          title: { type: 'string', description: 'Название новой таблицы.' },
          sheetTitles: { type: 'array', items: { type: 'string' }, description: 'Названия листов; без них Google создаст лист по умолчанию.' },
        },
        ['title'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) =>
          text([
            'Создана таблица «' + value.title + '».',
            ...value.tabs.map((tab) => '- ' + tab.index + '. ' + tab.title),
            value.url,
          ]),
      },
      async execute(args, exec) {
        const title = requiredString(args, 'title', 'название таблицы');
        const sheetTitles = Array.isArray(args.sheetTitles)
          ? args.sheetTitles.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
          : [];
        const created = await google.createSpreadsheet(title, sheetTitles, exec?.signal);
        return {
          spreadsheetId: created.spreadsheetId,
          title: typeof created.properties?.title === 'string' ? created.properties.title : title,
          url: spreadsheetUrl(created.spreadsheetId),
          tabs: tabList(created),
        };
      },
    },
    {
      name: 'gmail_search',
      description:
        'Ищет письма в Gmail запросом в его синтаксисе (from:, subject:, newer_than:7d, is:unread) и возвращает отправителя, тему, дату и начало текста.',
      parameters: objectSchema(
        {
          query: { type: 'string', description: 'Запрос Gmail, например «from:ozon subject:отчёт newer_than:30d».' },
          limit: { type: 'integer', description: 'Сколько писем вернуть, 1-20 (по умолчанию 10).' },
        },
        ['query'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Писем по запросу не найдено. Измените запрос или период.']);
          return text([
            'Найдено ' + value.count + ':',
            ...value.messages.map(
              (letter) =>
                '- ' +
                (letter.unread ? '[непрочитано] ' : '') +
                (letter.date ? letter.date + ' — ' : '') +
                (letter.from ? 'от ' + letter.from + ' — ' : '') +
                '«' + letter.subject + '» — ' + letter.id,
            ),
          ]);
        },
      },
      async execute(args, exec) {
        const query = requiredString(args, 'query', 'запрос Gmail');
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 20) : 10;
        const found = await google.searchMessages(query, limit, exec?.signal);
        const ids = (Array.isArray(found.messages) ? found.messages : [])
          .map((message) => (typeof message?.id === 'string' ? message.id : undefined))
          .filter((id) => id !== undefined);
        const messages = [];
        for (const id of ids) {
          const message = await google.getMessage(id, 'metadata', exec?.signal);
          messages.push(summarizeMessage(message, id));
        }
        return { count: messages.length, messages };
      },
    },
    {
      name: 'gmail_read',
      description:
        'Читает письмо Gmail целиком: отправитель, тема, дата и текст (HTML приводится к обычному тексту, вложения не раскрываются).',
      parameters: objectSchema(
        {
          messageId: { type: 'string', description: 'Id письма из gmail_search.' },
          maxChars: { type: 'integer', description: 'Предел длины текста, 500-200000 (по умолчанию 20000).' },
        },
        ['messageId'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) =>
          text([
            'Письмо «' + value.subject + '»',
            value.from ? 'От: ' + value.from : '',
            value.date ? 'Дата: ' + value.date : '',
            value.truncated ? '[текст обрезан: повторите с большим maxChars]' : '',
            '',
            value.text,
          ]),
      },
      async execute(args, exec) {
        const messageId = requiredString(args, 'messageId', 'id письма из gmail_search');
        const maxChars = Number.isInteger(args.maxChars) ? Math.min(Math.max(args.maxChars, 500), 200000) : cfg.maxChars;
        const message = await google.getMessage(messageId, 'full', exec?.signal);
        const full = messageText(message.payload);
        const card = summarizeMessage(message, messageId);
        return {
          id: card.id,
          from: card.from,
          subject: card.subject,
          date: card.date,
          length: full.length,
          truncated: full.length > maxChars,
          text: full.length > maxChars ? full.slice(0, maxChars) : full,
        };
      },
    },
    {
      name: 'gmail_labels',
      description: 'Показывает ярлыки Gmail (системные и пользовательские), чтобы строить запросы вида label:имя.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Ярлыки:', ...value.labels.map((label) => '- ' + label.name + (label.type === 'system' ? ' (системный)' : ''))]),
      },
      async execute(args, exec) {
        const payload = await google.listLabels(exec?.signal);
        const labels = (Array.isArray(payload.labels) ? payload.labels : []).map((label) => ({
          id: label.id,
          name: label.name,
          type: label.type,
        }));
        return { count: labels.length, labels };
      },
    },
    {
      name: 'gmail_send',
      description:
        'Отправляет письмо с вашего адреса Gmail. Тема и текст кодируются в UTF-8, вложения не поддерживаются. Вызов необратим: письмо уходит сразу.',
      parameters: objectSchema(
        {
          to: { type: 'string', description: 'Адрес получателя (несколько — через запятую).' },
          subject: { type: 'string', description: 'Тема письма.' },
          body: { type: 'string', description: 'Текст письма (обычный текст).' },
          cc: { type: 'string', description: 'Копия, необязательно.' },
        },
        ['to', 'subject', 'body'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Письмо отправлено: ' + value.to + ' — «' + value.subject + '» (id ' + value.id + ').']),
      },
      async execute(args, exec) {
        const to = requiredString(args, 'to', 'адрес получателя');
        const subject = requiredString(args, 'subject', 'тема письма');
        const body = typeof args.body === 'string' ? args.body : '';
        const cc = stringArg(args, 'cc');
        const raw = buildRawMessage({ to, cc, subject, body });
        const sent = await google.sendMessage(raw, exec?.signal);
        return { id: typeof sent.id === 'string' ? sent.id : '', to, subject };
      },
    },
    {
      name: 'calendar_events',
      description:
        'Показывает события основного календаря Google за период или по текстовому запросу. Без периода возвращает ближайшие 7 дней.',
      parameters: objectSchema({
        from: { type: 'string', description: 'Начало периода, ISO (2026-12-05T00:00:00+03:00) или дата 2026-12-05; по умолчанию сейчас.' },
        to: { type: 'string', description: 'Конец периода; по умолчанию через 7 дней.' },
        query: { type: 'string', description: 'Поиск по названию или месту события.' },
        limit: { type: 'integer', description: 'Сколько событий вернуть, 1-50 (по умолчанию 25).' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Событий за период нет.']);
          return text([
            'События (' + value.count + '):',
            ...value.events.map(
              (event) =>
                '- ' +
                (event.start ?? '') +
                ' — ' +
                event.summary +
                (event.location ? ' (' + event.location + ')' : '') +
                ' — ' + event.id,
            ),
          ]);
        },
      },
      async execute(args, exec) {
        const from = stringArg(args, 'from') ?? new Date().toISOString();
        const to = stringArg(args, 'to') ?? new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 50) : 25;
        const params = {
          timeMin: toRfc3339(from),
          timeMax: toRfc3339(to),
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: String(limit),
        };
        const query = stringArg(args, 'query');
        if (query !== undefined) params.q = query;
        const payload = await google.listEvents('primary', params, exec?.signal);
        const events = (Array.isArray(payload.items) ? payload.items : []).map((event) => ({
          id: event.id,
          summary: typeof event.summary === 'string' ? event.summary : '(без названия)',
          start: event.start?.dateTime ?? event.start?.date,
          end: event.end?.dateTime ?? event.end?.date,
          location: event.location,
        }));
        return { count: events.length, events };
      },
    },
    {
      name: 'calendar_create_event',
      description: 'Создаёт событие в основном календаре Google. Время — ISO с часовым поясом, либо дата для события на весь день.',
      parameters: objectSchema(
        {
          summary: { type: 'string', description: 'Название события.' },
          start: { type: 'string', description: 'Начало: 2026-12-06T15:00:00+03:00 или 2026-12-06 для всего дня.' },
          end: { type: 'string', description: 'Конец в том же формате; по умолчанию начало +1 час или +1 день.' },
          description: { type: 'string', description: 'Описание, необязательно.' },
          location: { type: 'string', description: 'Место, необязательно.' },
        },
        ['summary', 'start'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Создано событие «' + value.summary + '» на ' + value.start + '.', value.url ?? '']),
      },
      async execute(args, exec) {
        const summary = requiredString(args, 'summary', 'название события');
        const startRaw = requiredString(args, 'start', 'начало события');
        const allDay = !startRaw.includes('T');
        const endRaw = stringArg(args, 'end') ?? defaultEventEnd(startRaw, allDay);
        const body = {
          summary,
          start: allDay ? { date: startRaw } : { dateTime: startRaw, timeZone: hostTimeZone() },
          end: allDay ? { date: endRaw } : { dateTime: endRaw, timeZone: hostTimeZone() },
        };
        const description = stringArg(args, 'description');
        const location = stringArg(args, 'location');
        if (description !== undefined) body.description = description;
        if (location !== undefined) body.location = location;
        const created = await google.createEvent('primary', body, exec?.signal);
        return {
          id: created.id,
          summary,
          start: startRaw,
          url: created.htmlLink,
        };
      },
    },
    {
      name: 'tasks_lists',
      description: 'Показывает списки задач Google Tasks и их id (для tasks_add и tasks_list).',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Списки задач:', ...value.lists.map((list) => '- ' + list.title + ' — ' + list.id)]),
      },
      async execute(args, exec) {
        const payload = await google.listTaskLists(exec?.signal);
        const lists = (Array.isArray(payload.items) ? payload.items : []).map((item) => ({
          id: item.id,
          title: typeof item.title === 'string' ? item.title : '',
        }));
        return { count: lists.length, lists };
      },
    },
    {
      name: 'tasks_list',
      description: 'Показывает задачи списка Google Tasks. По умолчанию — незакрытые задачи списка по умолчанию.',
      parameters: objectSchema({
        listId: { type: 'string', description: 'Id списка из tasks_lists; по умолчанию @default.' },
        showCompleted: { type: 'boolean', description: 'Показывать выполненные (по умолчанию false).' },
        limit: { type: 'integer', description: 'Сколько задач вернуть, 1-100 (по умолчанию 50).' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Задач нет.']);
          return text([
            'Задачи (' + value.count + '):',
            ...value.tasks.map(
              (task) =>
                '- ' + (task.completed ? '[x] ' : '[ ] ') + task.title + (task.due ? ' — до ' + task.due : '') + ' — ' + task.id,
            ),
          ]);
        },
      },
      async execute(args, exec) {
        const listId = stringArg(args, 'listId') ?? '@default';
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 50;
        const payload = await google.listTasks(
          listId,
          { showCompleted: args.showCompleted === true ? 'true' : 'false', maxResults: String(limit) },
          exec?.signal,
        );
        const tasks = (Array.isArray(payload.items) ? payload.items : []).map((task) => ({
          id: task.id,
          title: typeof task.title === 'string' ? task.title : '',
          due: task.due,
          completed: task.status === 'completed',
        }));
        return { count: tasks.length, tasks };
      },
    },
    {
      name: 'tasks_add',
      description: 'Добавляет задачу в Google Tasks. Срок — дата или ISO-время.',
      parameters: objectSchema(
        {
          title: { type: 'string', description: 'Текст задачи.' },
          notes: { type: 'string', description: 'Заметка к задаче, необязательно.' },
          due: { type: 'string', description: 'Срок: 2026-12-06 или 2026-12-06T18:00:00Z, необязательно.' },
          listId: { type: 'string', description: 'Id списка из tasks_lists; по умолчанию @default.' },
        },
        ['title'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Задача добавлена: «' + value.title + '»' + (value.due ? ' — до ' + value.due : '') + '.']),
      },
      async execute(args, exec) {
        const title = requiredString(args, 'title', 'текст задачи');
        const listId = stringArg(args, 'listId') ?? '@default';
        const body = { title };
        const notes = stringArg(args, 'notes');
        const due = stringArg(args, 'due');
        if (notes !== undefined) body.notes = notes;
        if (due !== undefined) body.due = due.includes('T') ? due : due + 'T00:00:00.000Z';
        const created = await google.createTask(listId, body, exec?.signal);
        return { id: created.id, title, due: body.due };
      },
    },
    {
      name: 'tasks_complete',
      description: 'Закрывает задачу Google Tasks по id из tasks_list.',
      parameters: objectSchema(
        {
          taskId: { type: 'string', description: 'Id задачи.' },
          listId: { type: 'string', description: 'Id списка из tasks_lists; по умолчанию @default.' },
        },
        ['taskId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Задача «' + value.title + '» отмечена выполненной.']),
      },
      async execute(args, exec) {
        const taskId = requiredString(args, 'taskId', 'id задачи');
        const listId = stringArg(args, 'listId') ?? '@default';
        const done = await google.completeTask(listId, taskId, exec?.signal);
        return { id: taskId, title: typeof done.title === 'string' ? done.title : '' };
      },
    },
    {
      name: 'contacts_search',
      description: 'Ищет контакты Google по имени, адресу или телефону и возвращает почту и телефоны.',
      parameters: objectSchema({ query: { type: 'string', description: 'Имя, часть адреса или номер.' } }, ['query']),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Контакты не найдены.']);
          return text([
            'Найдено ' + value.count + ':',
            ...value.contacts.map(
              (contact) =>
                '- ' + contact.name + (contact.email ? ' — ' + contact.email : '') + (contact.phone ? ' — ' + contact.phone : ''),
            ),
          ]);
        },
      },
      async execute(args, exec) {
        const query = requiredString(args, 'query', 'имя или адрес');
        const payload = await google.searchContacts(query, exec?.signal);
        const results = Array.isArray(payload.results) ? payload.results : [];
        const contacts = results.map((item) => {
          const person = item?.person ?? {};
          const name = person.names?.[0]?.displayName ?? '';
          return {
            name,
            email: person.emailAddresses?.[0]?.value,
            phone: person.phoneNumbers?.[0]?.value,
          };
        });
        return { count: contacts.length, contacts };
      },
    },
    {
      name: 'drive_upload',
      description: 'Загружает локальный файл в Google Диск и возвращает ссылку. Тип определяется по расширению.',
      parameters: objectSchema(
        {
          path: { type: 'string', description: 'Путь к файлу; относительный считается от рабочей папки сессии.' },
          name: { type: 'string', description: 'Имя на Диске (по умолчанию — имя файла).' },
          folderId: { type: 'string', description: 'Id папки Диска, необязательно.' },
        },
        ['path'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Загружено «' + value.name + '» (' + value.bytes + ' байт):', value.url]),
      },
      async execute(args, exec) {
        const source = resolveLocalPath(requiredString(args, 'path', 'путь к файлу'), exec);
        const data = await readFile(source);
        const meta = {
          name: stringArg(args, 'name') ?? basename(source),
          mimeType: mimeFromName(source),
        };
        const folderId = stringArg(args, 'folderId');
        if (folderId !== undefined) meta.parents = [folderId];
        const created = await google.upload(meta, data, exec?.signal);
        return {
          fileId: created.id,
          name: created.name ?? meta.name,
          bytes: data.length,
          url: created.webViewLink,
        };
      },
    },
    {
      name: 'drive_download',
      description:
        'Скачивает файл с Google Диска на диск компьютера. Документы и таблицы Google экспортируются в docx/xlsx/pdf/csv/text.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: 'Id файла или ссылка на него.' },
          path: { type: 'string', description: 'Куда сохранить; по умолчанию рабочая папка сессии и имя файла.' },
          format: { type: 'string', enum: ['docx', 'xlsx', 'pdf', 'csv', 'txt'], description: 'Формат экспорта для файлов Google Docs/Sheets; по умолчанию подходящий к типу.' },
        },
        ['fileId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Сохранено ' + value.bytes + ' байт в ' + value.path + '.']),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'файл Google Диска');
        const format = stringArg(args, 'format');
        const meta = await google.getFileMeta(fileId, exec?.signal);
        const mime = typeof meta.mimeType === 'string' ? meta.mimeType : '';
        const isGoogle = mime.startsWith('application/vnd.google-apps.');
        let target = stringArg(args, 'path');
        let result;
        if (isGoogle) {
          const exportFormat = format ?? defaultExportFor(mime);
          const exportMime = EXPORT_TYPES[exportFormat];
          if (exportMime === undefined) throw new Error('Для этого типа файла формат экспорта не поддерживается.');
          if (target === undefined) {
            target = join(sessionCwd(exec), sanitizeName(meta.name ?? 'file') + '.' + exportFormat);
          }
          result = await google.download(
            'https://www.googleapis.com/drive/v3/files/' +
              encodeURIComponent(fileId) +
              '/export?mimeType=' +
              encodeURIComponent(exportMime),
            exec?.signal,
          );
        } else {
          if (target === undefined) target = join(sessionCwd(exec), sanitizeName(meta.name ?? basename(fileId)));
          result = await google.download(
            'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media',
            exec?.signal,
          );
        }
        const destination = resolveLocalPath(target, exec);
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, result.data);
        return { fileId, path: destination, bytes: result.data.length, mimeType: result.mimeType };
      },
    },
    {
      name: 'ga4_properties',
      description:
        'Показывает аккаунты Google Analytics 4 и их свойства с id (properties/...). Нужен, чтобы взять propertyId для ga4_report.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Свойства GA4 не найдены. Проверьте, что Analytics Admin API включён и у аккаунта есть доступ к ресурсу.']);
          const lines = ['Аккаунты GA4 (' + value.count + '):'];
          for (const account of value.accounts) {
            lines.push('- ' + account.displayName + ' — ' + account.account);
            for (const property of account.properties) {
              lines.push('    · ' + property.displayName + ' — ' + property.property);
            }
          }
          return text(lines);
        },
      },
      async execute(args, exec) {
        const payload = await google.listAccountSummaries(exec?.signal);
        const accounts = (Array.isArray(payload.accountSummaries) ? payload.accountSummaries : []).map((account) => ({
          account: typeof account.account === 'string' ? account.account : '',
          displayName: typeof account.displayName === 'string' ? account.displayName : '',
          properties: (Array.isArray(account.propertySummaries) ? account.propertySummaries : []).map((property) => ({
            property: typeof property.property === 'string' ? property.property : '',
            displayName: typeof property.displayName === 'string' ? property.displayName : '',
          })),
        }));
        return { count: accounts.length, accounts };
      },
    },
    {
      name: 'ga4_report',
      description:
        'Строит отчёт Google Analytics 4 по свойству: метрики и разрезы за период, либо отчёт в реальном времени. Возвращает строки значений в порядке dimensions, затем metrics.',
      parameters: objectSchema(
        {
          propertyId: { type: 'string', description: 'Id свойства: «properties/123456789» или просто «123456789» (из ga4_properties).' },
          metrics: { type: 'array', items: { type: 'string' }, description: 'Метрики, например ["activeUsers", "sessions"].' },
          dimensions: { type: 'array', items: { type: 'string' }, description: 'Разрезы, например ["date"] или ["sessionSource", "sessionMedium"].' },
          startDate: { type: 'string', description: 'Начало периода: 2026-11-01, today, yesterday, 28daysAgo. По умолчанию 28daysAgo.' },
          endDate: { type: 'string', description: 'Конец периода; по умолчанию today.' },
          limit: { type: 'integer', description: 'Сколько строк вернуть, 1-1000 (по умолчанию 100).' },
          orderBy: { type: 'string', description: 'Имя метрики или разреза для сортировки по убыванию (необязательно).' },
          realtime: { type: 'boolean', description: 'true — отчёт в реальном времени (без дат), false — обычный отчёт.' },
        },
        ['propertyId', 'metrics'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.rowCount === 0) return text(['Строк нет: за период не было данных или выбранные метрики пусты.']);
          const header = [...value.dimensions, ...value.metrics].join(' | ');
          return text([
            (value.realtime ? 'GA4 в реальном времени ' : 'GA4 ') +
              value.propertyId +
              (value.realtime ? '' : ' — ' + value.startDate + ' — ' + value.endDate) +
              ', строк: ' + value.rowCount,
            header,
            ...value.rows.map((row) => row.join(' | ')),
          ]);
        },
      },
      async execute(args, exec) {
        const propertyId = requiredString(args, 'propertyId', 'id свойства GA4');
        const metrics = Array.isArray(args.metrics) ? args.metrics.filter((m) => typeof m === 'string' && m.trim() !== '') : [];
        if (metrics.length === 0) throw new Error('Нужен параметр metrics: хотя бы одна метрика GA4, например activeUsers.');
        const dimensions = Array.isArray(args.dimensions) ? args.dimensions.filter((d) => typeof d === 'string' && d.trim() !== '') : [];
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 1000) : 100;
        const realtime = args.realtime === true;
        const startDate = stringArg(args, 'startDate') ?? '28daysAgo';
        const endDate = stringArg(args, 'endDate') ?? 'today';
        const body = {
          dimensions: dimensions.map((name) => ({ name })),
          metrics: metrics.map((name) => ({ name })),
          limit: String(limit),
        };
        if (!realtime) body.dateRanges = [{ startDate, endDate }];
        const orderBy = stringArg(args, 'orderBy');
        if (orderBy !== undefined) {
          body.orderBys = [metrics.includes(orderBy) ? { metric: { metricName: orderBy }, desc: true } : { dimension: { dimensionName: orderBy }, desc: true }];
        }
        const payload = realtime
          ? await google.runGa4RealtimeReport(propertyId, body, exec?.signal)
          : await google.runGa4Report(propertyId, body, exec?.signal);
        const rows = (Array.isArray(payload.rows) ? payload.rows : []).map((row) => [
          ...(Array.isArray(row.dimensionValues) ? row.dimensionValues.map((v) => (typeof v?.value === 'string' ? v.value : '')) : []),
          ...(Array.isArray(row.metricValues) ? row.metricValues.map((v) => (typeof v?.value === 'string' ? v.value : '')) : []),
        ]);
        const rowCount = Number.isFinite(payload.rowCount) ? payload.rowCount : rows.length;
        return {
          propertyId,
          realtime,
          startDate: realtime ? undefined : startDate,
          endDate: realtime ? undefined : endDate,
          dimensions,
          metrics,
          rowCount,
          rows,
        };
      },
    },
    {
      name: 'gsc_sites',
      description: 'Показывает сайты, подтверждённые в Google Search Console, с уровнем доступа — нужны для gsc_query.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Сайтов в Search Console нет. Добавьте и подтвердите ресурс в Search Console.']);
          return text(['Сайты Search Console (' + value.count + '):', ...value.sites.map((site) => '- ' + site.siteUrl + ' (' + site.permissionLevel + ')')]);
        },
      },
      async execute(args, exec) {
        const payload = await google.listSearchConsoleSites(exec?.signal);
        const sites = (Array.isArray(payload.siteEntry) ? payload.siteEntry : []).map((site) => ({
          siteUrl: typeof site.siteUrl === 'string' ? site.siteUrl : '',
          permissionLevel: typeof site.permissionLevel === 'string' ? site.permissionLevel : '',
        }));
        return { count: sites.length, sites };
      },
    },
    {
      name: 'gsc_query',
      description:
        'Возвращает аналитику поиска Search Console по сайту: клики, показы, CTR и позицию в разрезе запросов, страниц, стран, устройств или дат.',
      parameters: objectSchema(
        {
          siteUrl: { type: 'string', description: 'Адрес сайта из gsc_sites, например «sc-domain:example.com» или «https://example.com/».' },
          startDate: { type: 'string', description: 'Начало периода, YYYY-MM-DD; по умолчанию 28 дней назад.' },
          endDate: { type: 'string', description: 'Конец периода, YYYY-MM-DD; по умолчанию сегодня.' },
          dimensions: { type: 'array', items: { type: 'string' }, description: 'Разрезы: query, page, country, device, date. По умолчанию ["query"].' },
          rowLimit: { type: 'integer', description: 'Сколько строк вернуть, 1-1000 (по умолчанию 100).' },
        },
        ['siteUrl'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Данных нет: за период не было показов или ресурс ещё не накопил статистику.']);
          return text([
            'Search Console ' + value.siteUrl + ' — ' + value.startDate + ' — ' + value.endDate + ', строк: ' + value.count,
            [...value.dimensions, 'клики', 'показы', 'CTR', 'позиция'].join(' | '),
            ...value.rows.map((row) =>
              [...row.keys, String(row.clicks), String(row.impressions), (row.ctr * 100).toFixed(2) + '%', row.position.toFixed(1)].join(' | '),
            ),
          ]);
        },
      },
      async execute(args, exec) {
        const siteUrl = requiredString(args, 'siteUrl', 'адрес сайта из gsc_sites');
        const startDate = stringArg(args, 'startDate') ?? isoDaysAgo(28);
        const endDate = stringArg(args, 'endDate') ?? isoDaysAgo(0);
        const dimensions = Array.isArray(args.dimensions) ? args.dimensions.filter((d) => typeof d === 'string' && d.trim() !== '') : [];
        const rowLimit = Number.isInteger(args.rowLimit) ? Math.min(Math.max(args.rowLimit, 1), 1000) : 100;
        const payload = await google.searchConsoleQuery(
          siteUrl,
          { startDate, endDate, dimensions: dimensions.length > 0 ? dimensions : ['query'], rowLimit },
          exec?.signal,
        );
        const rows = (Array.isArray(payload.rows) ? payload.rows : []).map((row) => ({
          keys: Array.isArray(row.keys) ? row.keys.map((k) => String(k)) : [],
          clicks: Number.isFinite(row.clicks) ? row.clicks : 0,
          impressions: Number.isFinite(row.impressions) ? row.impressions : 0,
          ctr: Number.isFinite(row.ctr) ? row.ctr : 0,
          position: Number.isFinite(row.position) ? row.position : 0,
        }));
        return { siteUrl, startDate, endDate, dimensions: dimensions.length > 0 ? dimensions : ['query'], count: rows.length, rows };
      },
    },
  ];

  // Реестр инструментов требует lossless JSON: undefined-поля недопустимы.
  return definitions.map((definition) => ({
    ...definition,
    async execute(args, exec) {
      const value = await definition.execute(args, exec);
      return value === undefined ? value : JSON.parse(JSON.stringify(value));
    },
  }));
}
