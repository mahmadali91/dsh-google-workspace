/**
 * Инструменты Google Docs: чтение (текст или структура Markdown), создание,
 * дописывание, замена и форматированная вставка.
 *
 * @module dsh-google-workspace/tools/docs
 */
import {
  anyObject,
  objectSchema,
  text,
  stringArg,
  requiredString,
  requiredFileId,
  FILE_ID_DESCRIPTION,
  CONFIRM_TARGET,
  DOC_MIME,
} from '../helpers.js';
import { documentUrl } from '../google.js';
import { appendPrefix, documentEndIndex, flattenDocument } from '../text.js';

const STYLE_MAP = {
  normal: { namedStyleType: 'NORMAL_TEXT' },
  title: { namedStyleType: 'TITLE' },
  subtitle: { namedStyleType: 'SUBTITLE' },
  heading1: { namedStyleType: 'HEADING_1' },
  heading2: { namedStyleType: 'HEADING_2' },
  heading3: { namedStyleType: 'HEADING_3' },
  heading4: { namedStyleType: 'HEADING_4' },
  heading5: { namedStyleType: 'HEADING_5' },
  heading6: { namedStyleType: 'HEADING_6' },
  bullet: { bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE' },
  numbered: { bulletPreset: 'NUMBERED_DECIMAL_ALPHA_ROMAN' },
};

/** Последний обычный абзац тела документа: от него новый абзац наследует стиль и список. */
function trailingParagraph(document) {
  const content = document?.body?.content ?? [];
  for (let index = content.length - 1; index >= 0; index -= 1) {
    if (content[index]?.paragraph) return content[index].paragraph;
    if (content[index]?.table || content[index]?.tableOfContents) return undefined;
  }
  return undefined;
}

/** Собирает определения инструментов Google Docs. */
export function buildDocsTools({ cfg, google }) {
  const definitions = [
    {
      name: 'gdoc_read',
      description:
        'Читает документ Google Docs. format=text (по умолчанию) — обычный текст: абзацы и таблицы построчно, изображения как [изображение]. format=markdown — сохраняет структуру: заголовки (#), таблицы и маркированные списки. Колонтитулы и сноски не читаются.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          maxChars: { type: 'integer', description: 'Предел длины текста, 1000-200000 (по умолчанию из настроек).' },
          format: { type: 'string', enum: ['text', 'markdown'], description: 'text (по умолчанию) — обычный текст, markdown — с заголовками и списками.' },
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
        const format = stringArg(args, 'format') === 'markdown' ? 'markdown' : 'text';
        const document = await google.getDocument(fileId, exec?.signal);
        const flat = flattenDocument(document, maxChars, format);
        return {
          documentId: document.documentId ?? fileId,
          title: typeof document.title === 'string' ? document.title : '',
          url: documentUrl(document.documentId ?? fileId),
          format,
          maxChars,
          length: flat.length,
          truncated: flat.truncated,
          text: flat.text,
        };
      },
    },
    {
      name: 'gdoc_append',
      description: 'Дописывает текст в конец документа Google Docs отдельным абзацем, не трогая существующее содержимое. Для заголовков, списков и форматирования используйте gdoc_insert.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          text: { type: 'string', description: 'Текст для добавления; переводы строк сохраняются.' },
        },
        ['fileId', 'text'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Дописано ' + value.chars + ' символов в документ «' + value.title + '» отдельным абзацем.', value.url]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'документ Google Docs');
        const body = requiredString(args, 'text', 'текст для добавления');
        const document = await google.getDocument(fileId, exec?.signal);
        const index = documentEndIndex(document);
        const prefix = appendPrefix(document);
        const requests = [{ insertText: { location: { index }, text: prefix + body } }];
        if (prefix !== '') {
          // Новый абзац в конце не должен наследовать заголовок или маркер списка предыдущего абзаца.
          const range = { startIndex: index + prefix.length, endIndex: index + prefix.length + body.length };
          requests.push({ updateParagraphStyle: { range, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } });
          if (trailingParagraph(document)?.bullet) requests.push({ deleteParagraphBullets: { range } });
        }
        await google.batchUpdateDocument(fileId, requests, exec?.signal);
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
      name: 'gdoc_insert',
      description:
        'Вставляет текст в документ Google Docs с оформлением: style=heading1…heading6/title/subtitle делает абзац заголовком, bullet/numbered — пунктом списка, bold/italic — начертание. По умолчанию добавляет в конец новым абзацем; index (из структуры документа) вставляет в указанную позицию.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          text: { type: 'string', description: 'Текст для вставки; переводы строк создают абзацы.' },
          style: { type: 'string', enum: ['normal', 'title', 'subtitle', 'heading1', 'heading2', 'heading3', 'heading4', 'heading5', 'heading6', 'bullet', 'numbered'], description: 'Стиль абзаца: normal (по умолчанию), заголовок, список.' },
          bold: { type: 'boolean', description: 'Жирный текст.' },
          italic: { type: 'boolean', description: 'Курсив.' },
          index: { type: 'integer', description: 'Позиция вставки (1-based индекс Docs API); без неё — в конец документа.' },
        },
        ['fileId', 'text'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Вставлено ' + value.chars + ' символов в документ «' + value.title + '» (стиль ' + value.style + ').', value.url]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'документ Google Docs');
        const body = requiredString(args, 'text', 'текст для вставки');
        const document = await google.getDocument(fileId, exec?.signal);
        const style = stringArg(args, 'style') ?? 'normal';
        const styleInfo = STYLE_MAP[style];
        if (!styleInfo) throw new Error('Неизвестный стиль: ' + style);
        const endIndex = documentEndIndex(document);
        const prefix = appendPrefix(document);
        const position = Number.isInteger(args.index) ? args.index : endIndex;
        if (position < 1) throw new Error('index должен быть целым числом не меньше 1.');
        const insertedText = Number.isInteger(args.index) ? body : prefix + body;
        const textStart = position + (Number.isInteger(args.index) ? 0 : prefix.length);
        const textEnd = position + insertedText.length;
        const requests = [{ insertText: { location: { index: position }, text: insertedText } }];
        const paragraphRange = { startIndex: textStart, endIndex: textEnd };
        if (style === 'bullet' || style === 'numbered') {
          requests.push({
            updateParagraphStyle: { range: paragraphRange, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' },
          });
          requests.push({
            createParagraphBullets: { range: paragraphRange, bulletPreset: styleInfo.bulletPreset },
          });
        } else {
          // Новый абзац после списка наследует маркер, поэтому для обычного текста и заголовков его снимаем.
          const inheritedBullet = !Number.isInteger(args.index) && Boolean(trailingParagraph(document)?.bullet);
          requests.push({
            updateParagraphStyle: { range: paragraphRange, paragraphStyle: { namedStyleType: styleInfo.namedStyleType }, fields: 'namedStyleType' },
          });
          if (inheritedBullet) requests.push({ deleteParagraphBullets: { range: paragraphRange } });
        }
        const textStyle = {};
        const mask = [];
        if (typeof args.bold === 'boolean') { textStyle.bold = args.bold; mask.push('bold'); }
        if (typeof args.italic === 'boolean') { textStyle.italic = args.italic; mask.push('italic'); }
        if (mask.length > 0) {
          requests.push({
            updateTextStyle: {
              range: { startIndex: textStart, endIndex: textEnd },
              textStyle,
              fields: mask.join(','),
            },
          });
        }
        await google.batchUpdateDocument(fileId, requests, exec?.signal);
        return {
          documentId: fileId,
          title: typeof document.title === 'string' ? document.title : '',
          url: documentUrl(fileId),
          chars: body.length,
          style,
          index: position,
          styled: mask,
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
  ];
  return definitions;
}