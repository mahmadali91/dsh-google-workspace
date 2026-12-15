/**
 * Инструменты Google Chat: пространства, сообщения и отправка.
 *
 * @module dsh-google-workspace/tools/chat
 */
import { anyObject, objectSchema, text, stringArg, requiredString } from '../helpers.js';

const CHAT = 'https://chat.googleapis.com/v1';

/** Имя пространства в формате spaces/…; принимает и короткий id. */
function spaceName(value) {
  const raw = requiredString({ space: value }, 'space', 'имя пространства из gchat_spaces');
  return raw.startsWith('spaces/') ? raw : 'spaces/' + raw;
}

/** Путь ресурса spaces/… с кодированием только сегментов. */
function spacePath(space) {
  return space.split('/').map(encodeURIComponent).join('/');
}

/** Собирает определения инструментов Google Chat. */
export function buildChatTools({ google }) {
  return [
    {
      name: 'gchat_spaces',
      description: 'Показывает пространства Google Chat, в которых состоит аккаунт: имя spaces/…, название и тип (GROUP_CHAT, DIRECT_MESSAGE, SPACE). Нужен аккаунт Google Workspace и включённый Chat API.',
      parameters: objectSchema({
        limit: { type: 'integer', description: 'Сколько пространств вернуть, 1-100 (по умолчанию 50).' },
        pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Пространства Chat не найдены.']);
          return text(['Пространства Chat (' + value.count + '):', ...value.spaces.map((space) => '- ' + (space.displayName || '(без названия)') + ' [' + space.type + '] — ' + space.name), value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '']);
        },
      },
      async execute(args, exec) {
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 50;
        const params = new URLSearchParams({ pageSize: String(limit) });
        const pageToken = stringArg(args, 'pageToken');
        if (pageToken !== undefined) params.set('pageToken', pageToken);
        const payload = await google.call(CHAT + '/spaces?' + params.toString(), { signal: exec?.signal, action: 'списке пространств Chat' });
        const spaces = (Array.isArray(payload.spaces) ? payload.spaces : []).map((space) => ({ name: space.name, displayName: space.displayName ?? '', type: space.spaceType ?? 'SPACE', threaded: space.spaceThreadingState === 'THREADED_MESSAGES' }));
        const result = { count: spaces.length, spaces };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
    {
      name: 'gchat_messages',
      description: 'Показывает последние сообщения пространства Google Chat: отправителя, время, текст и ветку. space — имя spaces/… из gchat_spaces.',
      parameters: objectSchema(
        {
          space: { type: 'string', description: 'Имя пространства spaces/… из gchat_spaces.' },
          limit: { type: 'integer', description: 'Сколько сообщений вернуть, 1-100 (по умолчанию 50).' },
          pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
        },
        ['space'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Сообщений нет.']);
          return text([
            'Сообщения (' + value.count + '):',
            ...value.messages.map((message) => '- ' + (message.createTime || '') + ' — ' + (message.sender || '?') + ': ' + message.text.replace(/\n+/g, ' ').slice(0, 300)),
            value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '',
          ]);
        },
      },
      async execute(args, exec) {
        const space = spaceName(args.space);
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 50;
        const params = new URLSearchParams({ pageSize: String(limit) });
        const pageToken = stringArg(args, 'pageToken');
        if (pageToken !== undefined) params.set('pageToken', pageToken);
        const payload = await google.call(CHAT + '/' + spacePath(space) + '/messages?' + params.toString(), { signal: exec?.signal, action: 'чтении сообщений Chat' });
        const messages = (Array.isArray(payload.messages) ? payload.messages : []).map((message) => ({
          name: message.name,
          sender: message.sender?.displayName ?? message.sender?.name ?? '',
          createTime: message.createTime ?? '',
          text: typeof message.text === 'string' ? message.text : '',
          thread: message.thread?.name ?? '',
        }));
        const result = { space, count: messages.length, messages };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
    {
      name: 'gchat_send',
      description: 'Отправляет сообщение в пространство Google Chat от имени пользователя. space — имя spaces/… из gchat_spaces; thread — необязательное имя ветки thread.name из gchat_messages. Вызов необратим: сообщение уходит сразу.',
      parameters: objectSchema(
        {
          space: { type: 'string', description: 'Имя пространства spaces/… из gchat_spaces.' },
          text: { type: 'string', description: 'Текст сообщения.' },
          thread: { type: 'string', description: 'Имя ветки thread.name из gchat_messages, необязательно.' },
        },
        ['space', 'text'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Сообщение отправлено в ' + value.space + ' (id ' + value.name + '):', value.text]),
      },
      async execute(args, exec) {
        const space = spaceName(args.space);
        const body = { text: requiredString(args, 'text', 'текст сообщения'), messageId: 'dsh-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) };
        const thread = stringArg(args, 'thread');
        if (thread !== undefined) body.thread = { name: thread };
        const created = await google.call(CHAT + '/' + spacePath(space) + '/messages?messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD', {
          method: 'POST',
          body,
          signal: exec?.signal,
          action: 'отправке сообщения Chat',
        });
        return { space, name: created.name ?? '', text: created.text ?? body.text, createTime: created.createTime ?? '', thread: created.thread?.name ?? thread ?? '' };
      },
    },
  ];
}