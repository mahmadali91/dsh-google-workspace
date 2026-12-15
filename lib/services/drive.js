/**
 * Инструменты Google Диска: поиск любых файлов, папки, копирование, корзина,
 * права доступа, комментарии, загрузка с конвертацией и экспорт.
 *
 * @module dsh-google-workspace/tools/drive
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import {
  anyObject,
  objectSchema,
  text,
  stringArg,
  requiredString,
  stringList,
  fileIdOf,
  requiredFileId,
  FILE_ID_DESCRIPTION,
  resolveLocalPath,
  sanitizeName,
  mimeFromName,
  driveKind,
  driveQuote,
  defaultExportFor,
  CONFIRM_DELETE,
  DOC_MIME,
  SHEET_MIME,
  SLIDE_MIME,
  FOLDER_MIME,
} from '../helpers.js';
import { EXPORT_TYPES, EXPORT_FORMATS_BY_KIND } from '../google.js';

const DRIVE = 'https://www.googleapis.com/drive/v3';
const FILE_FIELDS = 'id,name,mimeType,modifiedTime,createdTime,size,webViewLink,parents,owners(emailAddress,displayName),trashed,shared';
const LIST_FIELDS = 'nextPageToken,files(' + FILE_FIELDS + ')';

/** Краткое представление файла Диска. */
function fileView(file) {
  const mime = typeof file.mimeType === 'string' ? file.mimeType : '';
  const view = {
    id: file.id,
    name: typeof file.name === 'string' ? file.name : '',
    mimeType: mime,
    type: driveKind(mime),
    modifiedTime: typeof file.modifiedTime === 'string' ? file.modifiedTime : '',
    webViewLink: typeof file.webViewLink === 'string' ? file.webViewLink : '',
  };
  if (typeof file.createdTime === 'string') view.createdTime = file.createdTime;
  if (file.size !== undefined) view.size = typeof file.size === 'string' ? Number(file.size) : file.size;
  if (Array.isArray(file.parents)) view.parents = file.parents;
  if (Array.isArray(file.owners)) view.owners = file.owners.map((owner) => ({ emailAddress: owner.emailAddress, displayName: owner.displayName }));
  if (typeof file.trashed === 'boolean') view.trashed = file.trashed;
  if (typeof file.shared === 'boolean') view.shared = file.shared;
  return view;
}

const KIND_LABELS = {
  doc: 'документ',
  sheet: 'таблица',
  slide: 'презентация',
  form: 'форма',
  folder: 'папка',
  pdf: 'PDF',
  image: 'изображение',
  text: 'текст',
  google: 'файл Google',
  file: 'файл',
};

/** Строка списка файлов для отчёта. */
function fileLine(file) {
  return (
    '- [' + (KIND_LABELS[file.type] ?? file.type) + '] «' + file.name + '» — ' + file.id +
    (file.modifiedTime ? ' — ' + file.modifiedTime : '') +
    (file.size !== undefined ? ' — ' + file.size + ' байт' : '') +
    (file.webViewLink ? ' — ' + file.webViewLink : '')
  );
}

/** Права доступа файла в читаемом виде. */
function permissionView(permission) {
  return {
    id: permission.id,
    type: permission.type,
    role: permission.role,
    emailAddress: typeof permission.emailAddress === 'string' ? permission.emailAddress : '',
    domain: typeof permission.domain === 'string' ? permission.domain : '',
    displayName: typeof permission.displayName === 'string' ? permission.displayName : '',
    allowFileDiscovery: permission.allowFileDiscovery === true,
    deleted: permission.deleted === true,
  };
}

/** Комментарий Диска в читаемом виде. */
function commentView(comment) {
  return {
    id: comment.id,
    author: comment.author?.displayName ?? comment.author?.emailAddress ?? '',
    content: typeof comment.content === 'string' ? comment.content : '',
    createdTime: comment.createdTime ?? '',
    modifiedTime: comment.modifiedTime ?? '',
    resolved: comment.resolved === true,
    quotedText: comment.quotedFileContent?.value ?? '',
    replies: (Array.isArray(comment.replies) ? comment.replies : []).map((reply) => ({
      id: reply.id,
      author: reply.author?.displayName ?? reply.author?.emailAddress ?? '',
      content: typeof reply.content === 'string' ? reply.content : '',
      createdTime: reply.createdTime ?? '',
    })),
  };
}

/** Собирает определения инструментов Диска. */
export function buildDriveTools({ google }) {
  const definitions = [
    {
      name: 'gdrive_search',
      description:
        'Ищет файлы на Google Диске по названию (query), содержимому (content) и типу: документы, таблицы, презентации, формы, папки, PDF, изображения, текст. Возвращает id, тип, размер, владельцев, ссылку и время изменения. Для папки передайте folderId, чтобы увидеть её содержимое через gdrive_list.',
      parameters: objectSchema({
        query: { type: 'string', description: 'Часть названия файла; пустая строка — последние изменённые файлы.' },
        content: { type: 'string', description: 'Текст, который встречается внутри файла (полнотекстовый поиск Google Диска).' },
        type: { type: 'string', enum: ['any', 'doc', 'sheet', 'slide', 'form', 'folder', 'pdf', 'image', 'text'], description: 'Тип файла: doc, sheet, slide, form, folder, pdf, image, text или any (по умолчанию).' },
        folderId: { type: 'string', description: 'Показать только файлы внутри этой папки (id папки).' },
        trashed: { type: 'boolean', description: 'Искать среди удалённых в корзину (по умолчанию false).' },
        ownedByMe: { type: 'boolean', description: 'Только файлы, которыми владеет аккаунт.' },
        sharedWithMe: { type: 'boolean', description: 'Только файлы, которыми поделились со мной.' },
        limit: { type: 'integer', description: 'Сколько файлов вернуть, 1-100 (по умолчанию 20).' },
        pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Ничего не найдено. Измените запрос или проверьте доступ к файлу.']);
          return text([
            'Найдено ' + value.count + ':',
            ...value.files.map(fileLine),
            value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '',
          ]);
        },
      },
      async execute(args, exec) {
        const query = stringArg(args, 'query') ?? '';
        const type = stringArg(args, 'type') ?? 'any';
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 20;
        const clauses = [args.trashed === true ? 'trashed = true' : 'trashed = false'];
        const mimeClauses = {
          doc: "mimeType = '" + DOC_MIME + "'",
          sheet: "mimeType = '" + SHEET_MIME + "'",
          slide: "mimeType = '" + SLIDE_MIME + "'",
          form: "mimeType = 'application/vnd.google-apps.form'",
          folder: "mimeType = '" + FOLDER_MIME + "'",
          pdf: "mimeType = 'application/pdf'",
          image: "mimeType contains 'image/'",
          text: "(mimeType contains 'text/' or mimeType = 'application/json')",
        };
        if (type !== 'any') {
          const clause = mimeClauses[type];
          if (clause === undefined) throw new Error('Неизвестный тип файла: ' + type + '. Допустимо: any, doc, sheet, slide, form, folder, pdf, image, text.');
          clauses.push(clause);
        }
        if (query !== '') clauses.push('name contains ' + driveQuote(query));
        const content = stringArg(args, 'content');
        if (content !== undefined) clauses.push('fullText contains ' + driveQuote(content));
        const folderId = fileIdOf(stringArg(args, 'folderId') ?? '');
        if (folderId !== undefined) clauses.push(driveQuote(folderId) + ' in parents');
        if (args.ownedByMe === true) clauses.push("'me' in owners");
        if (args.sharedWithMe === true) clauses.push('sharedWithMe = true');
        const payload = await google.searchFiles(clauses.join(' and '), limit, exec?.signal, stringArg(args, 'pageToken'));
        const files = (Array.isArray(payload.files) ? payload.files : []).map(fileView);
        const result = { count: files.length, files };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
    {
      name: 'gdrive_list',
      description: 'Показывает содержимое папки Google Диска: файлы и вложенные папки с id, типом, размером и ссылками. Без folderId показывает корень «Мой диск». Поддерживает продолжение по nextPageToken.',
      parameters: objectSchema({
        folderId: { type: 'string', description: 'Id папки или ссылка на неё; по умолчанию корень «Мой диск».' },
        limit: { type: 'integer', description: 'Сколько файлов вернуть, 1-100 (по умолчанию 50).' },
        pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Папка пуста.']);
          return text(['Содержимое папки ' + value.folderId + ' (' + value.count + '):', ...value.files.map(fileLine), value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '']);
        },
      },
      async execute(args, exec) {
        const folderId = fileIdOf(stringArg(args, 'folderId') ?? '') ?? 'root';
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 50;
        const params = new URLSearchParams({
          q: driveQuote(folderId) + ' in parents and trashed = false',
          pageSize: String(limit),
          orderBy: 'folder,name',
          fields: LIST_FIELDS,
        });
        const pageToken = stringArg(args, 'pageToken');
        if (pageToken !== undefined) params.set('pageToken', pageToken);
        const payload = await google.call(DRIVE + '/files?' + params.toString(), { signal: exec?.signal, action: 'чтении содержимого папки' });
        const files = (Array.isArray(payload.files) ? payload.files : []).map(fileView);
        const result = { folderId, count: files.length, files };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
    {
      name: 'gdrive_create_folder',
      description: 'Создаёт папку на Google Диске. Можно указать родительскую папку parentId; без неё папка появится в корне «Мой диск».',
      parameters: objectSchema({ name: { type: 'string', description: 'Название папки.' }, parentId: { type: 'string', description: 'Id родительской папки, необязательно.' } }, ['name']),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Создана папка «' + value.name + '» — ' + value.id + '.', value.webViewLink ?? '']),
      },
      async execute(args, exec) {
        const name = requiredString(args, 'name', 'название папки');
        const body = { name, mimeType: FOLDER_MIME };
        const parentId = fileIdOf(stringArg(args, 'parentId') ?? '');
        if (parentId !== undefined) body.parents = [parentId];
        const created = await google.call(DRIVE + '/files?fields=' + encodeURIComponent(FILE_FIELDS), { method: 'POST', body, signal: exec?.signal, action: 'создании папки' });
        return fileView(created);
      },
    },
    {
      name: 'gdrive_move',
      description: 'Перемещает файл Google Диска в другую папку (folderId) и/или переименовывает его (name). Меняет только переданные параметры.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          folderId: { type: 'string', description: 'Id новой папки; без него файл остаётся на месте.' },
          name: { type: 'string', description: 'Новое имя файла; необязательно.' },
        },
        ['fileId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Файл «' + value.name + '» теперь в папке ' + (value.folderId ?? '(без изменений)') + '.', value.webViewLink ?? '']),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'файл Google Диска');
        const name = stringArg(args, 'name');
        const folderId = fileIdOf(stringArg(args, 'folderId') ?? '');
        if (name === undefined && folderId === undefined) throw new Error('Укажите folderId (куда переместить) или name (новое имя файла).');
        const params = new URLSearchParams({ fields: FILE_FIELDS });
        const body = {};
        if (name !== undefined) body.name = name;
        if (folderId !== undefined) {
          const meta = await google.getFileMeta(fileId, exec?.signal);
          const current = Array.isArray(meta.parents) ? meta.parents : [];
          params.set('addParents', folderId);
          const remove = current.filter((parent) => parent !== folderId);
          if (remove.length > 0) params.set('removeParents', remove.join(','));
        }
        const updated = await google.call(DRIVE + '/files/' + encodeURIComponent(fileId) + '?' + params.toString(), {
          method: 'PATCH',
          body,
          signal: exec?.signal,
          action: 'перемещении файла',
        });
        return { ...fileView(updated), id: updated.id ?? fileId, name: updated.name ?? name ?? '', folderId: folderId ?? '' };
      },
    },
    {
      name: 'gdrive_copy',
      description: 'Создаёт копию файла Google Диска (документ, таблица, презентация, PDF и т. п.) — удобно для шаблонов. Можно задать новое имя name и папку назначения folderId.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          name: { type: 'string', description: 'Имя копии; по умолчанию Google добавит «Копия».' },
          folderId: { type: 'string', description: 'Id папки, куда положить копию; по умолчанию рядом с исходным.' },
        },
        ['fileId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Создана копия «' + value.name + '» — ' + value.id + '.', value.webViewLink ?? '']),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'файл Google Диска');
        const body = {};
        const name = stringArg(args, 'name');
        if (name !== undefined) body.name = name;
        const folderId = fileIdOf(stringArg(args, 'folderId') ?? '');
        if (folderId !== undefined) body.parents = [folderId];
        const copied = await google.call(DRIVE + '/files/' + encodeURIComponent(fileId) + '/copy?fields=' + encodeURIComponent(FILE_FIELDS), {
          method: 'POST',
          body,
          signal: exec?.signal,
          action: 'копировании файла',
        });
        return fileView(copied);
      },
    },
    {
      name: 'gdrive_trash',
      description: 'Управляет корзиной Google Диска: action=trash отправляет файл в корзину, restore возвращает из корзины, delete удаляет навсегда. Действие delete необратимо.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          action: { type: 'string', enum: ['trash', 'restore', 'delete'], description: 'trash (по умолчанию) — в корзину, restore — восстановить, delete — удалить навсегда.' },
        },
        ['fileId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text([
          value.action === 'delete' ? 'Файл ' + value.fileId + ' удалён навсегда.' : value.action === 'trash' ? 'Файл ' + value.fileId + ' отправлен в корзину.' : 'Файл ' + value.fileId + ' восстановлен из корзины.',
        ]),
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'файл Google Диска');
        const action = stringArg(args, 'action') ?? 'trash';
        if (action === 'delete') {
          await google.call(DRIVE + '/files/' + encodeURIComponent(fileId), { method: 'DELETE', signal: exec?.signal, action: 'удалении файла' });
          return { fileId, action, deleted: true };
        }
        if (action === 'trash' || action === 'restore') {
          const updated = await google.call(DRIVE + '/files/' + encodeURIComponent(fileId) + '?fields=id,trashed', {
            method: 'PATCH',
            body: { trashed: action === 'trash' },
            signal: exec?.signal,
            action: action === 'trash' ? 'отправке файла в корзину' : 'восстановлении файла',
          });
          return { fileId, action, trashed: updated.trashed === true };
        }
        throw new Error('Неизвестное действие корзины: ' + action);
      },
    },
    {
      name: 'gdrive_share',
      description:
        'Управляет доступом к файлу или папке Google Диска. action=list показывает права; add выдаёт доступ (type user/group/domain/anyone и role reader/commenter/writer; для user/group нужен email, для domain — domain); update меняет роль права permissionId; remove отзывает доступ. По умолчанию add отправляет уведомление на почту.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          action: { type: 'string', enum: ['list', 'add', 'update', 'remove'], description: 'list (по умолчанию), add, update или remove.' },
          type: { type: 'string', enum: ['user', 'group', 'domain', 'anyone'], description: 'Кому выдать доступ в add.' },
          role: { type: 'string', enum: ['reader', 'commenter', 'writer'], description: 'Право доступа: reader — просмотр, commenter — комментарии, writer — редактирование.' },
          email: { type: 'string', description: 'Email пользователя или группы для type=user/group.' },
          domain: { type: 'string', description: 'Домен для type=domain, например example.com.' },
          notify: { type: 'boolean', description: 'Отправить уведомление на почту при add (по умолчанию true для user/group).' },
          message: { type: 'string', description: 'Текст уведомления при add, необязательно.' },
          permissionId: { type: 'string', description: 'Id права для update и remove из action=list.' },
          discoverable: { type: 'boolean', description: 'Разрешить находить файл по поиску (allowFileDiscovery).' },
        },
        ['fileId'],
      ),
      isConcurrencySafe: (args) => (args?.action ?? 'list') === 'list',
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'list') {
            if (value.count === 0) return text(['Права доступа не заданы.']);
            return text([
              'Права доступа (' + value.count + '):',
              ...value.permissions.map((p) => '- ' + (p.emailAddress || p.domain || p.type) + ' — ' + p.role + ' — ' + p.id + (p.displayName ? ' (' + p.displayName + ')' : '')),
            ]);
          }
          if (value.action === 'remove') return text(['Доступ ' + value.permissionId + ' отозван.']);
          if (value.action === 'update') return text(['Право ' + value.permission.id + ' изменено на ' + value.permission.role + '.']);
          return text(['Доступ выдан: ' + (value.permission.emailAddress || value.permission.domain || value.permission.type) + ' — ' + value.permission.role + ' (' + value.permission.id + ').']);
        },
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'файл или папка Google Диска');
        const action = stringArg(args, 'action') ?? 'list';
        const base = DRIVE + '/files/' + encodeURIComponent(fileId) + '/permissions';
        if (action === 'list') {
          const payload = await google.call(base + '?fields=permissions(id,type,role,emailAddress,domain,displayName,allowFileDiscovery,deleted)', { signal: exec?.signal, action: 'чтении прав доступа' });
          const permissions = (Array.isArray(payload.permissions) ? payload.permissions : []).map(permissionView);
          return { action, count: permissions.length, permissions };
        }
        if (action === 'add') {
          const type = requiredString(args, 'type', 'тип доступа: user, group, domain или anyone');
          const role = requiredString(args, 'role', 'роль: reader, commenter или writer');
          if (!['user', 'group', 'domain', 'anyone'].includes(type)) throw new Error('type может быть user, group, domain или anyone.');
          if (!['reader', 'commenter', 'writer'].includes(role)) throw new Error('role может быть reader, commenter или writer.');
          const body = { type, role };
          const email = stringArg(args, 'email');
          const domain = stringArg(args, 'domain');
          if (type === 'user' || type === 'group') {
            if (email === undefined) throw new Error('Для type=' + type + ' нужен параметр email.');
            body.emailAddress = email;
          }
          if (type === 'domain') {
            if (domain === undefined) throw new Error('Для type=domain нужен параметр domain.');
            body.domain = domain;
          }
          if (typeof args.discoverable === 'boolean') body.allowFileDiscovery = args.discoverable;
          const params = new URLSearchParams({ fields: 'id,type,role,emailAddress,domain,displayName,allowFileDiscovery' });
          const notify = typeof args.notify === 'boolean' ? args.notify : type === 'user' || type === 'group';
          if (type === 'user' || type === 'group') {
            params.set('sendNotificationEmail', notify ? 'true' : 'false');
            const message = stringArg(args, 'message');
            if (message !== undefined && notify) params.set('emailMessage', message);
          }
          const created = await google.call(base + '?' + params.toString(), { method: 'POST', body, signal: exec?.signal, action: 'выдаче доступа' });
          return { action, permission: permissionView(created) };
        }
        const permissionId = requiredString(args, 'permissionId', 'id права доступа из action=list');
        if (action === 'update') {
          const role = requiredString(args, 'role', 'новая роль: reader, commenter или writer');
          if (!['reader', 'commenter', 'writer'].includes(role)) throw new Error('role может быть reader, commenter или writer.');
          const updated = await google.call(base + '/' + encodeURIComponent(permissionId) + '?fields=id,type,role,emailAddress,domain,displayName,allowFileDiscovery', {
            method: 'PATCH',
            body: { role },
            signal: exec?.signal,
            action: 'изменении права доступа',
          });
          return { action, permission: permissionView(updated) };
        }
        if (action === 'remove') {
          await google.call(base + '/' + encodeURIComponent(permissionId), { method: 'DELETE', signal: exec?.signal, action: 'отзыве доступа' });
          return { action, permissionId, removed: true };
        }
        throw new Error('Неизвестное действие доступа: ' + action);
      },
    },
    {
      name: 'gdrive_comments',
      description: 'Работает с комментариями Google Диска к документам, таблицам и презентациям. action=list показывает комментарии с ответами; add добавляет комментарий к файлу; reply отвечает на комментарий commentId.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: FILE_ID_DESCRIPTION },
          action: { type: 'string', enum: ['list', 'add', 'reply'], description: 'list (по умолчанию), add или reply.' },
          content: { type: 'string', description: 'Текст комментария или ответа.' },
          commentId: { type: 'string', description: 'Id комментария для reply (из action=list).' },
        },
        ['fileId'],
      ),
      isConcurrencySafe: (args) => (args?.action ?? 'list') === 'list',
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'list') {
            if (value.count === 0) return text(['Комментариев нет.']);
            const lines = ['Комментарии (' + value.count + '):'];
            for (const comment of value.comments) {
              lines.push('- ' + comment.id + ' — ' + comment.author + ' (' + comment.createdTime + ')' + (comment.resolved ? ' [решён]' : '') + ': ' + comment.content);
              for (const reply of comment.replies) lines.push('    ↳ ' + reply.author + ': ' + reply.content);
            }
            return text(lines);
          }
          if (value.action === 'add') return text(['Комментарий добавлен: ' + value.comment.id]);
          return text(['Ответ добавлен к комментарию ' + value.commentId + ': ' + value.reply.id]);
        },
      },
      async execute(args, exec) {
        const fileId = requiredFileId(args, 'fileId', 'файл Google Диска');
        const action = stringArg(args, 'action') ?? 'list';
        if (action === 'list') {
          const fields = 'comments(id,author(displayName,emailAddress),content,createdTime,modifiedTime,resolved,quotedFileContent(value),replies(id,author(displayName,emailAddress),content,createdTime)),nextPageToken';
          const payload = await google.call(DRIVE + '/files/' + encodeURIComponent(fileId) + '/comments?fields=' + encodeURIComponent(fields), { signal: exec?.signal, action: 'чтении комментариев' });
          const comments = (Array.isArray(payload.comments) ? payload.comments : []).map(commentView);
          return { action, count: comments.length, comments };
        }
        if (action === 'add') {
          const content = requiredString(args, 'content', 'текст комментария');
          const created = await google.call(DRIVE + '/files/' + encodeURIComponent(fileId) + '/comments?fields=id,author(displayName,emailAddress),content,createdTime,modifiedTime,resolved', {
            method: 'POST',
            body: { content },
            signal: exec?.signal,
            action: 'добавлении комментария',
          });
          return { action, comment: commentView(created) };
        }
        if (action === 'reply') {
          const content = requiredString(args, 'content', 'текст ответа');
          const commentId = requiredString(args, 'commentId', 'id комментария из action=list');
          const created = await google.call(DRIVE + '/files/' + encodeURIComponent(fileId) + '/comments/' + encodeURIComponent(commentId) + '/replies?fields=id,author(displayName,emailAddress),content,createdTime', {
            method: 'POST',
            body: { content },
            signal: exec?.signal,
            action: 'ответе на комментарий',
          });
          return { action, commentId, reply: commentView({ ...created, replies: [], resolved: false }) };
        }
        throw new Error('Неизвестное действие комментариев: ' + action);
      },
    },
    {
      name: 'drive_upload',
      description:
        'Загружает локальный файл в Google Диск и возвращает ссылку. Тип определяется по расширению. convertTo=doc/sheet/slide конвертирует загруженный файл в Google Документ, Таблицу или Презентацию. Можно задать имя и папку.',
      parameters: objectSchema(
        {
          path: { type: 'string', description: 'Путь к файлу; относительный считается от рабочей папки сессии.' },
          name: { type: 'string', description: 'Имя на Диске (по умолчанию — имя файла).' },
          folderId: { type: 'string', description: 'Id папки Диска, необязательно.' },
          convertTo: { type: 'string', enum: ['doc', 'sheet', 'slide'], description: 'Конвертировать в формат Google: doc, sheet или slide.' },
        },
        ['path'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Загружено «' + value.name + '» (' + value.bytes + ' байт' + (value.converted ? ', сконвертировано' : '') + '):', value.url]),
      },
      async execute(args, exec) {
        const source = resolveLocalPath(requiredString(args, 'path', 'путь к файлу'), exec);
        const data = await readFile(source);
        const sourceMime = mimeFromName(source);
        const convertTo = stringArg(args, 'convertTo');
        const targetMime = convertTo === 'doc' ? DOC_MIME : convertTo === 'sheet' ? SHEET_MIME : convertTo === 'slide' ? SLIDE_MIME : undefined;
        if (convertTo !== undefined && targetMime === undefined) throw new Error('convertTo может быть doc, sheet или slide.');
        const defaultName = convertTo !== undefined ? basename(source, extname(source)) : basename(source);
        const meta = {
          name: stringArg(args, 'name') ?? defaultName,
          mimeType: targetMime ?? sourceMime,
        };
        const folderId = stringArg(args, 'folderId');
        if (folderId !== undefined) meta.parents = [folderId];
        const created = await google.upload(meta, data, exec?.signal, sourceMime);
        return {
          fileId: created.id,
          name: created.name ?? meta.name,
          bytes: data.length,
          url: created.webViewLink ?? '',
          mimeType: created.mimeType ?? targetMime ?? sourceMime,
          converted: targetMime !== undefined,
        };
      },
    },
    {
      name: 'drive_download',
      description:
        'Скачивает файл с Google Диска на диск компьютера. Документы, таблицы и презентации Google экспортируются в docx/xlsx/pptx/pdf/csv/tsv/txt/html/md/rtf/odt/ods/odp/epub (подходящий формат по умолчанию). Обычные файлы скачиваются как есть.',
      parameters: objectSchema(
        {
          fileId: { type: 'string', description: 'Id файла или ссылка на него.' },
          path: { type: 'string', description: 'Куда сохранить; по умолчанию рабочая папка сессии и имя файла.' },
          format: { type: 'string', enum: ['docx', 'xlsx', 'pptx', 'pdf', 'csv', 'tsv', 'txt', 'html', 'md', 'rtf', 'odt', 'ods', 'odp', 'epub'], description: 'Формат экспорта для файлов Google (для документов — docx/pdf/txt/html/md/rtf/odt/epub; таблиц — xlsx/pdf/csv/tsv/html/ods; презентаций — pptx/pdf/txt/odp). По умолчанию docx, xlsx или pdf.' },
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
          const kind = mime.includes('document') ? 'document' : mime.includes('spreadsheet') ? 'spreadsheet' : mime.includes('presentation') ? 'presentation' : undefined;
          const allowed = kind ? EXPORT_FORMATS_BY_KIND[kind] : undefined;
          if (!allowed) {
            throw new Error('Экспорт файлов этого типа Google не поддерживается. Для форм используйте gforms_responses, для остальных — drive_download обычных файлов.');
          }
          const exportFormat = format ?? defaultExportFor(mime);
          if (!allowed.includes(exportFormat)) throw new Error('Для этого типа файла формат «' + exportFormat + '» недоступен. Допустимо: ' + allowed.join(', ') + '.');
          const exportMime = EXPORT_TYPES[exportFormat];
          if (exportMime === undefined) throw new Error('Формат экспорта не поддерживается: ' + exportFormat);
          if (target === undefined) target = join(exec?.agent?.session?.header?.cwd ?? process.cwd(), sanitizeName(meta.name ?? 'file') + '.' + exportFormat);
          result = await google.download(
            'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '/export?mimeType=' + encodeURIComponent(exportMime),
            exec?.signal,
          );
        } else {
          if (target === undefined) target = join(exec?.agent?.session?.header?.cwd ?? process.cwd(), sanitizeName(meta.name ?? basename(fileId)));
          result = await google.download('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media', exec?.signal);
        }
        const destination = resolveLocalPath(target, exec);
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, result.data);
        return { fileId, path: destination, bytes: result.data.length, mimeType: result.mimeType };
      },
    },
  ];
  return definitions;
}
