/**
 * Инструменты Gmail: поиск, чтение, переписка, ярлыки, отправка, ответы, черновики,
 * изменение писем и вложения.
 *
 * @module dsh-google-workspace/tools/gmail
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  anyObject,
  objectSchema,
  text,
  stringArg,
  requiredString,
  stringList,
  resolveLocalPath,
  sanitizeName,
  mimeFromName,
  buildRawMessage,
  CONFIRM_DELETE,
} from '../helpers.js';
import {
  headerValue,
  listAttachments,
  decodeBase64UrlBuffer,
  messageText,
  summarizeMessage,
  emailAddresses,
} from '../gmail.js';

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

/** Читает локальные файлы для вложений: [{filename, mimeType, data}] и общий размер. */
async function readAttachmentFiles(paths, exec) {
  const files = [];
  let total = 0;
  for (const raw of paths) {
    const source = resolveLocalPath(raw, exec);
    const data = await readFile(source);
    total += data.length;
    files.push({ filename: basename(source), mimeType: mimeFromName(source), data });
  }
  if (total > 24 * 1024 * 1024) {
    throw new Error('Вложения больше 24 МБ: Gmail не примет такое письмо. Уменьшите файлы или отправьте ссылку на Диск.');
  }
  return files;
}

/** Уникальные адреса в нижнем регистре без исключённых. */
function mergeAddresses(lists, exclude) {
  const skip = new Set((exclude ?? []).map((item) => item.toLowerCase()));
  const out = [];
  for (const list of lists) {
    for (const address of list) {
      if (!skip.has(address) && !out.includes(address)) out.push(address);
    }
  }
  return out;
}

/** Пишет вложение из base64url на диск. */
async function saveAttachmentBytes(messageId, attachment, target, exec) {
  const payload = await googleCall('/messages/' + encodeURIComponent(messageId) + '/attachments/' + encodeURIComponent(attachment.attachmentId), exec);
  const data = decodeBase64UrlBuffer(payload.data ?? '');
  let destination = target;
  if (destination === undefined) destination = join(exec?.agent?.session?.header?.cwd ?? process.cwd(), sanitizeName(attachment.filename));
  else destination = resolveLocalPath(destination, exec);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, data);
  return { path: destination, bytes: data.length };
}

let googleCall = async () => {
  throw new Error('Gmail: клиент Google не инициализирован');
};

/** Собирает определения инструментов Gmail. */
export function buildGmailTools({ cfg, google }) {
  googleCall = (path, exec, init = {}) => google.call(GMAIL + path, { ...init, signal: exec?.signal });
  let selfEmail;

  async function ownEmail(exec) {
    if (selfEmail !== undefined) return selfEmail;
    try {
      const profile = await google.getProfile(exec?.signal);
      selfEmail = typeof profile.emailAddress === 'string' ? profile.emailAddress.toLowerCase() : '';
    } catch {
      selfEmail = '';
    }
    return selfEmail;
  }

  const definitions = [
    {
      name: 'gmail_search',
      description:
        'Ищет письма в Gmail запросом в его синтаксисе (from:, subject:, newer_than:7d, is:unread, label:имя) и возвращает отправителя, тему, дату, краткий текст и id. Выдаёт до 100 писем за раз; для продолжения передайте nextPageToken в pageToken.',
      parameters: objectSchema({
        query: { type: 'string', description: 'Запрос Gmail, например «from:ozon subject:отчёт newer_than:30d». Пустая строка — все письма.' },
        limit: { type: 'integer', description: 'Сколько писем вернуть, 1-100 (по умолчанию 20).' },
        pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
      }),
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
            value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '',
          ]);
        },
      },
      async execute(args, exec) {
        const query = stringArg(args, 'query') ?? '';
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 20;
        const pageToken = stringArg(args, 'pageToken');
        const found = await google.searchMessagesPage(query, limit, pageToken, exec?.signal);
        const ids = (Array.isArray(found.messages) ? found.messages : [])
          .map((message) => (typeof message?.id === 'string' ? message.id : undefined))
          .filter((id) => id !== undefined);
        const messages = [];
        for (const id of ids) {
          const message = await google.getMessage(id, 'metadata', exec?.signal);
          const card = summarizeMessage(message, id);
          if (typeof message?.threadId === 'string') card.threadId = message.threadId;
          messages.push(card);
        }
        const result = { count: messages.length, messages };
        if (typeof found.nextPageToken === 'string' && found.nextPageToken !== '') result.nextPageToken = found.nextPageToken;
        return result;
      },
    },
    {
      name: 'gmail_read',
      description:
        'Читает письмо Gmail целиком: отправитель, получатели, тема, дата, текст (HTML приводится к обычному тексту) и список вложений с их id. Сами вложения скачивает gmail_attachment.',
      parameters: objectSchema(
        {
          messageId: { type: 'string', description: 'Id письма из gmail_search или gmail_read.' },
          maxChars: { type: 'integer', description: 'Предел длины текста, 500-200000 (по умолчанию 20000).' },
        },
        ['messageId'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = [
            'Письмо «' + value.subject + '»',
            value.from ? 'От: ' + value.from : '',
            value.to ? 'Кому: ' + value.to : '',
            value.cc ? 'Копия: ' + value.cc : '',
            value.date ? 'Дата: ' + value.date : '',
            value.messageId ? 'Message-ID: ' + value.messageId : '',
            (value.attachments ?? []).length > 0
              ? 'Вложения: ' + value.attachments.map((file) => file.filename + ' (' + file.size + ' байт, attachmentId ' + file.attachmentId + ')').join('; ')
              : '',
            value.truncated ? '[текст обрезан: повторите с большим maxChars]' : '',
            '',
            value.text,
          ];
          return text(lines);
        },
      },
      async execute(args, exec) {
        const messageId = requiredString(args, 'messageId', 'id письма из gmail_search');
        const maxChars = Number.isInteger(args.maxChars) ? Math.min(Math.max(args.maxChars, 500), 200000) : cfg.maxChars;
        const message = await google.getMessage(messageId, 'full', exec?.signal);
        const full = messageText(message.payload);
        const card = summarizeMessage(message, messageId);
        const headers = message?.payload?.headers ?? [];
        return {
          id: card.id,
          threadId: typeof message?.threadId === 'string' ? message.threadId : '',
          from: card.from,
          to: headerValue(headers, 'To'),
          cc: headerValue(headers, 'Cc'),
          subject: card.subject,
          date: card.date,
          messageId: headerValue(headers, 'Message-ID'),
          labels: Array.isArray(message?.labelIds) ? message.labelIds : [],
          attachments: listAttachments(message?.payload),
          length: full.length,
          truncated: full.length > maxChars,
          text: full.length > maxChars ? full.slice(0, maxChars) : full,
        };
      },
    },
    {
      name: 'gmail_thread',
      description:
        'Показывает переписку Gmail целиком по id цепочки из gmail_read или gmail_search: все письма по порядку с отправителем, датой и текстом.',
      parameters: objectSchema(
        {
          threadId: { type: 'string', description: 'Id переписки (threadId) из gmail_read или gmail_search.' },
          maxChars: { type: 'integer', description: 'Предел длины текста одного письма, 500-200000 (по умолчанию 8000).' },
        },
        ['threadId'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = ['Переписка ' + value.threadId + ', писем: ' + value.count];
          for (const letter of value.messages) {
            lines.push('', '--- ' + (letter.date || '') + ' — ' + (letter.from || '') + ' — «' + (letter.subject || '') + '»', letter.truncated ? '[текст обрезан]' : '', letter.text);
          }
          return text(lines);
        },
      },
      async execute(args, exec) {
        const threadId = requiredString(args, 'threadId', 'id переписки');
        const limit = Number.isInteger(args.maxChars) ? Math.min(Math.max(args.maxChars, 500), 200000) : 8000;
        const thread = await google.getThread(threadId, exec?.signal);
        const messages = (Array.isArray(thread.messages) ? thread.messages : []).map((message) => {
          const card = summarizeMessage(message, message?.id);
          const body = messageText(message.payload);
          return {
            id: card.id,
            from: card.from,
            subject: card.subject,
            date: card.date,
            length: body.length,
            truncated: body.length > limit,
            text: body.length > limit ? body.slice(0, limit) : body,
          };
        });
        return { threadId: thread.id ?? threadId, count: messages.length, messages };
      },
    },
    {
      name: 'gmail_labels',
      description:
        'Работает с ярлыками Gmail. action=list показывает системные и пользовательские ярлыки с id; create создаёт новый; rename переименовывает; delete удаляет пользовательский ярлык (системные удалить нельзя).',
      parameters: objectSchema({
        action: { type: 'string', enum: ['list', 'create', 'rename', 'delete'], description: 'list (по умолчанию), create, rename или delete.' },
        name: { type: 'string', description: 'Название ярлыка для create и rename.' },
        labelId: { type: 'string', description: 'Id ярлыка для rename и delete; можно взять из списка.' },
      }),
      isConcurrencySafe: (args) => (args.action ?? 'list') === 'list',
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'list') return text(['Ярлыки:', ...value.labels.map((label) => '- ' + label.name + ' — ' + label.id + (label.type === 'system' ? ' (системный)' : ''))]);
          if (value.action === 'delete') return text(['Ярлык ' + value.labelId + ' удалён.']);
          return text(['Ярлык «' + value.label.name + '» — ' + value.label.id]);
        },
      },
      async execute(args, exec) {
        const action = stringArg(args, 'action') ?? 'list';
        if (action === 'list') {
          const payload = await google.listLabels(exec?.signal);
          const labels = (Array.isArray(payload.labels) ? payload.labels : []).map((label) => ({ id: label.id, name: label.name, type: label.type }));
          return { action: 'list', count: labels.length, labels };
        }
        if (action === 'create') {
          const name = requiredString(args, 'name', 'название ярлыка');
          const created = await googleCall('/labels', exec, { method: 'POST', body: { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' }, action: 'создании ярлыка' });
          return { action, label: { id: created.id, name: created.name ?? name, type: created.type ?? 'user' } };
        }
        if (action === 'rename') {
          const labelId = requiredString(args, 'labelId', 'id ярлыка');
          const name = requiredString(args, 'name', 'новое название ярлыка');
          const updated = await googleCall('/labels/' + encodeURIComponent(labelId), exec, { method: 'PATCH', body: { name }, action: 'переименовании ярлыка' });
          return { action, label: { id: labelId, name: updated.name ?? name, type: updated.type ?? 'user' } };
        }
        if (action === 'delete') {
          const labelId = requiredString(args, 'labelId', 'id ярлыка');
          await googleCall('/labels/' + encodeURIComponent(labelId), exec, { method: 'DELETE', action: 'удалении ярлыка' });
          return { action, labelId, deleted: true };
        }
        throw new Error('Неизвестное действие ярлыков: ' + action);
      },
    },
    {
      name: 'gmail_send',
      description:
        'Отправляет новое письмо с вашего адреса Gmail. Текст обычный (UTF-8), можно добавить скрытую копию и вложения из локальных файлов. Вызов необратим: письмо уходит сразу. Для ответа используйте gmail_reply, для пересылки — gmail_forward.',
      parameters: objectSchema(
        {
          to: { type: 'string', description: 'Адрес получателя (несколько — через запятую).' },
          subject: { type: 'string', description: 'Тема письма.' },
          body: { type: 'string', description: 'Текст письма (обычный текст).' },
          cc: { type: 'string', description: 'Копия, необязательно.' },
          bcc: { type: 'string', description: 'Скрытая копия, необязательно.' },
          attachments: { type: 'array', items: { type: 'string' }, description: 'Пути к локальным файлам для вложений (до 24 МБ суммарно).' },
        },
        ['to', 'subject', 'body'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) =>
          text(['Письмо отправлено: ' + value.to + ' — «' + value.subject + '» (id ' + value.id + ')' + (value.attachments > 0 ? ', вложений: ' + value.attachments : '') + '.']),
      },
      async execute(args, exec) {
        const to = requiredString(args, 'to', 'адрес получателя');
        const subject = requiredString(args, 'subject', 'тема письма');
        const body = typeof args.body === 'string' ? args.body : '';
        const cc = stringArg(args, 'cc');
        const bcc = stringArg(args, 'bcc');
        const files = await readAttachmentFiles(stringList(args.attachments), exec);
        const raw = buildRawMessage({ to, cc, bcc, subject, body, attachments: files });
        const sent = await google.sendMessage(raw, exec?.signal);
        return { id: typeof sent.id === 'string' ? sent.id : '', threadId: sent.threadId ?? '', to, subject, attachments: files.length };
      },
    },
    {
      name: 'gmail_reply',
      description:
        'Отправляет ответ на письмо из gmail_search/gmail_read в той же цепочке: сам подставляет получателя, тему «Re: …» и заголовки цитирования. replyAll=true отвечает всем участникам исходного письма, кроме вас. Вызов необратим.',
      parameters: objectSchema(
        {
          messageId: { type: 'string', description: 'Id исходного письма из gmail_search или gmail_read.' },
          body: { type: 'string', description: 'Текст ответа.' },
          replyAll: { type: 'boolean', description: 'Ответить всем участникам исходного письма (по умолчанию false).' },
          to: { type: 'string', description: 'Дополнительные или заменяющие получатели через запятую; по умолчанию — отправитель исходного письма.' },
          cc: { type: 'string', description: 'Дополнительная копия через запятую.' },
          bcc: { type: 'string', description: 'Скрытая копия.' },
          subject: { type: 'string', description: 'Тема, если нужно переопределить «Re: …».' },
          attachments: { type: 'array', items: { type: 'string' }, description: 'Пути к локальным файлам для вложений.' },
        },
        ['messageId', 'body'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Ответ отправлен: ' + value.to + (value.cc ? ', копия ' + value.cc : '') + ' — «' + value.subject + '» (id ' + value.id + ').']),
      },
      async execute(args, exec) {
        const messageId = requiredString(args, 'messageId', 'id исходного письма');
        const body = typeof args.body === 'string' ? args.body : '';
        const original = await google.getMessage(messageId, 'metadata', exec?.signal);
        const headers = original?.payload?.headers ?? [];
        const from = headerValue(headers, 'From');
        const origTo = emailAddresses(headerValue(headers, 'To'));
        const origCc = emailAddresses(headerValue(headers, 'Cc'));
        const self = await ownEmail(exec);
        const givenTo = emailAddresses(stringArg(args, 'to') ?? '');
        const replyAll = args.replyAll === true;
        let toList;
        const fromEmails = emailAddresses(from);
        if (replyAll) {
          toList = mergeAddresses([givenTo.length > 0 ? givenTo : fromEmails, origTo], [self]);
          if (toList.length === 0) toList = fromEmails.length > 0 ? fromEmails : [from];
        } else if (givenTo.length > 0) {
          toList = [stringArg(args, 'to')];
        } else {
          toList = [from];
        }
        const to = toList.join(', ');
        const ccList = replyAll ? mergeAddresses([emailAddresses(stringArg(args, 'cc') ?? ''), origCc], [self, ...toList]) : emailAddresses(stringArg(args, 'cc') ?? '');
        const cc = ccList.join(', ') || undefined;
        const bcc = stringArg(args, 'bcc');
        const origSubject = headerValue(headers, 'Subject');
        const subject = stringArg(args, 'subject') ?? (origSubject.match(/^re:/i) ? origSubject : 'Re: ' + origSubject);
        const origMessageId = headerValue(headers, 'Message-ID');
        const origRefs = headerValue(headers, 'References');
        const references = [origRefs, origMessageId].filter((part) => part.trim() !== '').join(' ');
        const files = await readAttachmentFiles(stringList(args.attachments), exec);
        const raw = buildRawMessage({ to, cc, bcc, subject, body, inReplyTo: origMessageId, references, attachments: files });
        const payload = { raw };
        if (typeof original?.threadId === 'string' && original.threadId !== '') payload.threadId = original.threadId;
        const sent = await google.sendMessage(payload, exec?.signal);
        return { id: typeof sent.id === 'string' ? sent.id : '', threadId: sent.threadId ?? original?.threadId ?? '', to, cc: cc ?? '', subject, attachments: files.length };
      },
    },
    {
      name: 'gmail_forward',
      description:
        'Пересылает письмо другому адресату: подставляет тему «Fwd: …», добавляет исходный текст и по умолчанию прикладывает исходные вложения. Вызов необратим: письмо уходит сразу.',
      parameters: objectSchema(
        {
          messageId: { type: 'string', description: 'Id пересылаемого письма из gmail_search или gmail_read.' },
          to: { type: 'string', description: 'Кому переслать (несколько — через запятую).' },
          body: { type: 'string', description: 'Сопроводительный текст перед цитатой, необязательно.' },
          cc: { type: 'string', description: 'Копия, необязательно.' },
          subject: { type: 'string', description: 'Тема, если нужно переопределить «Fwd: …».' },
          attachments: { type: 'array', items: { type: 'string' }, description: 'Дополнительные локальные файлы к пересылке.' },
          includeAttachments: { type: 'boolean', description: 'Приложить исходные вложения письма (по умолчанию true).' },
        },
        ['messageId', 'to'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Письмо переслано: ' + value.to + ' — «' + value.subject + '» (id ' + value.id + ', вложений ' + value.attachments + ').']),
      },
      async execute(args, exec) {
        const messageId = requiredString(args, 'messageId', 'id пересылаемого письма');
        const to = requiredString(args, 'to', 'адрес получателя');
        const cc = stringArg(args, 'cc');
        const original = await google.getMessage(messageId, 'full', exec?.signal);
        const headers = original?.payload?.headers ?? [];
        const origSubject = headerValue(headers, 'Subject');
        const subject = stringArg(args, 'subject') ?? (origSubject.match(/^fwd?:/i) ? origSubject : 'Fwd: ' + origSubject);
        const originalText = messageText(original.payload);
        const intro = typeof args.body === 'string' && args.body.trim() !== '' ? args.body.trim() + '\n\n' : '';
        const quoted =
          '---------- Пересланное сообщение ----------\n' +
          'От: ' + headerValue(headers, 'From') + '\n' +
          'Дата: ' + headerValue(headers, 'Date') + '\n' +
          'Кому: ' + headerValue(headers, 'To') + '\n' +
          'Тема: ' + origSubject + '\n\n' + originalText;
        const files = await readAttachmentFiles(stringList(args.attachments), exec);
        if (args.includeAttachments !== false) {
          for (const file of listAttachments(original?.payload)) {
            const payload = await googleCall('/messages/' + encodeURIComponent(messageId) + '/attachments/' + encodeURIComponent(file.attachmentId), exec);
            files.push({ filename: file.filename, mimeType: file.mimeType, data: decodeBase64UrlBuffer(payload.data ?? '') });
          }
        }
        const raw = buildRawMessage({ to, cc, subject, body: intro + quoted, attachments: files });
        const sent = await google.sendMessage(raw, exec?.signal);
        return { id: typeof sent.id === 'string' ? sent.id : '', threadId: sent.threadId ?? '', to, subject, attachments: files.length };
      },
    },
    {
      name: 'gmail_draft',
      description:
        'Работает с черновиками Gmail. action=create создаёт черновик (получатель, тема, текст, вложения); list показывает черновики; send отправляет черновик по draftId; delete удаляет черновик.',
      parameters: objectSchema(
        {
          action: { type: 'string', enum: ['create', 'list', 'send', 'delete'], description: 'create, list, send или delete.' },
          draftId: { type: 'string', description: 'Id черновика для send и delete.' },
          to: { type: 'string', description: 'Получатель (несколько — через запятую).' },
          subject: { type: 'string', description: 'Тема письма.' },
          body: { type: 'string', description: 'Текст письма.' },
          cc: { type: 'string', description: 'Копия, необязательно.' },
          bcc: { type: 'string', description: 'Скрытая копия, необязательно.' },
          attachments: { type: 'array', items: { type: 'string' }, description: 'Пути к локальным файлам для вложений.' },
          threadId: { type: 'string', description: 'Id переписки, если черновик должен попасть в существующую цепочку.' },
          limit: { type: 'integer', description: 'Сколько черновиков показать в list, 1-50 (по умолчанию 20).' },
        },
        ['action'],
      ),
      isConcurrencySafe: (args) => args.action === 'list',
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'create') return text(['Черновик создан: «' + value.subject + '» для ' + value.to + ' (draftId ' + value.id + '). Отправить: gmail_draft action=send.']);
          if (value.action === 'list') {
            if (value.count === 0) return text(['Черновиков нет.']);
            return text(['Черновики (' + value.count + '):', ...value.drafts.map((draft) => '- «' + draft.subject + '»' + (draft.to ? ' → ' + draft.to : '') + ' — draftId ' + draft.id)]);
          }
          if (value.action === 'send') return text(['Черновик отправлен (id ' + value.id + ').']);
          return text(['Черновик ' + value.draftId + ' удалён.']);
        },
      },
      async execute(args, exec) {
        const action = requiredString(args, 'action', 'create, list, send или delete');
        if (action === 'create') {
          const to = requiredString(args, 'to', 'адрес получателя');
          const subject = requiredString(args, 'subject', 'тема письма');
          const body = typeof args.body === 'string' ? args.body : '';
          const files = await readAttachmentFiles(stringList(args.attachments), exec);
          const raw = buildRawMessage({ to, cc: stringArg(args, 'cc'), bcc: stringArg(args, 'bcc'), subject, body, attachments: files });
          const message = { raw };
          const threadId = stringArg(args, 'threadId');
          if (threadId !== undefined) message.threadId = threadId;
          const created = await googleCall('/drafts', exec, { method: 'POST', body: { message }, action: 'создании черновика' });
          return { action, id: created.id ?? '', messageId: created.message?.id ?? '', threadId: created.message?.threadId ?? threadId ?? '', to, subject };
        }
        if (action === 'list') {
          const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 50) : 20;
          const listed = await googleCall('/drafts?maxResults=' + limit, exec);
          const drafts = [];
          for (const item of Array.isArray(listed.drafts) ? listed.drafts : []) {
            const full = await googleCall('/drafts/' + encodeURIComponent(item.id) + '?format=metadata', exec);
            const headers = full?.message?.payload?.headers ?? [];
            drafts.push({ id: item.id, messageId: full?.message?.id ?? item.message?.id ?? '', subject: headerValue(headers, 'Subject'), to: headerValue(headers, 'To'), snippet: full?.message?.snippet ?? '' });
          }
          return { action, count: drafts.length, drafts };
        }
        if (action === 'send') {
          const draftId = requiredString(args, 'draftId', 'id черновика');
          const sent = await googleCall('/drafts/send', exec, { method: 'POST', body: { id: draftId }, action: 'отправке черновика' });
          return { action, id: sent.id ?? '', draftId };
        }
        if (action === 'delete') {
          const draftId = requiredString(args, 'draftId', 'id черновика');
          await googleCall('/drafts/' + encodeURIComponent(draftId), exec, { method: 'DELETE', action: 'удалении черновика' });
          return { action, draftId, deleted: true };
        }
        throw new Error('Неизвестное действие черновиков: ' + action);
      },
    },
    {
      name: 'gmail_modify',
      description:
        'Меняет состояние писем Gmail: навешивает или снимает ярлыки, убирает из входящих (archive), возвращает во входящие, отмечает прочитанным/непрочитанным, ставит или снимает звезду, отправляет в корзину, восстанавливает из корзины или удаляет навсегда. Письма выбираются списком ids или запросом query (не более limit). Действия с корзиной и удалением необратимы.',
      parameters: objectSchema(
        {
          action: {
            type: 'string',
            enum: ['add_labels', 'remove_labels', 'archive', 'unarchive', 'mark_read', 'mark_unread', 'star', 'unstar', 'trash', 'untrash', 'delete'],
            description: 'Что сделать с выбранными письмами.',
          },
          ids: { type: 'array', items: { type: 'string' }, description: 'Id писем из gmail_search; рекомендуется для точных операций.' },
          query: { type: 'string', description: 'Запрос Gmail вместо ids, например «from:ozon is:unread». Обрабатывает не больше limit писем.' },
          limit: { type: 'integer', description: 'Сколько писем обработать по query, 1-50 (по умолчанию 10).' },
          labels: { type: 'array', items: { type: 'string' }, description: 'Названия или id ярлыков для add_labels/remove_labels, например ["Ozon"] или ["Label_1"].' },
        },
        ['action'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = ['Действие ' + value.action + ': обработано ' + value.count + ' писем.'];
          if (value.ids?.length) lines.push('Ids: ' + value.ids.join(', '));
          for (const item of value.failed ?? []) lines.push('Не удалось ' + item.id + ': ' + item.error);
          return text(lines);
        },
      },
      async execute(args, exec) {
        const action = requiredString(args, 'action', 'действие над письмами');
        let ids = stringList(args.ids, false);
        if (ids.length === 0) {
          const query = stringArg(args, 'query');
          if (query === undefined) throw new Error('Нужен параметр ids (список id писем) или query (запрос Gmail).');
          const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 50) : 10;
          const found = await google.searchMessages(query, limit, exec?.signal);
          ids = (Array.isArray(found.messages) ? found.messages : []).map((item) => item?.id).filter((id) => typeof id === 'string');
        }
        if (ids.length === 0) return { action, count: 0, ids: [], failed: [] };
        if (ids.length > 200) throw new Error('За один раз можно обработать не больше 200 писем — разделите ids на части.');
        let labels = stringList(args.labels, false);
        if (action === 'add_labels' || action === 'remove_labels') {
          if (labels.length === 0) throw new Error('Для add_labels и remove_labels нужен параметр labels: названия или id ярлыков.');
          const listing = await google.listLabels(exec?.signal);
          const all = Array.isArray(listing.labels) ? listing.labels : [];
          labels = labels.map((label) => {
            const byId = all.find((item) => item.id === label);
            if (byId) return byId.id;
            const byName = all.find((item) => String(item.name).toLowerCase() === label.toLowerCase());
            if (byName) return byName.id;
            throw new Error('Ярлык «' + label + '» не найден. Посмотрите доступные: gmail_labels action=list.');
          });
        }
        let addLabelIds = [];
        let removeLabelIds = [];
        let endpoint = 'modify';
        let method = 'POST';
        if (action === 'add_labels') addLabelIds = labels;
        else if (action === 'remove_labels') removeLabelIds = labels;
        else if (action === 'archive') removeLabelIds = ['INBOX'];
        else if (action === 'unarchive') addLabelIds = ['INBOX'];
        else if (action === 'mark_read') removeLabelIds = ['UNREAD'];
        else if (action === 'mark_unread') addLabelIds = ['UNREAD'];
        else if (action === 'star') addLabelIds = ['STARRED'];
        else if (action === 'unstar') removeLabelIds = ['STARRED'];
        else if (action === 'trash' || action === 'untrash') endpoint = action;
        else if (action === 'delete') {
          endpoint = '';
          method = 'DELETE';
        } else throw new Error('Неизвестное действие: ' + action);
        const doneIds = [];
        const failed = [];
        for (const id of ids) {
          try {
            const suffix = endpoint === 'modify' ? '/modify' : endpoint === '' ? '' : '/' + endpoint;
            await googleCall('/messages/' + encodeURIComponent(id) + suffix, exec, {
              method,
              body: endpoint === 'modify' ? { addLabelIds, removeLabelIds } : undefined,
              action: 'изменении письма',
            });
            doneIds.push(id);
          } catch (error) {
            failed.push({ id, error: String(error?.message ?? error) });
          }
        }
        return { action, count: doneIds.length, ids: doneIds, failed };
      },
    },
    {
      name: 'gmail_attachment',
      description:
        'Скачивает вложение из письма Gmail в файл на компьютере. Нужны messageId и attachmentId из gmail_read; если в письме одно вложение, attachmentId можно не указывать. Без path файл сохраняется в рабочую папку сессии.',
      parameters: objectSchema(
        {
          messageId: { type: 'string', description: 'Id письма из gmail_search или gmail_read.' },
          attachmentId: { type: 'string', description: 'attachmentId из списка вложений в gmail_read; необязателен, если вложение одно.' },
          path: { type: 'string', description: 'Куда сохранить файл или папка; по умолчанию рабочая папка сессии и имя вложения.' },
        },
        ['messageId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Вложение «' + value.filename + '» сохранено: ' + value.path + ' (' + value.bytes + ' байт).']),
      },
      async execute(args, exec) {
        const messageId = requiredString(args, 'messageId', 'id письма');
        const message = await google.getMessage(messageId, 'full', exec?.signal);
        const files = listAttachments(message?.payload);
        if (files.length === 0) throw new Error('В этом письме нет вложений.');
        let attachmentId = stringArg(args, 'attachmentId');
        let chosen;
        if (attachmentId === undefined) {
          if (files.length !== 1) {
            throw new Error('В письме несколько вложений — укажите attachmentId: ' + files.map((file) => file.filename + ' (' + file.attachmentId + ')').join('; '));
          }
          chosen = files[0];
        } else {
          chosen = files.find((file) => file.attachmentId === attachmentId);
          if (!chosen) throw new Error('Вложение с таким attachmentId не найдено. Доступные: ' + files.map((file) => file.filename + ' (' + file.attachmentId + ')').join('; '));
        }
        let target = stringArg(args, 'path');
        if (target !== undefined && (target.endsWith('/') || target.endsWith('\\'))) target = join(target, sanitizeName(chosen.filename));
        else if (target === undefined) target = sanitizeName(chosen.filename);
        const saved = await saveAttachmentBytes(messageId, chosen, target, exec);
        return { messageId, attachmentId: chosen.attachmentId, filename: chosen.filename, mimeType: chosen.mimeType, path: saved.path, bytes: saved.bytes };
      },
    },
  ];
  return definitions;
}
