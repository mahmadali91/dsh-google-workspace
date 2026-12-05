/**
 * Разбор структуры документа Google Docs в текст и вычисление позиции вставки.
 *
 * @module dsh-google-workspace/text
 */
const IMAGE_MARK = '[изображение]';

/** Текст одной ячейки таблицы в виде одной строки. */
function cellText(cell) {
  const parts = [];
  walk(cell?.content, parts);
  return parts
    .join('')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

/** Рекурсивный обход элементов документа; результат складывается в out. */
function walk(content, out) {
  for (const element of content ?? []) {
    if (element?.paragraph) {
      let line = '';
      for (const piece of element.paragraph.elements ?? []) {
        if (typeof piece?.textRun?.content === 'string') line += piece.textRun.content;
        else if (piece?.inlineObjectElement) line += IMAGE_MARK;
        else if (piece?.horizontalRule) line += '\n---\n';
      }
      out.push(line);
    } else if (element?.table) {
      out.push('\n');
      for (const row of element.table.tableRows ?? []) {
        const cells = (row.tableCells ?? []).map(cellText);
        out.push('| ' + cells.join(' | ') + ' |\n');
      }
      out.push('\n');
    } else if (element?.tableOfContents) {
      walk(element.tableOfContents.content, out);
    } else if (element?.sectionBreak) {
      out.push('\n');
    }
  }
}

/**
 * Превращает документ Docs API в обычный текст, обрезая его до maxChars.
 * @returns {{ text: string, length: number, truncated: boolean }}
 */
export function flattenDocument(document, maxChars = 20000) {
  const out = [];
  walk(document?.body?.content, out);
  const full = out
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const truncated = full.length > maxChars;
  return { text: truncated ? full.slice(0, maxChars) : full, length: full.length, truncated };
}

/**
 * Индекс, с которого безопасно дописывать текст: last valid index документа
 * (endIndex последнего элемента минус завершающий перевод строки).
 */
export function documentEndIndex(document) {
  let end = 2;
  for (const element of document?.body?.content ?? []) {
    if (typeof element?.endIndex === 'number' && Number.isFinite(element.endIndex)) {
      end = Math.max(end, element.endIndex);
    }
  }
  return Math.max(1, end - 1);
}

/**
 * Префикс для вставки в конец документа. Если последний блок уже содержит текст,
 * вставка начинается с перевода строки, иначе новый текст приклеился бы к нему.
 * @returns '' когда документ пуст, '\n' когда нужен новый абзац.
 */
export function appendPrefix(document) {
  const content = document?.body?.content ?? [];
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const element = content[index];
    if (element?.paragraph) {
      const parts = [];
      walk([element], parts);
      return parts.join('').trim() === '' ? '' : '\n';
    }
    if (element?.table || element?.tableOfContents) return '\n';
  }
  return '';
}
