/**
 * Проверка новых инструментов 0.4–0.6 на подменённом Google API: адреса, тела запросов,
 * разбор ответов и тексты отчётов. Сети не требует.
 *
 * Запуск: node checks/expanded.flow.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { flattenDocument, parseSkillText } from '../index.js';
import { SKILL_NAMES, readSkillPack } from '../lib/skills.js';

const captured = [];
const slidesCreated = { value: false };
let meetingsLink = 'https://meet.google.com/abc-defg-hij';

function decode(raw) {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  const method = init.method ?? 'GET';
  const parsed = new URL(target);
  const path = parsed.pathname;
  captured.push({ url: target, path, method, body: init.body, headers: init.headers ?? {}, query: parsed.searchParams });
  const json = (value, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(value),
  });
  const empty = () => ({ ok: true, status: 204, headers: { get: () => null }, text: async () => '' });
  const binary = (buffer, mimeType) => ({
    ok: true,
    status: 200,
    headers: { get: (name) => (name === 'content-type' ? mimeType : null) },
    arrayBuffer: async () => buffer,
    text: async () => '',
  });
  const body = init.body && typeof init.body === 'string' ? decode(init.body) : undefined;

  if (target.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'at', expires_in: 3600 });

  // ---------- Gmail ----------
  if (target.startsWith('https://gmail.googleapis.com/gmail/v1/users/me')) {
    if (path === '/gmail/v1/users/me/profile') return json({ emailAddress: 'me@example.com' });
    if (path === '/gmail/v1/users/me/messages' && method === 'GET') {
      if (parsed.searchParams.get('pageToken') === 'pg2') return json({ messages: [] });
      return json({ messages: [{ id: 'm1' }, { id: 'm2' }], nextPageToken: 'pg2', resultSizeEstimate: 3 });
    }
    if (path === '/gmail/v1/users/me/messages/send' && method === 'POST') {
      return json({ id: 'sent1', threadId: body?.threadId ?? 'th-sent', labelIds: ['SENT'] });
    }
    const attachment = path.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)\/attachments\/([^/]+)$/);
    if (attachment) return json({ data: Buffer.from('ATTACHMENT-BYTES').toString('base64url'), size: 16 });
    const modify = path.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)\/(modify|trash|untrash)$/);
    if (modify) return json({ id: modify[1], labelIds: [] });
    const message = path.match(/^\/gmail\/v1\/users\/me\/messages\/([^/]+)$/);
    if (message) {
      if (method === 'DELETE') return empty();
      const id = message[1];
      const full = id !== 'm2';
      const messageBody = id === 'm1' ? 'Здравствуйте! Прошу отчёт к пятнице.' : 'Второе сообщение переписки.';
      return json({
        id,
        threadId: 'th1',
        labelIds: id === 'm1' ? ['INBOX', 'UNREAD'] : ['INBOX'],
        snippet: 'Здравствуйте! Прошу отчёт к пятнице.',
        payload: {
          mimeType: 'multipart/mixed',
          headers: [
            { name: 'From', value: id === 'm1' ? 'Анна <anna@example.com>' : 'Иван <ivan@example.com>' },
            { name: 'To', value: 'me@example.com, Иван <ivan@example.com>' },
            { name: 'Cc', value: 'boss@example.com' },
            { name: 'Subject', value: id === 'm1' ? 'Отчёт к пятнице' : 'Re: Отчёт к пятнице' },
            { name: 'Date', value: 'Tue, 15 Dec 2026 10:00:00 +0300' },
            { name: 'Message-ID', value: '<orig' + id + '@example.com>' },
            { name: 'References', value: '<root@example.com>' },
          ],
          parts: full
            ? [
                { mimeType: 'text/plain', body: { data: Buffer.from(messageBody, 'utf8').toString('base64url') } },
                { mimeType: 'application/pdf', filename: 'отчёт.pdf', partId: '1', body: { attachmentId: 'att1', size: 16 } },
              ]
            : [],
        },
      });
    }
    const thread = path.match(/^\/gmail\/v1\/users\/me\/threads\/([^/]+)$/);
    if (thread) {
      return json({ id: thread[1], messages: [{ id: 'm1', threadId: 'th1', labelIds: ['INBOX'], payload: { headers: [{ name: 'From', value: 'Анна <anna@example.com>' }, { name: 'Subject', value: 'Отчёт к пятнице' }, { name: 'Date', value: 'Tue, 15 Dec 2026 10:00:00 +0300' }], parts: [{ mimeType: 'text/plain', body: { data: Buffer.from('Первое письмо', 'utf8').toString('base64url') } }] } }, { id: 'm2', threadId: 'th1', labelIds: ['INBOX'], payload: { headers: [{ name: 'From', value: 'Иван <ivan@example.com>' }, { name: 'Subject', value: 'Re: Отчёт к пятнице' }, { name: 'Date', value: 'Tue, 15 Dec 2026 11:00:00 +0300' }], parts: [{ mimeType: 'text/plain', body: { data: Buffer.from('Второе письмо', 'utf8').toString('base64url') } }] } }] });
    }
    if (path === '/gmail/v1/users/me/labels' && method === 'GET') {
      return json({ labels: [{ id: 'INBOX', name: 'INBOX', type: 'system' }, { id: 'Label_1', name: 'Ozon', type: 'user' }, { id: 'Label_2', name: 'Клиенты', type: 'user' }] });
    }
    if (path === '/gmail/v1/users/me/labels' && method === 'POST') return json({ id: 'Label_3', name: body.name, type: 'user' });
    const label = path.match(/^\/gmail\/v1\/users\/me\/labels\/([^/]+)$/);
    if (label) {
      if (method === 'PATCH') return json({ id: label[1], name: body.name, type: 'user' });
      if (method === 'DELETE') return empty();
    }
    if (path === '/gmail/v1/users/me/drafts' && method === 'POST') return json({ id: 'd1', message: { id: 'dm1', threadId: 'th-sent' } });
    if (path === '/gmail/v1/users/me/drafts' && method === 'GET') return json({ drafts: [{ id: 'd1', message: { id: 'dm1' } }] });
    if (path === '/gmail/v1/users/me/drafts/send' && method === 'POST') return json({ id: 'sent2', labelIds: ['SENT'] });
    const draft = path.match(/^\/gmail\/v1\/users\/me\/drafts\/([^/]+)$/);
    if (draft) {
      if (method === 'DELETE') return empty();
      return json({ id: draft[1], message: { id: 'dm1', snippet: 'Черновик', payload: { headers: [{ name: 'To', value: 'anna@example.com' }, { name: 'Subject', value: 'Черновик письма' }] } } });
    }
  }

  // ---------- Calendar ----------
  if (target.startsWith('https://www.googleapis.com/calendar/v3')) {
    if (path === '/calendar/v3/users/me/calendarList') {
      return json({ items: [{ id: 'primary', summary: 'Основной', timeZone: 'Europe/Moscow', accessRole: 'owner', primary: true }, { id: 'team@group.calendar.google.com', summary: 'Команда', accessRole: 'writer', timeZone: 'Europe/Moscow' }] });
    }
    if (path === '/calendar/v3/freeBusy' && method === 'POST') {
      return json({ calendars: { primary: { busy: [{ start: '2026-12-16T10:00:00Z', end: '2026-12-16T11:00:00Z' }] }, 'anna@example.com': { busy: [] } } });
    }
    const eventOne = {
      id: 'ev1',
      summary: 'Созвон',
      start: { dateTime: '2026-12-16T10:00:00+03:00', timeZone: 'Europe/Moscow' },
      end: { dateTime: '2026-12-16T11:00:00+03:00', timeZone: 'Europe/Moscow' },
      htmlLink: 'https://calendar.google.com/event?eid=ev1',
      attendees: [{ email: 'me@example.com', self: true, responseStatus: 'needsAction' }, { email: 'ivan@example.com', responseStatus: 'accepted' }],
    };
    const single = path.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events\/([^/]+)$/);
    if (single) {
      if (method === 'DELETE') return empty();
      if (method === 'GET') return json(eventOne);
      if (method === 'PATCH') {
        return json({ ...eventOne, ...body, start: body.start ? { ...eventOne.start, ...body.start } : eventOne.start, end: body.end ? { ...eventOne.end, ...body.end } : eventOne.end });
      }
    }
    const events = path.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events$/);
    if (events) {
      const calendarId = decodeURIComponent(events[1]);
      if (method === 'POST') {
        return json({ id: 'ev-new', htmlLink: 'https://calendar.google.com/event?eid=ev-new', hangoutLink: body?.conferenceData ? meetingsLink : undefined });
      }
      if (calendarId === 'team@group.calendar.google.com') return json({ items: [{ id: 'ev3', summary: 'Встреча команды', start: { dateTime: '2026-12-17T12:00:00+03:00' }, end: { dateTime: '2026-12-17T13:00:00+03:00' } }] });
      return json({ items: [eventOne, { id: 'ev2', summary: 'Отпуск', start: { date: '2026-12-20' }, end: { date: '2026-12-21' } }], nextPageToken: 'calpg2' });
    }
  }

  // ---------- Tasks ----------
  if (target.startsWith('https://tasks.googleapis.com/tasks/v1')) {
    if (path === '/tasks/v1/users/@me/lists') {
      if (method === 'POST') return json({ id: 'list-new', title: body.title });
      return json({ items: [{ id: '@default', title: 'Мои задачи' }, { id: 'list2', title: 'Проект' }] });
    }
    const listOne = path.match(/^\/tasks\/v1\/users\/@me\/lists\/([^/]+)$/);
    if (listOne) {
      if (method === 'PATCH') return json({ id: listOne[1], title: body.title });
      if (method === 'DELETE') return empty();
    }
    const clear = path.match(/^\/tasks\/v1\/lists\/([^/]+)\/clear$/);
    if (clear && method === 'POST') return empty();
    const move = path.match(/^\/tasks\/v1\/lists\/([^/]+)\/tasks\/([^/]+)\/move$/);
    if (move && method === 'POST') {
      return json({ id: move[2], title: 'Позвонить', status: 'needsAction', due: '2026-12-18T00:00:00.000Z', parent: parsed.searchParams.get('parent') ?? '' });
    }
    const taskOne = path.match(/^\/tasks\/v1\/lists\/([^/]+)\/tasks\/([^/]+)$/);
    if (taskOne) {
      if (method === 'PATCH') return json({ id: taskOne[2], title: body.title ?? 'Позвонить', notes: body.notes ?? 'Заметка', due: body.due ?? '2026-12-18T00:00:00.000Z', status: body.status ?? 'needsAction' });
      if (method === 'DELETE') return empty();
      return json({ id: taskOne[2], title: 'Позвонить', status: 'needsAction', due: '2026-12-18T00:00:00.000Z' });
    }
    const tasks = path.match(/^\/tasks\/v1\/lists\/([^/]+)\/tasks$/);
    if (tasks) {
      if (method === 'POST') return json({ id: 't-new', ...body, status: 'needsAction' });
      return json({ items: [{ id: 't1', title: 'Позвонить', notes: 'По проекту', due: '2026-12-18T00:00:00.000Z', status: 'needsAction', parent: '' }], nextPageToken: 'tpg2' });
    }
  }

  // ---------- Drive ----------
  if (target.startsWith('https://www.googleapis.com/drive/v3/files')) {
    if (path === '/drive/v3/files' && method === 'GET') {
      const files = [{ id: 'doc1', name: 'Отчёт', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-12-15T10:00:00Z', webViewLink: 'https://docs.google.com/document/d/doc1/edit', owners: [{ emailAddress: 'me@example.com', displayName: 'Я' }], size: '1234' }, { id: 'sheet1', name: 'Бюджет', mimeType: 'application/vnd.google-apps.spreadsheet', modifiedTime: '2026-12-14T10:00:00Z' }];
      return json({ files, nextPageToken: 'drivepg2' });
    }
    if (path === '/drive/v3/files' && method === 'POST') {
      return json({ id: body.mimeType === 'application/vnd.google-apps.folder' ? 'fold-new' : 'created', name: body.name, mimeType: body.mimeType, webViewLink: 'https://drive.google.com/drive/folders/fold-new', parents: body.parents ?? [] });
    }
    const copy = path.match(/^\/drive\/v3\/files\/([^/]+)\/copy$/);
    if (copy && method === 'POST') return json({ id: 'copy1', name: body.name ?? 'Копия', mimeType: 'application/vnd.google-apps.document', webViewLink: 'https://docs.google.com/document/d/copy1/edit', parents: body.parents ?? ['old'] });
    const permissions = path.match(/^\/drive\/v3\/files\/([^/]+)\/permissions$/);
    if (permissions) {
      if (method === 'GET') return json({ permissions: [{ id: 'perm1', type: 'user', role: 'writer', emailAddress: 'anna@example.com', displayName: 'Анна' }] });
      if (method === 'POST') return json({ id: 'perm2', type: body.type, role: body.role, emailAddress: body.emailAddress ?? '', domain: body.domain ?? '', displayName: 'Анна' });
    }
    const permission = path.match(/^\/drive\/v3\/files\/([^/]+)\/permissions\/([^/]+)$/);
    if (permission) {
      if (method === 'PATCH') return json({ id: permission[2], type: 'user', role: body.role, emailAddress: 'anna@example.com' });
      if (method === 'DELETE') return empty();
    }
    const replies = path.match(/^\/drive\/v3\/files\/([^/]+)\/comments\/([^/]+)\/replies$/);
    if (replies && method === 'POST') return json({ id: 'rep1', author: { displayName: 'Я' }, content: body.content, createdTime: '2026-12-15T12:00:00Z' });
    const comments = path.match(/^\/drive\/v3\/files\/([^/]+)\/comments$/);
    if (comments) {
      if (method === 'GET') return json({ comments: [{ id: 'c1', author: { displayName: 'Анна' }, content: 'Поправь цифру', createdTime: '2026-12-15T11:00:00Z', resolved: false, quotedFileContent: { value: '120 000' }, replies: [{ id: 'r1', author: { displayName: 'Я' }, content: 'Готово', createdTime: '2026-12-15T11:30:00Z' }] }] });
      if (method === 'POST') return json({ id: 'c2', author: { displayName: 'Я' }, content: body.content, createdTime: '2026-12-15T12:00:00Z', resolved: false });
    }
    const file = path.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (file) {
      const id = decodeURIComponent(file[1]);
      if (method === 'DELETE') return empty();
      if (method === 'PATCH') {
        return json({ id, name: body.name ?? 'Отчёт', mimeType: 'application/vnd.google-apps.document', parents: parsed.searchParams.get('addParents') ? [parsed.searchParams.get('addParents')] : ['old'], trashed: body.trashed ?? false, webViewLink: 'https://docs.google.com/document/d/' + id + '/edit' });
      }
      if (parsed.searchParams.get('alt') === 'media') return binary(Buffer.from('RAW-BYTES'), 'application/pdf');
      if (id === 'slides1') return json({ id, name: 'Презентация', mimeType: 'application/vnd.google-apps.presentation', size: '200' });
      return json({ id, name: 'Отчёт', mimeType: 'application/vnd.google-apps.document', size: '1234', parents: ['oldfolder'], webViewLink: 'https://docs.google.com/document/d/' + id + '/edit' });
    }
    if (target.includes('/export?mimeType=')) return binary(Buffer.from('EXPORTED-BYTES'), 'application/octet-stream');
  }
  if (target.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
    return json({ id: 'up-conv', name: 'Таблица', mimeType: 'application/vnd.google-apps.spreadsheet', webViewLink: 'https://docs.google.com/spreadsheets/d/up-conv/edit' });
  }

  // ---------- Sheets ----------
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  if (target.startsWith(SHEETS)) {
    const rest = target.slice(SHEETS.length + 1);
    const id = decodeURIComponent(rest.split('/')[0]);
    const tail = rest.slice(id.length + 1);
    if (tail.startsWith(':batchUpdate') && method === 'POST') {
      const requests = body.requests ?? [];
      return json({
        spreadsheetId: id,
        replies: requests.map((request) => {
          if (request.addSheet) return { addSheet: { properties: { sheetId: 10, title: request.addSheet.properties.title, index: 2 } } };
          if (request.duplicateSheet) return { duplicateSheet: { properties: { sheetId: 11, title: request.duplicateSheet.newSheetName ?? 'Копия', index: 3 } } };
          return {};
        }),
      });
    }
    if (tail.startsWith('values')) {
      if (method === 'PUT') return json({ updatedRange: 'Лист1!A2:C2', updatedRows: 1, updatedColumns: 3, updatedCells: 3 });
      if (tail.includes(':append')) return json({ updates: { updatedRange: 'Лист1!A5:C5', updatedRows: 1, updatedCells: 3 } });
      return json({ range: 'Лист1!A1:B2', values: [['a', 'b'], ['c', 'd']] });
    }
    return json({ spreadsheetId: id, properties: { title: 'Бюджет' }, sheets: [{ properties: { sheetId: 0, title: 'Лист1', index: 0, gridProperties: { rowCount: 1000, columnCount: 26 } } }, { properties: { sheetId: 123, title: 'Итоги', index: 1, gridProperties: { rowCount: 1000, columnCount: 26 } } }] });
  }

  // ---------- Docs ----------
  if (target.startsWith('https://docs.googleapis.com/v1/documents/')) {
    const docId = decodeURIComponent(target.slice('https://docs.googleapis.com/v1/documents/'.length).split('?')[0]);
    if (path.endsWith(':batchUpdate') && method === 'POST') {
      const requests = body.requests ?? [];
      const replies = requests.map((request) => {
        if (request.replaceAllText) return { replaceAllText: { occurrencesChanged: 2 } };
        return {};
      });
      return json({ documentId: docId, replies });
    }
    if (docId === 'empty-doc') return json({ documentId: 'empty-doc', title: 'Пустой', body: { content: [{ paragraph: { elements: [{ textRun: { content: '\n' } }] }, endIndex: 2 }, { sectionBreak: {}, endIndex: 3 }] } });
    return json({
      documentId: docId,
      title: 'Регламент',
      body: {
        content: [
          { paragraph: { paragraphStyle: { namedStyleType: 'HEADING_1' }, elements: [{ textRun: { content: 'Порядок работы\n' } }] }, endIndex: 16 },
          { paragraph: { bullet: { listId: 'list1', nestingLevel: 0 }, elements: [{ textRun: { content: 'Первый шаг\n' } }] }, endIndex: 30 },
          { paragraph: { elements: [{ textRun: { content: 'Обычный абзац\n' } }] }, endIndex: 46 },
          { table: { tableRows: [{ tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: 'A\n' } }] } }] }] }, { tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: 'B\n' } }] } }] }] }] }, endIndex: 70 },
          { sectionBreak: {}, endIndex: 71 },
        ],
      },
    });
  }

  // ---------- Slides ----------
  if (target.startsWith('https://slides.googleapis.com/v1/presentations')) {
    if (path === '/v1/presentations' && method === 'POST') return json({ presentationId: 'pr2', title: body.title, slides: [] });
    if (path.endsWith(':batchUpdate') && method === 'POST') {
      const requests = body.requests ?? [];
      return json({
        presentationId: path.split('/')[3].split(':')[0],
        replies: requests.map((request) => {
          if (request.createSlide) { slidesCreated.value = true; return { createSlide: { objectId: 'new-slide' } }; }
          if (request.replaceAllText) return { replaceAllText: { occurrencesChanged: 2 } };
          return {};
        }),
      });
    }
    const slides = [
      { objectId: 's1', pageElements: [{ objectId: 't1', shape: { placeholder: { type: 'TITLE' }, text: { textElements: [{ textRun: { content: 'Первый слайд' } }] } } }, { objectId: 'b1', shape: { placeholder: { type: 'BODY' }, text: { textElements: [{ textRun: { content: 'Тезис 1\nТезис 2' } }] } } }], slideProperties: { notesPage: { pageElements: [{ shape: { text: { textElements: [{ textRun: { content: 'Заметка докладчика' } }] } } }] } } },
    ];
    if (slidesCreated.value) slides.push({ objectId: 'new-slide', pageElements: [{ objectId: 't2', shape: { placeholder: { type: 'TITLE' }, text: { textElements: [] } } }, { objectId: 'b2', shape: { placeholder: { type: 'BODY' }, text: { textElements: [] } } }] });
    if (parsed.searchParams.has('fields')) return json({ presentationId: 'pr1', title: 'Презентация', slides: slides.map((slide) => ({ objectId: slide.objectId })) });
    return json({ presentationId: 'pr1', title: 'Презентация', slides });
  }

  // ---------- Forms ----------
  if (target.startsWith('https://forms.googleapis.com/v1/forms/')) {
    const rest = path.slice('/v1/forms/'.length);
    if (rest.endsWith('/responses')) {
      return json({ responses: [{ responseId: 'r1', createTime: '2026-12-15T10:00:00Z', lastSubmittedTime: '2026-12-15T10:00:05Z', answers: { q1: { textAnswers: { answers: [{ value: 'Али' }] } }, q2: { textAnswers: { answers: [{ value: 'Да' }] } } } }], nextPageToken: 'formpg2' });
    }
    return json({ formId: 'form1', info: { title: 'Анкета', description: 'Опрос клиентов' }, responderUri: 'https://docs.google.com/forms/d/form1/viewform', items: [{ itemId: 'q1', title: 'Имя', questionItem: { question: { questionId: 'q1', required: true, textQuestion: {} } } }, { itemId: 'q2', title: 'Согласны?', questionItem: { question: { questionId: 'q2', choiceQuestion: { type: 'RADIO', options: [{ value: 'Да' }, { value: 'Нет' }] } } } }] });
  }

  // ---------- Chat ----------
  if (target.startsWith('https://chat.googleapis.com/v1/')) {
    if (path === '/v1/spaces' && method === 'GET') return json({ spaces: [{ name: 'spaces/AAA', displayName: 'Команда', spaceType: 'SPACE' }], nextPageToken: 'chatpg2' });
    const messages = path.match(/^\/v1\/(spaces\/[^/]+)\/messages$/);
    if (messages) {
      if (method === 'POST') return json({ name: messages[1] + '/messages/sent1', text: body.text, createTime: '2026-12-15T12:00:00Z', thread: body.thread ?? { name: messages[1] + '/threads/t1' } });
      return json({ messages: [{ name: 'spaces/AAA/messages/mm1', sender: { displayName: 'Анна' }, createTime: '2026-12-15T10:00:00Z', text: 'Привет команде', thread: { name: 'spaces/AAA/threads/tt1' } }] });
    }
  }

  // ---------- Meet ----------
  if (target.startsWith('https://meet.googleapis.com/v2/')) {
    if (path === '/v2/spaces' && method === 'POST') return json({ name: 'spaces/ms1', meetingUri: 'https://meet.google.com/abc-defg-hij', meetingCode: 'abc-defg-hij' });
    if (path === '/v2/conferenceRecords' && method === 'GET') return json({ conferenceRecords: [{ name: 'conferenceRecords/cr1', space: 'spaces/ms1', meetingCode: 'abc-defg-hij', startTime: '2026-12-15T10:00:00Z', endTime: '2026-12-15T10:45:00Z' }], nextPageToken: 'meetpg2' });
    if (path === '/v2/conferenceRecords/cr1/participants') return json({ participants: [{ name: 'conferenceRecords/cr1/participants/p1', signedinUser: { email: 'anna@example.com', displayName: 'Анна' }, earliestStartTime: '2026-12-15T10:00:00Z', latestEndTime: '2026-12-15T10:30:00Z' }] });
    if (path === '/v2/conferenceRecords/cr1/participants/p1/participantSessions') return json({ participantSessions: [{ startTime: '2026-12-15T10:00:00Z', endTime: '2026-12-15T10:30:00Z' }] });
  }

  // ---------- People ----------
  if (target.startsWith('https://people.googleapis.com/v1')) {
    if (path === '/v1/people:searchContacts') return json({ results: [{ person: { resourceName: 'people/c1', names: [{ displayName: 'Анна Петрова' }], emailAddresses: [{ value: 'anna@example.com' }], phoneNumbers: [{ value: '+7 900 000-00-00' }] } }] });
    if (path === '/v1/people/me/connections') return json({ connections: [{ resourceName: 'people/c1', etag: 'etag1', names: [{ displayName: 'Анна Петрова', givenName: 'Анна', familyName: 'Петрова' }], emailAddresses: [{ value: 'anna@example.com' }], phoneNumbers: [{ value: '+7 900 000-00-00' }], organizations: [{ name: 'ООО Ромашка' }] }], totalPeople: 1, nextPageToken: 'pg2' });
    if (path === '/v1/people:createContact') return json({ resourceName: 'people/new1', names: body.names ?? [], emailAddresses: body.emailAddresses ?? [], phoneNumbers: body.phoneNumbers ?? [], organizations: body.organizations ?? [] });
    if (path === '/v1/people/c1' && method === 'GET') return json({ resourceName: 'people/c1', etag: 'etag1', names: [{ givenName: 'Анна', familyName: 'Петрова' }], emailAddresses: [{ value: 'anna@example.com' }] });
    if (path === '/v1/people/c1:updateContact' && method === 'PATCH') return json({ resourceName: 'people/c1', ...body });
    if (path === '/v1/contactGroups') return json({ contactGroups: [{ resourceName: 'contactGroups/family', name: 'Семья', groupType: 'USER_CONTACT_GROUP', memberCount: 3 }] });
  }
  if (path.includes(':runReport')) return json({ rowCount: 2, rows: [{ dimensionValues: [{ value: '20261201' }], metricValues: [{ value: '10' }] }] });
  if (path.includes(':runRealtimeReport')) return json({ rowCount: 1, rows: [] });
  if (path === '/webmasters/v3/sites') return json({ siteEntry: [{ siteUrl: 'sc-domain:example.org', permissionLevel: 'siteOwner' }] });
  if (path.includes('/searchAnalytics/query')) return json({ rows: [{ keys: ['запрос'], clicks: 1, impressions: 2, ctr: 0.5, position: 1 }] });
  throw new Error('неожиданный запрос: ' + method + ' ' + target);
};

const registered = new Map();
const ctx = {
  tools: { register: (definition) => (registered.set(definition.name, definition), () => {}) },
  effect: () => {},
  get: (service) => (service === 'credentials' ? { readRecord: async () => ({ kind: 'grant', payload: { refreshToken: 'rt', email: 'me@example.com' } }) } : undefined),
};
apply(ctx, { clientId: 'cid', clientSecret: 'sec', tokenFile: '/tmp/unused/grant.json' });
const run = (name, args, exec = {}) => registered.get(name).execute(args, exec);
const lastCall = () => captured[captured.length - 1];
const lastBody = () => (typeof lastCall().body === 'string' ? JSON.parse(lastCall().body) : undefined);
const workDir = mkdtempSync(join(tmpdir(), 'dsh-gw-expanded-'));

// ===== Gmail =====
const search = await run('gmail_search', { query: 'from:anna', limit: 2, pageToken: 'pg1' });
assert.equal(search.count, 2);
assert.equal(search.nextPageToken, 'pg2');
assert.equal(search.messages[0].threadId, 'th1');
assert.equal(new URL(captured.find((call) => call.path.endsWith('/messages') && call.method === 'GET').url).searchParams.get('pageToken'), 'pg1');
const read = await run('gmail_read', { messageId: 'm1' });
assert.match(read.text, /Прошу отчёт/);
assert.equal(read.to, 'me@example.com, Иван <ivan@example.com>');
assert.equal(read.cc, 'boss@example.com');
assert.equal(read.attachments[0].filename, 'отчёт.pdf');
assert.equal(read.attachments[0].attachmentId, 'att1');
assert.equal(read.messageId, '<origm1@example.com>');
const thread = await run('gmail_thread', { threadId: 'th1' });
assert.equal(thread.count, 2);
assert.match(thread.messages[1].text, /Второе письмо/);
const labels = await run('gmail_labels', {});
assert.equal(labels.count, 3);
const createdLabel = await run('gmail_labels', { action: 'create', name: 'Новый' });
assert.equal(createdLabel.label.id, 'Label_3');
const renamed = await run('gmail_labels', { action: 'rename', labelId: 'Label_2', name: 'VIP' });
assert.equal(renamed.label.name, 'VIP');
const deletedLabel = await run('gmail_labels', { action: 'delete', labelId: 'Label_3' });
assert.equal(deletedLabel.deleted, true);
const sent = await run('gmail_send', { to: 'anna@example.com', subject: 'Привет', body: 'Текст', bcc: 'hidden@example.com' });
assert.equal(sent.id, 'sent1');
const rawSent = Buffer.from(lastBody().raw, 'base64url').toString('utf8');
assert.match(rawSent, /Bcc: hidden@example\.com/);
const reply = await run('gmail_reply', { messageId: 'm1', body: 'Отвечаю', replyAll: true });
assert.equal(reply.subject, 'Re: Отчёт к пятнице');
assert.match(reply.to, /anna@example\.com/);
assert.match(reply.to, /ivan@example\.com/);
assert.doesNotMatch(reply.to, /me@example\.com/);
assert.match(reply.cc, /boss@example\.com/);
const replyRaw = Buffer.from(lastBody().raw, 'base64url').toString('utf8');
assert.match(replyRaw, /In-Reply-To: <origm1@example\.com>/);
assert.match(replyRaw, /References: <root@example\.com> <origm1@example\.com>/);
assert.equal(lastBody().threadId, 'th1');
const forward = await run('gmail_forward', { messageId: 'm1', to: 'boss@example.com', body: 'Смотри' });
assert.equal(forward.subject, 'Fwd: Отчёт к пятнице');
assert.equal(forward.attachments, 1);
const forwardRaw = Buffer.from(lastBody().raw, 'base64url').toString('utf8');
assert.match(forwardRaw, /multipart\/mixed/);
const forwardedText64 = /Content-Type: text\/plain; charset=UTF-8\r?\nContent-Transfer-Encoding: base64\r?\n\r?\n([\s\S]*?)\r?\n--/.exec(forwardRaw)[1].replace(/\r?\n/g, '');
const forwardedText = Buffer.from(forwardedText64, 'base64').toString('utf8');
assert.match(forwardedText, /Прошу отчёт/);
assert.match(forwardedText, /Пересланное сообщение/);
const draft = await run('gmail_draft', { action: 'create', to: 'anna@example.com', subject: 'Черновик', body: 'Текст черновика' });
assert.equal(draft.id, 'd1');
const draftList = await run('gmail_draft', { action: 'list' });
assert.equal(draftList.count, 1);
assert.equal(draftList.drafts[0].subject, 'Черновик письма');
const draftSent = await run('gmail_draft', { action: 'send', draftId: 'd1' });
assert.equal(draftSent.id, 'sent2');
const draftDeleted = await run('gmail_draft', { action: 'delete', draftId: 'd1' });
assert.equal(draftDeleted.deleted, true);
const archived = await run('gmail_modify', { action: 'archive', ids: ['m1'] });
assert.equal(archived.count, 1);
assert.deepEqual(lastBody(), { addLabelIds: [], removeLabelIds: ['INBOX'] });
const labeled = await run('gmail_modify', { action: 'add_labels', ids: ['m1'], labels: ['Ozon'] });
assert.equal(labeled.count, 1);
assert.deepEqual(lastBody(), { addLabelIds: ['Label_1'], removeLabelIds: [] });
const byQuery = await run('gmail_modify', { action: 'mark_read', query: 'is:unread', limit: 2 });
assert.equal(byQuery.count, 2);
const trashed = await run('gmail_modify', { action: 'trash', ids: ['m1'] });
assert.equal(trashed.count, 1);
const attachPath = join(workDir, 'saved-report.pdf');
const attachment = await run('gmail_attachment', { messageId: 'm1', path: attachPath });
assert.equal(attachment.bytes, 16);
assert.equal(await readFile(attachPath, 'utf8'), 'ATTACHMENT-BYTES');

// ===== Calendar =====
const calList = await run('calendar_list', {});
assert.equal(calList.count, 2);
assert.equal(calList.calendars[0].primary, true);
const allEvents = await run('calendar_events', { calendarId: 'all', limit: 10 });
assert.equal(allEvents.total, 3);
assert.equal(allEvents.events[0].summary, 'Созвон');
assert.ok(allEvents.events.some((event) => event.summary === 'Встреча команды' && event.calendarId === 'team@group.calendar.google.com'));
const oneEvents = await run('calendar_events', { limit: 5 });
assert.equal(oneEvents.count, 2);
assert.equal(oneEvents.events[0].attendees.length, 2);
const createdEvent = await run('calendar_create_event', { summary: 'Созвон с Анной', start: '2026-12-16T15:00:00+03:00', attendees: ['anna@example.com'], recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=WE'], reminders: [{ method: 'popup', minutes: 15 }], addMeetLink: true });
const createCall = captured.filter((call) => call.path.endsWith('/events') && call.method === 'POST').pop();
assert.equal(createCall.query.get('conferenceDataVersion'), '1');
assert.equal(createCall.query.get('sendUpdates'), 'all');
const createEventBody = JSON.parse(createCall.body);
assert.equal(createEventBody.attendees[0].email, 'anna@example.com');
assert.equal(createEventBody.recurrence[0], 'RRULE:FREQ=WEEKLY;BYDAY=WE');
assert.equal(createEventBody.reminders.overrides[0].minutes, 15);
assert.ok(createEventBody.conferenceData.createRequest);
assert.equal(createdEvent.hangoutLink, meetingsLink);
const updatedEvent = await run('calendar_update', { eventId: 'ev1', start: '2026-12-16T12:00:00+03:00' });
const updateCall = captured.filter((call) => call.path.endsWith('/events/ev1') && call.method === 'PATCH').pop();
const updateBody = JSON.parse(updateCall.body);
assert.equal(updateBody.start.dateTime, '2026-12-16T12:00:00+03:00');
assert.equal(updateBody.end.dateTime, '2026-12-16T10:00:00.000Z');
assert.equal(updatedEvent.start, '2026-12-16T12:00:00+03:00');
const added = await run('calendar_update', { eventId: 'ev1', addAttendees: ['petr@example.com'] });
assert.equal(JSON.parse(captured.filter((call) => call.path.endsWith('/events/ev1') && call.method === 'PATCH').pop().body).attendees.length, 3);
const rsvp = await run('calendar_update', { eventId: 'ev1', response: 'accepted' });
const rsvpBody = JSON.parse(captured.filter((call) => call.path.endsWith('/events/ev1') && call.method === 'PATCH').pop().body);
assert.equal(rsvpBody.attendees.find((person) => person.self).responseStatus, 'accepted');
const removed = await run('calendar_delete', { eventId: 'ev1' });
assert.equal(removed.deleted, true);
assert.equal(captured.filter((call) => call.path.endsWith('/events/ev1') && call.method === 'DELETE').length, 1);
const freebusy = await run('calendar_freebusy', { calendars: ['primary', 'anna@example.com'], from: '2026-12-16', to: '2026-12-17' });
assert.equal(freebusy.calendars[0].busy.length, 1);
assert.equal(freebusy.calendars[1].busy.length, 0);
const fbBody = JSON.parse(captured.filter((call) => call.path === '/calendar/v3/freeBusy').pop().body);
assert.equal(fbBody.items[1].id, 'anna@example.com');

// ===== Tasks =====
const newList = await run('tasks_lists', { action: 'create', title: 'Спринт' });
assert.equal(newList.list.id, 'list-new');
const renamedList = await run('tasks_lists', { action: 'rename', listId: 'list2', title: 'Проект 2027' });
assert.equal(renamedList.list.title, 'Проект 2027');
const deletedList = await run('tasks_lists', { action: 'delete', listId: 'list2' });
assert.equal(deletedList.deleted, true);
const tasks = await run('tasks_list', { showCompleted: false });
assert.equal(tasks.count, 1);
assert.equal(tasks.nextPageToken, 'tpg2');
assert.equal(tasks.tasks[0].notes, 'По проекту');
const taskUpdated = await run('tasks_update', { taskId: 't1', title: 'Позвонить клиенту', due: '2026-12-19', status: 'completed' });
assert.equal(taskUpdated.title, 'Позвонить клиенту');
assert.equal(taskUpdated.completed, true);
const patchBody = JSON.parse(captured.filter((call) => call.method === 'PATCH' && call.path.includes('/tasks/t1')).pop().body);
assert.equal(patchBody.due, '2026-12-19T00:00:00.000Z');
assert.equal(patchBody.status, 'completed');
const moved = await run('tasks_move', { taskId: 't1', destinationListId: 'list2', parent: 'pt1', previous: 'pt0' });
const moveCall = captured.filter((call) => call.path.endsWith('/move')).pop();
assert.equal(moveCall.query.get('destinationTasklist'), 'list2');
assert.equal(moveCall.query.get('parent'), 'pt1');
assert.equal(moveCall.query.get('previous'), 'pt0');
assert.equal(moved.parent, 'pt1');
const cleared = await run('tasks_clear', { listId: 'list2' });
assert.equal(cleared.cleared, true);
const deletedTask = await run('tasks_delete', { taskId: 't1' });
assert.equal(deletedTask.deleted, true);

// ===== Drive =====
const foundFiles = await run('gdrive_search', { type: 'any', content: 'бюджет', ownedByMe: true, limit: 10 });
assert.equal(foundFiles.count, 2);
assert.equal(foundFiles.files[0].type, 'doc');
assert.equal(foundFiles.files[1].type, 'sheet');
assert.equal(foundFiles.nextPageToken, 'drivepg2');
const searchQ = captured.filter((call) => call.path === '/drive/v3/files' && call.method === 'GET').pop().query.get('q');
assert.match(searchQ, /fullText contains 'бюджет'/);
assert.match(searchQ, /'me' in owners/);
const folderList = await run('gdrive_list', { folderId: 'fold1', limit: 20 });
assert.match(captured.filter((call) => call.path === '/drive/v3/files' && call.method === 'GET').pop().query.get('q'), /'fold1' in parents/);
assert.equal(folderList.folderId, 'fold1');
const newFolder = await run('gdrive_create_folder', { name: 'Отчёты', parentId: 'fold1' });
assert.equal(newFolder.type, 'folder');
assert.equal(newFolder.id, 'fold-new');
const movedFile = await run('gdrive_move', { fileId: 'doc1', folderId: 'fold2', name: 'Отчёт 2026' });
const moveReq = captured.filter((call) => call.method === 'PATCH' && call.path.endsWith('/files/doc1')).pop();
assert.equal(moveReq.query.get('addParents'), 'fold2');
assert.equal(moveReq.query.get('removeParents'), 'oldfolder');
assert.equal(JSON.parse(moveReq.body).name, 'Отчёт 2026');
assert.equal(movedFile.folderId, 'fold2');
const copied = await run('gdrive_copy', { fileId: 'doc1', name: 'Копия отчёта', folderId: 'fold1' });
assert.equal(copied.id, 'copy1');
assert.equal(copied.name, 'Копия отчёта');
const trashedFile = await run('gdrive_trash', { fileId: 'doc1', action: 'trash' });
assert.equal(trashedFile.trashed, true);
const restoredFile = await run('gdrive_trash', { fileId: 'doc1', action: 'restore' });
assert.equal(restoredFile.trashed, false);
const deletedFile = await run('gdrive_trash', { fileId: 'doc1', action: 'delete' });
assert.equal(deletedFile.deleted, true);
const perms = await run('gdrive_share', { fileId: 'doc1' });
assert.equal(perms.count, 1);
assert.equal(perms.permissions[0].emailAddress, 'anna@example.com');
const shared = await run('gdrive_share', { fileId: 'doc1', action: 'add', type: 'user', role: 'writer', email: 'petr@example.com', notify: true, message: 'Привет' });
assert.equal(shared.permission.id, 'perm2');
const shareCall = captured.filter((call) => call.method === 'POST' && call.path.endsWith('/permissions')).pop();
assert.equal(shareCall.query.get('sendNotificationEmail'), 'true');
assert.equal(shareCall.query.get('emailMessage'), 'Привет');
assert.equal(JSON.parse(shareCall.body).role, 'writer');
const updatedPerm = await run('gdrive_share', { fileId: 'doc1', action: 'update', permissionId: 'perm2', role: 'reader' });
assert.equal(updatedPerm.permission.role, 'reader');
const removedPerm = await run('gdrive_share', { fileId: 'doc1', action: 'remove', permissionId: 'perm2' });
assert.equal(removedPerm.removed, true);
const comments = await run('gdrive_comments', { fileId: 'doc1' });
assert.equal(comments.count, 1);
assert.equal(comments.comments[0].author, 'Анна');
assert.equal(comments.comments[0].replies[0].content, 'Готово');
const newComment = await run('gdrive_comments', { fileId: 'doc1', action: 'add', content: 'Изменения внесены' });
assert.equal(newComment.comment.id, 'c2');
const replyComment = await run('gdrive_comments', { fileId: 'doc1', action: 'reply', commentId: 'c1', content: 'Спасибо' });
assert.equal(replyComment.reply.id, 'rep1');
const csvSource = join(workDir, 'таблица.csv');
await writeFile(csvSource, 'a,b\n1,2\n');
const convertedUpload = await run('drive_upload', { path: csvSource, convertTo: 'sheet' });
assert.equal(convertedUpload.converted, true);
assert.equal(convertedUpload.fileId, 'up-conv');
const downloadPptx = await run('drive_download', { fileId: 'slides1', format: 'pptx', path: join(workDir, 'presentation.pptx') });
assert.equal(downloadPptx.bytes, 'EXPORTED-BYTES'.length);
assert.match(captured.filter((call) => call.path.endsWith('/export')).pop().query.get('mimeType'), /presentationml\.presentation/);
await assert.rejects(() => run('drive_download', { fileId: 'slides1', format: 'csv' }), /недоступен/);

// ===== Sheets new =====
const addedSheet = await run('gsheet_sheets', { fileId: 'sheet1', action: 'add', newTitle: 'Март' });
assert.equal(addedSheet.sheet, 'Март');
const renameSheet = await run('gsheet_sheets', { fileId: 'sheet1', action: 'rename', sheet: 'Итоги', newTitle: 'Сводка' });
assert.equal(renameSheet.sheet, 'Сводка');
const dupSheet = await run('gsheet_sheets', { fileId: 'sheet1', action: 'duplicate', sheet: 'Лист1', newTitle: 'Копия марта' });
assert.equal(dupSheet.sheet, 'Копия марта');
const delSheet = await run('gsheet_sheets', { fileId: 'sheet1', action: 'delete', sheet: 'Итоги' });
assert.equal(delSheet.deleted, true);
const format = await run('gsheet_format', { fileId: 'sheet1', range: 'Лист1!A1:C1', bold: true, backgroundColor: '#E8F0FE', horizontalAlignment: 'CENTER', numberFormat: { type: 'CURRENCY', pattern: '#,##0 ₽' }, widths: [{ column: 'A', width: 120 }, { column: 'B:C', width: 200 }], freezeRows: 1 });
assert.ok(format.updated.includes('bold'));
const formatRequests = JSON.parse(captured.filter((call) => call.path.includes(':batchUpdate') && call.path.includes('sheet1')).pop().body).requests;
assert.equal(formatRequests.length, 4);
assert.equal(formatRequests[0].repeatCell.range.startRowIndex, 0);
assert.equal(formatRequests[0].repeatCell.range.endColumnIndex, 3);
assert.deepEqual(formatRequests[0].repeatCell.cell.userEnteredFormat.textFormat, { bold: true });
assert.equal(formatRequests[0].repeatCell.cell.userEnteredFormat.numberFormat.pattern, '#,##0 ₽');
assert.equal(formatRequests[0].repeatCell.fields.includes('userEnteredFormat.textFormat.bold'), true);
assert.equal(formatRequests[1].updateDimensionProperties.range.startIndex, 0);
assert.equal(formatRequests[2].updateDimensionProperties.range.endIndex, 3);
assert.equal(formatRequests[3].updateSheetProperties.properties.gridProperties.frozenRowCount, 1);
const rowsInserted = await run('gsheet_rows', { fileId: 'sheet1', sheet: 'Лист1', dimension: 'ROWS', action: 'insert', start: 2, count: 3 });
const insertReq = JSON.parse(captured.filter((call) => call.path.includes(':batchUpdate') && call.path.includes('sheet1')).pop().body).requests[0];
assert.deepEqual(insertReq.insertDimension.range, { sheetId: 0, dimension: 'ROWS', startIndex: 1, endIndex: 4 });
const rowsDeleted = await run('gsheet_rows', { fileId: 'sheet1', sheet: 'Лист1', dimension: 'COLUMNS', action: 'delete', start: 2, count: 1 });
const deleteReq = JSON.parse(captured.filter((call) => call.path.includes(':batchUpdate') && call.path.includes('sheet1')).pop().body).requests[0];
assert.deepEqual(deleteReq.deleteDimension.range, { sheetId: 0, dimension: 'COLUMNS', startIndex: 1, endIndex: 2 });

// ===== Docs =====
const mdDoc = await run('gdoc_read', { fileId: 'doc1', format: 'markdown' });
assert.match(mdDoc.text, /## Порядок работы/);
assert.match(mdDoc.text, /- Первый шаг/);
assert.match(mdDoc.text, /\| A \|/);
assert.equal(mdDoc.format, 'markdown');
const plainDoc = await run('gdoc_read', { fileId: 'doc1' });
assert.doesNotMatch(plainDoc.text, /## Порядок работы/);
assert.match(plainDoc.text, /Порядок работы/);
const inserted = await run('gdoc_insert', { fileId: 'doc1', text: 'Новый раздел', style: 'heading2', bold: true });
const insertRequests = JSON.parse(captured.filter((call) => call.path.includes('doc1:batchUpdate')).pop().body).requests;
assert.equal(insertRequests[0].insertText.text, '\nНовый раздел');
assert.equal(insertRequests[1].updateParagraphStyle.paragraphStyle.namedStyleType, 'HEADING_2');
assert.equal(insertRequests[2].updateTextStyle.textStyle.bold, true);
const insertedAt = await run('gdoc_insert', { fileId: 'empty-doc', text: 'Пункт', style: 'bullet' });
assert.equal(insertedAt.style, 'bullet');

// ===== Slides =====
const deck = await run('gslides_read', { fileId: 'pr1' });
assert.equal(deck.slideCount, 1);
assert.match(deck.slides[0].text, /Первый слайд/);
assert.match(deck.slides[0].notes, /Заметка докладчика/);
const newDeck = await run('gslides_create', { title: 'Новая презентация' });
assert.equal(newDeck.presentationId, 'pr2');
const addedSlide = await run('gslides_add_slide', { fileId: 'pr1', title: 'Итоги', body: 'Пункт' });
assert.equal(addedSlide.slideId, 'new-slide');
assert.deepEqual(addedSlide.filled, ['title', 'body']);
const slideBodies = captured.filter((call) => call.path.endsWith('/pr1:batchUpdate')).map((call) => JSON.parse(call.body)).flatMap((body) => body.requests);
assert.ok(slideBodies.some((request) => request.createSlide?.slideLayoutReference?.predefinedLayout === 'TITLE_AND_BODY'));
assert.ok(slideBodies.some((request) => request.insertText?.objectId === 't2' && request.insertText.text === 'Итоги'));
const replacedSlide = await run('gslides_replace_text', { fileId: 'pr1', find: 'Старое', replace: 'Новое' });
assert.equal(replacedSlide.occurrencesChanged, 2);

// ===== Forms =====
const form = await run('gforms_get', { formId: 'form1' });
assert.equal(form.title, 'Анкета');
assert.equal(form.questions[0].type, 'short_answer');
assert.equal(form.questions[0].required, true);
assert.equal(form.questions[1].type, 'multiple_choice');
assert.deepEqual(form.questions[1].options, ['Да', 'Нет']);
const responses = await run('gforms_responses', { formId: 'form1', limit: 10 });
assert.equal(responses.count, 1);
assert.equal(responses.title, 'Анкета');
assert.equal(responses.responses[0].answers[0].question, 'Имя');
assert.equal(responses.responses[0].answers[0].answer, 'Али');
assert.equal(responses.nextPageToken, 'formpg2');

// ===== Chat =====
const spaces = await run('gchat_spaces', { limit: 10 });
assert.equal(spaces.count, 1);
assert.equal(spaces.spaces[0].name, 'spaces/AAA');
assert.equal(spaces.nextPageToken, 'chatpg2');
const messages = await run('gchat_messages', { space: 'spaces/AAA' });
assert.equal(messages.count, 1);
assert.equal(messages.messages[0].sender, 'Анна');
assert.equal(messages.messages[0].thread, 'spaces/AAA/threads/tt1');
const chatSent = await run('gchat_send', { space: 'spaces/AAA', text: 'Всем привет', thread: 'spaces/AAA/threads/tt1' });
assert.equal(chatSent.name, 'spaces/AAA/messages/sent1');
assert.match(captured.filter((call) => call.method === 'POST' && call.path.endsWith('/messages')).pop().url, /messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD/);

// ===== Meet =====
const space = await run('gmeet_create_space', {});
assert.equal(space.meetingCode, 'abc-defg-hij');
const records = await run('gmeet_records', { limit: 5 });
assert.equal(records.count, 1);
assert.equal(records.records[0].name, 'conferenceRecords/cr1');
const attendance = await run('gmeet_records', { conferenceRecord: 'conferenceRecords/cr1' });
assert.equal(attendance.count, 1);
assert.equal(attendance.participants[0].displayName, 'Анна');
assert.equal(attendance.participants[0].durationSeconds, 1800);
assert.equal(attendance.participants[0].sessions, 1);

// ===== Contacts =====
const searched = await run('contacts_search', { query: 'Анна' });
assert.equal(searched.count, 1);
assert.equal(searched.contacts[0].resourceName, 'people/c1');
const contacts = await run('contacts_list', { limit: 10 });
assert.equal(contacts.count, 1);
assert.equal(contacts.contacts[0].organization, 'ООО Ромашка');
assert.equal(contacts.nextPageToken, 'pg2');
assert.equal(new URL(captured.filter((call) => call.path === '/v1/people/me/connections').pop().url).searchParams.get('personFields'), 'names,emailAddresses,phoneNumbers,organizations');
const createdContact = await run('contacts_save', { givenName: 'Пётр', familyName: 'Иванов', email: 'petr@example.com', phone: '+7 999 000-00-00' });
assert.equal(createdContact.created, true);
assert.equal(createdContact.contact.resourceName, 'people/new1');
assert.equal(createdContact.contact.name, 'Пётр Иванов');
const updateBodySent = JSON.parse(captured.filter((call) => call.method === 'POST' && call.path === '/v1/people:createContact').pop().body);
assert.deepEqual(updateBodySent.names, [{ givenName: 'Пётр', familyName: 'Иванов' }]);
const updatedContact = await run('contacts_save', { resourceName: 'people/c1', givenName: 'Анна', familyName: 'Сидорова', email: 'anna.s@example.com' });
assert.equal(updatedContact.created, false);
const patchContact = captured.filter((call) => call.path === '/v1/people/c1:updateContact').pop();
assert.equal(patchContact.method, 'PATCH');
assert.equal(JSON.parse(patchContact.body).etag, 'etag1');
assert.equal(patchContact.query.get('updatePersonFields'), 'names,emailAddresses');
const groups = await run('contacts_groups', {});
assert.equal(groups.count, 1);
assert.equal(groups.groups[0].name, 'Семья');

// ===== Analytics pagination =====
// (используем те же адреса, что и в основном потоке)
const oldFetch = globalThis.fetch;
const report = await run('ga4_report', { propertyId: 'properties/111', metrics: ['activeUsers'], limit: 1, offset: 1 });
assert.ok(Array.isArray(report.rows));
const gsc = await run('gsc_query', { siteUrl: 'sc-domain:example.org', rowLimit: 5, startRow: 10 });
assert.equal(gsc.startRow, 10);
assert.equal(JSON.parse(captured.filter((call) => call.url.includes('/searchAnalytics/query')).pop().body).startRow, 10);

// ===== Скиллы =====
const pack = readSkillPack();
assert.equal(pack.skills.length, 24);
assert.equal(pack.problems.length, 0);
assert.equal(SKILL_NAMES.length, 24);
assert.ok(SKILL_NAMES.includes('gws-mail-triage'));
assert.ok(SKILL_NAMES.includes('gws-persona-executive-assistant'));
assert.equal(parseSkillText('---\nname: "demo"\ndescription: "Описание"\n---\n\nТело').description, 'Описание');
for (const skill of pack.skills) {
  assert.match(skill.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(skill.description.length > 10);
  assert.ok(skill.content.length > 50);
  assert.ok(!skill.content.includes('\uFFFD'), skill.name);
}

// ===== Рендеры отчётов не должны падать =====
const renderCases = [
  ['gmail_reply', { to: 'a@b.c', cc: '', subject: 'Re: X', id: '1' }],
  ['gmail_forward', { to: 'a@b.c', subject: 'Fwd: X', id: '1', attachments: 1 }],
  ['gmail_draft', { action: 'create', id: 'd1', to: 'a@b.c', subject: 'X' }],
  ['gmail_modify', { action: 'archive', count: 1, ids: ['m1'], failed: [] }],
  ['gmail_attachment', { filename: 'a.pdf', path: '/tmp/a.pdf', bytes: 16 }],
  ['calendar_list', calList],
  ['calendar_events', allEvents],
  ['calendar_create_event', createdEvent],
  ['calendar_update', updatedEvent],
  ['calendar_delete', removed],
  ['calendar_freebusy', freebusy],
  ['tasks_lists', newList],
  ['tasks_list', tasks],
  ['tasks_add', { title: 'T', due: '', id: 't' }],
  ['tasks_complete', { title: 'T' }],
  ['tasks_update', taskUpdated],
  ['tasks_delete', deletedTask],
  ['tasks_move', moved],
  ['tasks_clear', cleared],
  ['gdrive_search', foundFiles],
  ['gdrive_list', folderList],
  ['gdrive_create_folder', newFolder],
  ['gdrive_move', movedFile],
  ['gdrive_copy', copied],
  ['gdrive_trash', deletedFile],
  ['gdrive_share', perms],
  ['gdrive_share', shared],
  ['gdrive_share', updatedPerm],
  ['gdrive_share', removedPerm],
  ['gdrive_comments', comments],
  ['gdrive_comments', newComment],
  ['gdrive_comments', replyComment],
  ['drive_upload', convertedUpload],
  ['drive_download', downloadPptx],
  ['gsheet_sheets', addedSheet],
  ['gsheet_sheets', renameSheet],
  ['gsheet_sheets', dupSheet],
  ['gsheet_sheets', delSheet],
  ['gsheet_format', format],
  ['gsheet_rows', rowsInserted],
  ['gslides_read', deck],
  ['gslides_create', newDeck],
  ['gslides_add_slide', addedSlide],
  ['gslides_replace_text', replacedSlide],
  ['gforms_get', form],
  ['gforms_responses', responses],
  ['gchat_spaces', spaces],
  ['gchat_messages', messages],
  ['gchat_send', chatSent],
  ['gmeet_create_space', space],
  ['gmeet_records', records],
  ['gmeet_records', attendance],
  ['contacts_search', searched],
  ['contacts_list', contacts],
  ['contacts_save', createdContact],
  ['contacts_save', updatedContact],
  ['contacts_groups', groups],
];
for (const [name, value] of renderCases) {
  const rendered = registered.get(name).output.render({}, value);
  assert.equal(rendered[0].type, 'text', name);
  assert.equal(typeof rendered[0].text, 'string', name);
}
console.log('ok   expanded flow: ' + registered.size + ' инструментов, новые Gmail/Календарь/Задачи/Диск/Sheets/Docs/Slides/Forms/Chat/Meet/Контакты, 24 скилла');
process.exit(0);
