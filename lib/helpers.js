/**
 * Общие помощники инструментов: схемы, разбор аргументов, пути, даты, MIME и письма.
 *
 * @module dsh-google-workspace/helpers
 */
import { basename, extname, isAbsolute, join } from 'node:path';

/** Schema канонического значения: набор полей у инструментов разный. */
export const anyObject = { type: 'object', additionalProperties: true };

/** Ячейка таблицы: строка, число, логическое значение или пусто. */
export const scalar = {
  oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' }],
};

/** Двумерный массив строк для записи в таблицу. */
export const matrix = { type: 'array', items: { type: 'array', items: scalar } };

/** Собирает JSON Schema объекта. */
export function objectSchema(properties, required) {
  const schema = { type: 'object', properties };
  if (Array.isArray(required) && required.length > 0) schema.required = required;
  return schema;
}

/** Текстовое представление результата: пустые строки отбрасываются. */
export function text(lines) {
  return [{ type: 'text', text: lines.filter((line) => typeof line === 'string' && line !== '').join('\n') }];
}

/** Отбрасывает пустые значения из аргументов и обрезает пробелы у строк. */
export function stringArg(args, key) {
  const value = args[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** Обязательный строковый аргумент с понятной ошибкой. */
export function requiredString(args, key, label) {
  const value = stringArg(args, key);
  if (value === undefined) throw new Error('Нужен параметр ' + key + ': ' + label);
  return value;
}

/** Список строк из аргумента-массива или строки через запятую. */
export function stringList(value, split = true) {
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
  }
  if (typeof value === 'string') {
    if (!split) return value.trim() === '' ? [] : [value.trim()];
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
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
export function requiredFileId(args, key, label) {
  const value = fileIdOf(args[key]);
  if (value === undefined) {
    throw new Error('Нужен параметр ' + key + ': ' + label + ' — id файла или ссылка на него.');
  }
  return value;
}

export const FILE_ID_DESCRIPTION = 'Id файла или ссылка на него из браузера.';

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
export function tabList(spreadsheet) {
  const sheets = Array.isArray(spreadsheet?.sheets) ? spreadsheet.sheets : [];
  return sheets.map((sheet, index) => {
    const tab = {
      index: index + 1,
      title: sheet?.properties?.title,
      rows: sheet?.properties?.gridProperties?.rowCount,
      columns: sheet?.properties?.gridProperties?.columnCount,
    };
    if (Number.isInteger(sheet?.properties?.sheetId)) tab.sheetId = sheet.properties.sheetId;
    return tab;
  });
}

/** Режим отображения значений Google Sheets по имени режима инструмента. */
export function renderOption(mode) {
  if (mode === 'unformatted') return 'UNFORMATTED_VALUE';
  if (mode === 'formulas') return 'FORMULA';
  return 'FORMATTED_VALUE';
}

/** Режим ввода значений: USER_ENTERED разбирает «=A1+1» как формулу. */
export function inputOption(mode) {
  return mode === 'RAW' ? 'RAW' : 'USER_ENTERED';
}

export const CONFIRM_TARGET =
  'Изменение необратимо без истории версий Google, поэтому сначала убедитесь, что id или ссылка указывают на нужный файл.';

export const CONFIRM_DELETE = 'Удаление необратимо: восстановить объект из корзины Google уже не получится.';

/** Дата в формате YYYY-MM-DD со сдвигом назад на days дней. */
export function isoDaysAgo(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const pad = (value) => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

/** Рабочая папка сессии или текущий каталог хоста. */
export function sessionCwd(exec) {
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

export const DOC_MIME = 'application/vnd.google-apps.document';
export const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
export const SLIDE_MIME = 'application/vnd.google-apps.presentation';
export const FORM_MIME = 'application/vnd.google-apps.form';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

/** Тип файла Drive по MIME. */
export function driveKind(mime) {
  if (mime === DOC_MIME) return 'doc';
  if (mime === SHEET_MIME) return 'sheet';
  if (mime === SLIDE_MIME) return 'slide';
  if (mime === FORM_MIME) return 'form';
  if (mime === FOLDER_MIME) return 'folder';
  if (mime === 'application/pdf') return 'pdf';
  if (String(mime).startsWith('image/')) return 'image';
  if (String(mime).startsWith('text/') || mime === 'application/json') return 'text';
  if (String(mime).startsWith('application/vnd.google-apps.')) return 'google';
  return 'file';
}

export const MIME_BY_EXT = {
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
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.doc': 'application/msword',
  '.xls': 'application/vnd.ms-excel',
  '.ppt': 'application/vnd.ms-powerpoint',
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
export function hostOffset() {
  const minutes = -new Date().getTimezoneOffset();
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return sign + hh + ':' + mm;
}

/** Приводит дату или ISO-время к RFC3339, который ждёт Calendar API. */
export function toRfc3339(value) {
  const raw = String(value).trim();
  if (raw.match(/^\d{4}-\d{2}-\d{2}$/)) return raw + 'T00:00:00' + hostOffset();
  return raw;
}

/** Конец события по умолчанию: +1 час для времени, +1 день для даты. */
export function defaultEventEnd(start, allDay) {
  const raw = String(start).trim();
  if (allDay) {
    const date = new Date(raw + 'T00:00:00');
    date.setDate(date.getDate() + 1);
    const pad = (value) => String(value).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return new Date(date.getTime() + 3600 * 1000).toISOString();
}

/** Тема письма в RFC 2047, если в ней есть не-ASCII. */
export function encodeHeaderValue(value) {
  const raw = String(value).replace(/[\r\n]+/g, ' ');
  return raw.match(/^[\x20-\x7E]*$/) ? raw : '=?UTF-8?B?' + Buffer.from(raw, 'utf8').toString('base64') + '?=';
}

/** Строка base64 с переносами по 76 символов. */
function base64Lines(buffer) {
  return buffer.toString('base64').replace(/(.{76})/g, '$1\r\n');
}

/** Разбивает Buffer на части по boundary для multipart-письма. */
function attachmentParts(attachments, boundary) {
  const chunks = [];
  for (const file of attachments) {
    const name = encodeHeaderValue(file.filename);
    const mime = file.mimeType && String(file.mimeType).includes('/') ? file.mimeType : 'application/octet-stream';
    chunks.push(
      Buffer.from(
        '--' + boundary + '\r\n' +
        'Content-Type: ' + mime + '; name="' + name + '"\r\n' +
        'Content-Disposition: attachment; filename="' + name + '"\r\n' +
        'Content-Transfer-Encoding: base64\r\n\r\n' +
        base64Lines(file.data) + '\r\n',
        'utf8',
      ),
    );
  }
  return chunks;
}

/**
 * Готовит письмо в формате RFC 2822 и кодирует его для Gmail API.
 * @param params to, cc, bcc, subject, body, inReplyTo, references, attachments (массив {filename, mimeType, data}).
 */
export function buildRawMessage(params) {
  const { to, cc, bcc, subject, body, inReplyTo, references, attachments } = params;
  const lines = [];
  if (typeof to === 'string' && to.trim() !== '') lines.push('To: ' + to.replace(/[\r\n]+/g, ' ').trim());
  if (typeof cc === 'string' && cc.trim() !== '') lines.push('Cc: ' + cc.replace(/[\r\n]+/g, ' ').trim());
  if (typeof bcc === 'string' && bcc.trim() !== '') lines.push('Bcc: ' + bcc.replace(/[\r\n]+/g, ' ').trim());
  lines.push('Subject: ' + encodeHeaderValue(subject));
  if (typeof inReplyTo === 'string' && inReplyTo.trim() !== '') lines.push('In-Reply-To: ' + inReplyTo.replace(/[\r\n]+/g, ' ').trim());
  if (typeof references === 'string' && references.trim() !== '') lines.push('References: ' + references.replace(/[\r\n]+/g, ' ').trim());
  lines.push('MIME-Version: 1.0');
  const files = Array.isArray(attachments) ? attachments : [];
  const text = String(body ?? '');
  if (files.length === 0) {
    lines.push('Content-Type: text/plain; charset=UTF-8');
    lines.push('Content-Transfer-Encoding: base64');
    lines.push('');
    lines.push(base64Lines(Buffer.from(text, 'utf8')));
    return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
  }
  const boundary = '==dshgw-mail-' + Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
  lines.push('Content-Type: multipart/mixed; boundary="' + boundary + '"');
  lines.push('');
  lines.push('--' + boundary);
  lines.push('Content-Type: text/plain; charset=UTF-8');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  lines.push(base64Lines(Buffer.from(text, 'utf8')));
  const parts = [Buffer.from(lines.join('\r\n') + '\r\n', 'utf8'), ...attachmentParts(files, boundary)];
  parts.push(Buffer.from('--' + boundary + '--\r\n', 'utf8'));
  return Buffer.concat(parts).toString('base64url');
}

/** Формат экспорта по умолчанию для файла Google. */
export function defaultExportFor(mime) {
  if (mime.includes('spreadsheet')) return 'xlsx';
  if (mime.includes('presentation')) return 'pdf';
  if (mime.includes('document')) return 'docx';
  return 'pdf';
}

/** Экранирует значение для строкового условия q Диска. */
export function driveQuote(value) {
  return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

/** HEX-цвет (#RRGGBB или #RGB) в формат Google {red, green, blue} (0..1). */
export function hexToRgb(value) {
  if (typeof value !== 'string') return undefined;
  let raw = value.trim().replace(/^#/, '');
  if (raw.length === 3) raw = raw.split('').map((c) => c + c).join('');
  if (!raw.match(/^[0-9a-fA-F]{6}$/)) throw new Error('Цвет должен быть в формате #RRGGBB, например #1A73E8.');
  return {
    red: parseInt(raw.slice(0, 2), 16) / 255,
    green: parseInt(raw.slice(2, 4), 16) / 255,
    blue: parseInt(raw.slice(4, 6), 16) / 255,
  };
}

/** Буквы столбца (A, B, ... AA) в 0-based индекс. */
export function columnIndex(letters) {
  const raw = String(letters).trim().toUpperCase();
  if (!raw.match(/^[A-Z]+$/)) throw new Error('Столбец должен быть буквами латинского алфавита, например A или C:E.');
  let index = 0;
  for (const char of raw) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}
