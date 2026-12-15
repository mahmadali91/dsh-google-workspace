/**
 * Инструменты Google Slides: чтение презентации, создание, добавление слайда и замена текста.
 *
 * @module dsh-google-workspace/tools/slides
 */
import { anyObject, objectSchema, text, stringArg, requiredString, requiredFileId, FILE_ID_DESCRIPTION, fileIdOf } from '../helpers.js';
import { presentationUrl } from '../google.js';

const SLIDES = 'https://slides.googleapis.com/v1/presentations';

/** Текст элементов страницы: фигуры, таблицы, изображения. */
function elementsText(elements, out) {
  for (const element of elements ?? []) {
    if (element?.shape?.text?.textElements) {
      for (const part of element.shape.text.textElements) {
        if (typeof part?.textRun?.content === 'string') out.push(part.textRun.content);
      }
    } else if (element?.table?.tableRows) {
      for (const row of element.table.tableRows) {
        const cells = [];
        for (const cell of row.tableCells ?? []) {
          const cellParts = [];
          elementsText(cell.text?.textElements?.length ? [{ shape: { text: cell.text } }] : cell.content ?? [], cellParts);
          cells.push(cellParts.join('').replace(/\s+/g, ' ').trim());
        }
        out.push('| ' + cells.join(' | ') + ' |\n');
      }
    } else if (element?.image) {
      out.push('[изображение]\n');
    }
  }
}

/** Простой текст слайда с заметками докладчика. */
function slideText(slide) {
  const parts = [];
  elementsText(slide?.pageElements, parts);
  const body = parts.join('').replace(/\n{3,}/g, '\n\n').trim();
  const noteParts = [];
  elementsText(slide?.slideProperties?.notesPage?.pageElements, noteParts);
  const notes = noteParts.join('').replace(/\n{3,}/g, '\n\n').trim();
  return { text: body, notes };
}

/** Собирает определения инструментов Google Slides. */
export function buildSlidesTools({ google }) {
  return [
    {
      name: 'gslides_read',
      description: 'Читает презентацию Google Slides: название, количество слайдов, текст каждого слайда по порядку, таблицы, пометки об изображениях и заметки докладчика. Возвращает objectId слайдов.',
      parameters: objectSchema({ fileId: { type: 'string', description: FILE_ID_DESCRIPTION } }, ['fileId']),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = ['Презентация «' + value.title + '», слайдов: ' + value.slideCount, value.url, ''];
          for (const slide of value.slides) {
            lines.push('--- Слайд ' + slide.index + ' [' + slide.objectId + '] ---');
            if (slide.text) lines.push(slide.text);
            if (slide.notes) lines.push('Заметки: ' + slide.notes);
            lines.push('');
          }
          return text(lines);
        },
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'презентация Google Slides');
        const presentation = await google.call(SLIDES + '/' + encodeURIComponent(fileId), { signal: exec?.signal, action: 'чтении презентации' });
        const slides = (Array.isArray(presentation.slides) ? presentation.slides : []).map((slide, index) => {
          const parsed = slideText(slide);
          return { index: index + 1, objectId: slide.objectId, layoutObjectId: slide.slideProperties?.layoutObjectId ?? '', text: parsed.text, notes: parsed.notes };
        });
        return {
          presentationId: presentation.presentationId ?? fileId,
          title: typeof presentation.title === 'string' ? presentation.title : '',
          url: presentationUrl(presentation.presentationId ?? fileId),
          slideCount: slides.length,
          slides,
        };
      },
    },
    {
      name: 'gslides_create',
      description: 'Создаёт новую пустую презентацию Google Slides с заданным названием на аккаунте пользователя. Слайды добавляются через gslides_add_slide.',
      parameters: objectSchema({ title: { type: 'string', description: 'Название презентации.' } }, ['title']),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Создана презентация «' + value.title + '»:', value.url]),
      },
      async execute(args, exec) {
        const title = requiredString(args, 'title', 'название презентации');
        const created = await google.call(SLIDES, { method: 'POST', body: { title }, signal: exec?.signal, action: 'создании презентации' });
        return {
          presentationId: created.presentationId,
          title: created.title ?? title,
          url: presentationUrl(created.presentationId),
          slideCount: Array.isArray(created.slides) ? created.slides.length : 0,
        };
      },
    },
    {
      name: 'gslides_add_slide',
      description: 'Добавляет слайд в презентацию Google Slides и по желанию заполняет заголовок и текст (title, body). layout — TITLE_AND_BODY (по умолчанию при body), TITLE_ONLY, SECTION_HEADER, TITLE или BLANK. Заполняются только соответствующие плейсхолдеры макета.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          title: { type: 'string', description: 'Заголовок слайда.' },
          body: { type: 'string', description: 'Текст основного блока слайда.' },
          layout: { type: 'string', enum: ['TITLE_AND_BODY', 'TITLE_ONLY', 'SECTION_HEADER', 'TITLE', 'BLANK'], description: 'Макет слайда; по умолчанию TITLE_AND_BODY.' },
        },
        ['fileId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Добавлен слайд ' + (value.index ? value.index + '-й ' : '') + '[' + value.slideId + '] в презентацию «' + value.title + '».' + (value.filled?.length ? ' Заполнено: ' + value.filled.join(', ') + '.' : ''), value.url]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'презентация Google Slides');
        const title = stringArg(args, 'title');
        const body = stringArg(args, 'body');
        const layout = stringArg(args, 'layout') ?? 'TITLE_AND_BODY';
        const created = await google.call(SLIDES + '/' + encodeURIComponent(fileId) + ':batchUpdate', {
          method: 'POST',
          body: { requests: [{ createSlide: { slideLayoutReference: { predefinedLayout: layout } } }] },
          signal: exec?.signal,
          action: 'добавлении слайда',
        });
        const slideId = created.replies?.[0]?.createSlide?.objectId;
        if (typeof slideId !== 'string') throw new Error('Google Slides не вернул id нового слайда.');
        const filled = [];
        if (title !== undefined || body !== undefined) {
          const presentation = await google.call(SLIDES + '/' + encodeURIComponent(fileId), { signal: exec?.signal, action: 'чтении презентации' });
          const slide = (presentation.slides ?? []).find((item) => item.objectId === slideId);
          const requests = [];
          for (const element of slide?.pageElements ?? []) {
            const placeholder = element?.shape?.placeholder?.type;
            if (placeholder === undefined) continue;
            const objectId = element.objectId;
            if (title !== undefined && (placeholder === 'TITLE' || placeholder === 'CENTERED_TITLE' || placeholder === 'SUBTITLE')) {
              requests.push({ insertText: { objectId, text: title, insertionIndex: 0 } });
              filled.push('title');
            } else if (body !== undefined && (placeholder === 'BODY' || placeholder === 'TEXT_BOX')) {
              requests.push({ insertText: { objectId, text: body, insertionIndex: 0 } });
              filled.push('body');
            }
          }
          if (requests.length > 0) {
            await google.call(SLIDES + '/' + encodeURIComponent(fileId) + ':batchUpdate', { method: 'POST', body: { requests }, signal: exec?.signal, action: 'заполнении слайда' });
          }
        }
        const presentation = await google.call(SLIDES + '/' + encodeURIComponent(fileId) + '?fields=presentationId,title,slides(objectId)', { signal: exec?.signal, action: 'чтении презентации' });
        const index = (presentation.slides ?? []).findIndex((item) => item.objectId === slideId) + 1;
        return {
          presentationId: fileId,
          title: typeof presentation.title === 'string' ? presentation.title : '',
          url: presentationUrl(fileId),
          slideId,
          index: index > 0 ? index : undefined,
          layout,
          filled,
        };
      },
    },
    {
      name: 'gslides_replace_text',
      description: 'Заменяет все вхождения текста во всех слайдах презентации Google Slides — удобно для заполнения шаблона. Возвращает число заменённых вхождений.',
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
        render: (_args, value) => text(['Заменено вхождений: ' + value.occurrencesChanged + '.', value.url]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'презентация Google Slides');
        const find = requiredString(args, 'find', 'искомый текст');
        const replace = typeof args.replace === 'string' ? args.replace : '';
        const matchCase = args.matchCase !== false;
        const result = await google.call(SLIDES + '/' + encodeURIComponent(fileId) + ':batchUpdate', {
          method: 'POST',
          body: { requests: [{ replaceAllText: { containsText: { text: find, matchCase }, replaceText: replace } }] },
          signal: exec?.signal,
          action: 'замене текста в презентации',
        });
        const changed = result.replies?.[0]?.replaceAllText?.occurrencesChanged;
        return { presentationId: fileId, url: presentationUrl(fileId), occurrencesChanged: Number.isFinite(changed) ? changed : 0 };
      },
    },
  ];
}
