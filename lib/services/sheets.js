/**
 * Инструменты Google Sheets: чтение и запись значений, листы, форматирование,
 * строки и столбцы.
 *
 * @module dsh-google-workspace/tools/sheets
 */
import {
  anyObject,
  objectSchema,
  text,
  stringArg,
  requiredString,
  requiredFileId,
  fileIdOf,
  FILE_ID_DESCRIPTION,
  matrix,
  normalizeValues,
  toRange,
  tabList,
  renderOption,
  inputOption,
  CONFIRM_TARGET,
  hexToRgb,
  columnIndex,
} from '../helpers.js';
import { spreadsheetUrl } from '../google.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

/** Находит лист по названию; ошибка перечисляет доступные. */
function findSheet(meta, title) {
  const sheets = Array.isArray(meta.sheets) ? meta.sheets : [];
  const sheet = sheets.find((item) => item?.properties?.title === title);
  if (!sheet) throw new Error('Лист «' + title + '» не найден. Доступные: ' + sheets.map((item) => item?.properties?.title).join(', '));
  return sheet.properties;
}

/** Разбирает A1-диапазон в GridRange для batchUpdate. */
function parseA1(range, meta) {
  const raw = String(range).trim();
  const bang = raw.lastIndexOf('!');
  let sheetTitle;
  let cells = raw;
  if (bang >= 0) {
    sheetTitle = raw.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'");
    cells = raw.slice(bang + 1);
  }
  const sheets = Array.isArray(meta.sheets) ? meta.sheets : [];
  const props = sheetTitle !== undefined ? findSheet(meta, sheetTitle) : sheets[0]?.properties;
  if (!props || !Number.isInteger(props.sheetId)) throw new Error('В таблице нет листов.');
  const match = /^\$?([A-Za-z]+)\$?(\d+)(?::\$?([A-Za-z]+)\$?(\d+))?$/.exec(cells);
  if (!match) throw new Error('Диапазон должен быть в формате A1:C10 или A1. Для всего листа используйте gsheet_read.');
  const c1 = columnIndex(match[1]);
  const r1 = Number(match[2]);
  const c2 = match[3] !== undefined ? columnIndex(match[3]) : c1;
  const r2 = match[4] !== undefined ? Number(match[4]) : r1;
  if (r1 < 1 || r2 < r1 || c1 < 0 || c2 < c1) throw new Error('Некорректный диапазон: ' + range);
  return {
    sheetId: props.sheetId,
    startRowIndex: r1 - 1,
    endRowIndex: r2,
    startColumnIndex: c1,
    endColumnIndex: c2 + 1,
    sheetTitle: props.title,
    a1: raw,
  };
}

/** Вызов batchUpdate таблицы. */
function batchUpdate(google, fileId, requests, action, signal) {
  return google.call(SHEETS + '/' + encodeURIComponent(fileId) + ':batchUpdate', {
    method: 'POST',
    body: { requests },
    signal,
    action,
  });
}

/** Собирает определения инструментов Google Sheets. */
export function buildSheetsTools({ cfg, google }) {
  const definitions = [
    {
      name: 'gsheet_read',
      description:
        'Читает таблицу Google Sheets: без range возвращает список листов (с id, названием и размерами); с range — значения ячеек (форматированные, без формата или с формулами).',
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
              ...value.tabs.map((tab) => '- ' + tab.index + '. ' + tab.title + (tab.sheetId !== undefined ? ' (id ' + tab.sheetId + ')' : '') + ' — ' + tab.rows + ' строк × ' + tab.columns + ' столбцов'),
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
      name: 'gsheet_sheets',
      description:
        'Управляет листами (вкладками) Google Sheets. action=add добавляет новый лист newTitle; rename переименовывает лист sheet в newTitle; delete удаляет лист sheet вместе с данными; duplicate создаёт копию листа sheet (можно назвать newTitle). Названия листов — как в gsheet_read.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          action: { type: 'string', enum: ['add', 'rename', 'delete', 'duplicate'], description: 'add, rename, delete или duplicate.' },
          sheet: { type: 'string', description: 'Название существующего листа для rename, delete и duplicate.' },
          newTitle: { type: 'string', description: 'Название нового или переименованного листа.' },
        },
        ['fileId', 'action'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'delete') return text(['Лист «' + value.sheet + '» удалён из таблицы «' + value.title + '».', value.url]);
          if (value.action === 'add') return text(['Добавлен лист «' + value.sheet + '» в таблицу «' + value.title + '».', value.url]);
          if (value.action === 'rename') return text(['Лист переименован в «' + value.sheet + '».', value.url]);
          return text(['Создана копия листа: «' + value.sheet + '» (' + value.title + ').', value.url]);
        },
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'таблица Google Sheets');
        const action = requiredString(args, 'action', 'add, rename, delete или duplicate');
        const meta = await google.getSpreadsheet(fileId, exec?.signal);
        const title = typeof meta.properties?.title === 'string' ? meta.properties.title : '';
        const base = { spreadsheetId: fileId, title, url: spreadsheetUrl(fileId), action };
        if (action === 'add') {
          const newTitle = requiredString(args, 'newTitle', 'название нового листа');
          const result = await batchUpdate(google, fileId, [{ addSheet: { properties: { title: newTitle } } }], 'добавлении листа', exec?.signal);
          const props = result.replies?.[0]?.addSheet?.properties ?? {};
          return { ...base, sheet: props.title ?? newTitle, sheetId: props.sheetId };
        }
        const sheetTitle = requiredString(args, 'sheet', 'название существующего листа');
        const source = findSheet(meta, sheetTitle);
        if (action === 'rename') {
          const newTitle = requiredString(args, 'newTitle', 'новое название листа');
          await batchUpdate(google, fileId, [{ updateSheetProperties: { properties: { sheetId: source.sheetId, title: newTitle }, fields: 'title' } }], 'переименовании листа', exec?.signal);
          return { ...base, sheet: newTitle, oldTitle: sheetTitle, sheetId: source.sheetId };
        }
        if (action === 'delete') {
          await batchUpdate(google, fileId, [{ deleteSheet: { sheetId: source.sheetId } }], 'удалении листа', exec?.signal);
          return { ...base, sheet: sheetTitle, sheetId: source.sheetId, deleted: true };
        }
        if (action === 'duplicate') {
          const request = { sourceSheetId: source.sheetId };
          const newTitle = stringArg(args, 'newTitle');
          if (newTitle !== undefined) request.newSheetName = newTitle;
          const result = await batchUpdate(google, fileId, [{ duplicateSheet: request }], 'копировании листа', exec?.signal);
          const props = result.replies?.[0]?.duplicateSheet?.properties ?? {};
          return { ...base, sheet: props.title ?? newTitle ?? source.title, sheetId: props.sheetId, newSheetId: props.sheetId, newIndex: props.index };
        }
        throw new Error('Неизвестное действие с листами: ' + action);
      },
    },
    {
      name: 'gsheet_format',
      description:
        'Форматирует диапазон Google Sheets: жирный/курсив/подчёркивание, размер шрифта, цвет текста и фона, выравнивание, перенос, числовой формат, ширину столбцов (widths), закрепление строк и столбцов (freezeRows/freezeColumns). Диапазон — A1 или Лист1!A1:C10.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          range: { type: 'string', description: 'Диапазон, например «Лист1!A1:C1» или «A1».' },
          bold: { type: 'boolean', description: 'Жирный шрифт.' },
          italic: { type: 'boolean', description: 'Курсив.' },
          underline: { type: 'boolean', description: 'Подчёркивание.' },
          fontSize: { type: 'integer', description: 'Размер шрифта в пунктах, например 12.' },
          foregroundColor: { type: 'string', description: 'Цвет текста в HEX, например #1A73E8.' },
          backgroundColor: { type: 'string', description: 'Цвет фона в HEX, например #E8F0FE.' },
          horizontalAlignment: { type: 'string', enum: ['LEFT', 'CENTER', 'RIGHT'], description: 'Горизонтальное выравнивание.' },
          wrapStrategy: { type: 'string', enum: ['WRAP', 'OVERFLOW_CELL', 'CLIP'], description: 'Перенос текста в ячейках.' },
          numberFormat: { type: 'object', properties: { type: { type: 'string', enum: ['TEXT', 'NUMBER', 'PERCENT', 'CURRENCY', 'DATE', 'TIME', 'DATE_TIME', 'SCIENTIFIC'] }, pattern: { type: 'string', description: 'Шаблон, например #,##0.00 или dd.mm.yyyy' } }, description: 'Числовой формат: {type:"DATE", pattern:"dd.mm.yyyy"}.' },
          widths: { type: 'array', items: { type: 'object', properties: { column: { type: 'string' }, width: { type: 'integer' } }, required: ['column', 'width'], additionalProperties: true }, description: 'Ширина столбцов в пикселях: [{column:"A", width:120}, {column:"B:C", width:200}].' },
          freezeRows: { type: 'integer', description: 'Сколько первых строк закрепить (0 — снять закрепление).' },
          freezeColumns: { type: 'integer', description: 'Сколько первых столбцов закрепить (0 — снять).' },
        },
        ['fileId', 'range'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Формат применён к «' + value.title + '» (' + value.range + ').', value.updated?.length ? 'Изменено: ' + value.updated.join(', ') : '', value.url]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'таблица Google Sheets');
        const range = requiredString(args, 'range', 'A1-диапазон для форматирования');
        const meta = await google.getSpreadsheet(fileId, exec?.signal);
        const parsed = parseA1(range, meta);
        const requests = [];
        const updated = [];
        const fields = [];
        const format = {};
        const textFormat = {};
        if (typeof args.bold === 'boolean') { textFormat.bold = args.bold; fields.push('textFormat.bold'); updated.push('bold'); }
        if (typeof args.italic === 'boolean') { textFormat.italic = args.italic; fields.push('textFormat.italic'); updated.push('italic'); }
        if (typeof args.underline === 'boolean') { textFormat.underline = args.underline; fields.push('textFormat.underline'); updated.push('underline'); }
        if (Number.isInteger(args.fontSize)) { textFormat.fontSize = args.fontSize; fields.push('textFormat.fontSize'); updated.push('fontSize'); }
        if (stringArg(args, 'foregroundColor') !== undefined) { textFormat.foregroundColor = hexToRgb(args.foregroundColor); fields.push('textFormat.foregroundColor'); updated.push('foregroundColor'); }
        if (Object.keys(textFormat).length > 0) format.textFormat = textFormat;
        if (stringArg(args, 'backgroundColor') !== undefined) { format.backgroundColor = hexToRgb(args.backgroundColor); fields.push('backgroundColor'); updated.push('backgroundColor'); }
        if (stringArg(args, 'horizontalAlignment') !== undefined) { format.horizontalAlignment = stringArg(args, 'horizontalAlignment'); fields.push('horizontalAlignment'); updated.push('horizontalAlignment'); }
        if (stringArg(args, 'wrapStrategy') !== undefined) { format.wrapStrategy = stringArg(args, 'wrapStrategy'); fields.push('wrapStrategy'); updated.push('wrapStrategy'); }
        if (args.numberFormat !== undefined) {
          if (args.numberFormat === null || typeof args.numberFormat !== 'object') throw new Error('numberFormat должен быть объектом {type, pattern}.');
          format.numberFormat = {};
          if (typeof args.numberFormat.type === 'string') format.numberFormat.type = args.numberFormat.type;
          if (typeof args.numberFormat.pattern === 'string') format.numberFormat.pattern = args.numberFormat.pattern;
          if (!format.numberFormat.type) format.numberFormat.type = 'NUMBER';
          fields.push('numberFormat');
          updated.push('numberFormat');
        }
        if (fields.length > 0) {
          requests.push({
            repeatCell: {
              range: { sheetId: parsed.sheetId, startRowIndex: parsed.startRowIndex, endRowIndex: parsed.endRowIndex, startColumnIndex: parsed.startColumnIndex, endColumnIndex: parsed.endColumnIndex },
              cell: { userEnteredFormat: format },
              fields: fields.map((field) => 'userEnteredFormat.' + field).join(','),
            },
          });
        }
        if (Array.isArray(args.widths)) {
          for (const item of args.widths) {
            const column = String(item?.column ?? '').trim();
            const width = Number(item?.width);
            if (!Number.isInteger(width) || width < 1 || width > 2000) throw new Error('width в widths — целое число пикселей от 1 до 2000.');
            const parts = column.split(':');
            const startIndex = columnIndex(parts[0]);
            const endIndex = (parts[1] !== undefined ? columnIndex(parts[1]) : startIndex) + 1;
            if (endIndex <= startIndex) throw new Error('Некорректный диапазон столбцов: ' + column);
            requests.push({
              updateDimensionProperties: {
                range: { sheetId: parsed.sheetId, dimension: 'COLUMNS', startIndex, endIndex },
                properties: { pixelSize: width },
                fields: 'pixelSize',
              },
            });
            updated.push('width ' + column);
          }
        }
        if (Number.isInteger(args.freezeRows) || Number.isInteger(args.freezeColumns)) {
          const grid = {};
          const mask = [];
          if (Number.isInteger(args.freezeRows)) { grid.frozenRowCount = args.freezeRows; mask.push('gridProperties.frozenRowCount'); updated.push('freezeRows'); }
          if (Number.isInteger(args.freezeColumns)) { grid.frozenColumnCount = args.freezeColumns; mask.push('gridProperties.frozenColumnCount'); updated.push('freezeColumns'); }
          if (args.freezeRows < 0 || args.freezeColumns < 0) throw new Error('freezeRows и freezeColumns не могут быть отрицательными.');
          requests.push({ updateSheetProperties: { properties: { sheetId: parsed.sheetId, gridProperties: grid }, fields: mask.join(',') } });
        }
        if (requests.length === 0) throw new Error('Не передано ни одного параметра форматирования: bold, italic, fontSize, цвета, выравнивание, numberFormat, widths или freezeRows.');
        await batchUpdate(google, fileId, requests, 'форматировании ячеек', exec?.signal);
        return {
          spreadsheetId: fileId,
          title: typeof meta.properties?.title === 'string' ? meta.properties.title : '',
          url: spreadsheetUrl(fileId),
          range: parsed.a1,
          sheet: parsed.sheetTitle,
          updated,
        };
      },
    },
    {
      name: 'gsheet_rows',
      description:
        'Вставляет или удаляет строки/столбцы в листе Google Sheets. sheet — название листа, dimension — ROWS или COLUMNS, action — insert или delete, start — номер (с 1) первого столбца/строки, count — сколько. Для столбцов start — порядковый номер (1 = A, 2 = B). Удаление удаляет и данные.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          sheet: { type: 'string', description: 'Название листа из gsheet_read; по умолчанию первый лист.' },
          dimension: { type: 'string', enum: ['ROWS', 'COLUMNS'], description: 'ROWS — строки, COLUMNS — столбцы.' },
          action: { type: 'string', enum: ['insert', 'delete'], description: 'insert — вставить, delete — удалить.' },
          start: { type: 'integer', description: 'Номер первого столбца/строки с 1 (для строки 1 — первая строка; для столбца 1 — A).' },
          count: { type: 'integer', description: 'Сколько строк/столбцов, по умолчанию 1.' },
          inheritFromBefore: { type: 'boolean', description: 'При вставке наследовать формат от элемента выше.' },
        },
        ['fileId', 'dimension', 'action', 'start'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text([(value.action === 'insert' ? 'Вставлено ' : 'Удалено ') + value.count + ' ' + (value.dimension === 'ROWS' ? 'строк' : 'столбцов') + ' в листе «' + value.sheet + '».', value.url]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'таблица Google Sheets');
        const dimension = requiredString(args, 'dimension', 'ROWS или COLUMNS');
        if (dimension !== 'ROWS' && dimension !== 'COLUMNS') throw new Error('dimension может быть ROWS или COLUMNS.');
        const action = requiredString(args, 'action', 'insert или delete');
        if (action !== 'insert' && action !== 'delete') throw new Error('action может быть insert или delete.');
        const start = Number(args.start);
        const count = args.count === undefined ? 1 : Number(args.count);
        if (!Number.isInteger(start) || start < 1) throw new Error('start должен быть целым числом не меньше 1.');
        if (!Number.isInteger(count) || count < 1 || count > 5000) throw new Error('count должен быть целым числом от 1 до 5000.');
        const meta = await google.getSpreadsheet(fileId, exec?.signal);
        const title = typeof meta.properties?.title === 'string' ? meta.properties.title : '';
        const sheetTitle = stringArg(args, 'sheet') ?? meta.sheets?.[0]?.properties?.title;
        if (typeof sheetTitle !== 'string') throw new Error('В таблице нет листов.');
        const props = findSheet(meta, sheetTitle);
        const range = { sheetId: props.sheetId, dimension, startIndex: start - 1, endIndex: start - 1 + count };
        const request = action === 'insert' ? { insertDimension: { range, inheritFromBefore: args.inheritFromBefore === true } } : { deleteDimension: { range } };
        await batchUpdate(google, fileId, [request], action === 'insert' ? 'вставке строк или столбцов' : 'удалении строк или столбцов', exec?.signal);
        return { spreadsheetId: fileId, title, url: spreadsheetUrl(fileId), sheet: sheetTitle, dimension, action, start, count };
      },
    },
  ];
  return definitions;
}
