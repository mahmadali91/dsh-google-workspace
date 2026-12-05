/**
 * Разбор письма Gmail: заголовки, тело (text/plain, иначе HTML без тегов).
 *
 * @module dsh-google-workspace/gmail
 */
/** Значение заголовка по имени (без учёта регистра). */
export function headerValue(headers, name) {
  const target = String(name).toLowerCase();
  for (const header of headers ?? []) {
    if (typeof header?.name === 'string' && header.name.toLowerCase() === target) {
      return typeof header.value === 'string' ? header.value : '';
    }
  }
  return '';
}

/** Раскодирование base64url из тела Gmail. */
function decodeBase64Url(data) {
  try {
    return Buffer.from(String(data), 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

const ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/** HTML письма в читаемый текст: без тегов и лишних пробелов. */
export function stripHtml(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (match) => ENTITIES[match.toLowerCase()] ?? ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Рекурсивный обход частей письма: собирает text/plain и text/html. */
function walkParts(part, plain, html) {
  if (!part || typeof part !== 'object') return;
  const mime = typeof part.mimeType === 'string' ? part.mimeType.toLowerCase() : '';
  if (mime === 'text/plain' && typeof part.body?.data === 'string') {
    plain.push(decodeBase64Url(part.body.data));
  } else if (mime === 'text/html' && typeof part.body?.data === 'string') {
    html.push(decodeBase64Url(part.body.data));
  }
  for (const child of part.parts ?? []) walkParts(child, plain, html);
}

/**
 * Текст письма: сначала text/plain, иначе HTML без тегов.
 * @param payload payload письма из Gmail API.
 */
export function messageText(payload) {
  const plain = [];
  const html = [];
  walkParts(payload, plain, html);
  const text = plain.join('\n').trim();
  if (text !== '') return text;
  const fromHtml = stripHtml(html.join('\n'));
  return fromHtml !== '' ? fromHtml : '';
}

/** Краткая карточка письма для поиска. */
export function summarizeMessage(message, fallbackId) {
  const headers = message?.payload?.headers ?? [];
  return {
    id: typeof message?.id === 'string' ? message.id : fallbackId,
    from: headerValue(headers, 'from'),
    subject: headerValue(headers, 'subject'),
    date: headerValue(headers, 'date'),
    snippet: typeof message?.snippet === 'string' ? message.snippet : '',
    unread: Array.isArray(message?.labelIds) ? message.labelIds.includes('UNREAD') : false,
  };
}
