/**
 * Проверка инструментов на подменённом Google API: проверяет адреса, параметры,
 * разбор ответов и текст отчёта. Сети не требует.
 *
 * Запуск: node checks/api.flow.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apply } from '../index.js';
import { resolveConfig } from '../lib/config.js';

const cfg = resolveConfig({ clientId: 'cid', clientSecret: 'sec', tokenFile: '/tmp/unused/grant.json' });

const DOC_ID = 'doc1abcdefghij';
const SHEET_ID = 'sheet1abcdefghij';
const captured = [];

const document = {
  documentId: DOC_ID,
  title: 'Отчёт',
  body: {
    content: [
      { paragraph: { elements: [{ textRun: { content: 'Первый абзац\n' } }] }, endIndex: 14 },
      { sectionBreak: {}, endIndex: 15 },
    ],
  },
};

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

/** Письмо Gmail для мока: заголовки всегда, тело — только при format=full. */
function gmailMessage(id, format) {
  const plain = Buffer.from('Здравствуйте! Отчёт во вложении.\nСумма: 120 000 ₽', 'utf8').toString('base64url');
  const html = Buffer.from('<p>HTML-версия письма</p>', 'utf8').toString('base64url');
  return {
    id,
    labelIds: id === 'm1' ? ['UNREAD', 'INBOX'] : ['INBOX'],
    snippet: 'Здравствуйте! Отчёт во вложении.',
    payload: {
      mimeType: 'multipart/alternative',
      headers: [
        { name: 'From', value: 'Ozon <no-reply@ozon.ru>' },
        { name: 'Subject', value: 'Отчёт за неделю' },
        { name: 'Date', value: 'Thu, 4 Dec 2026 10:00:00 +0300' },
      ],
      parts: format === 'full'
        ? [
            { mimeType: 'text/plain', body: { data: plain } },
            { mimeType: 'text/html', body: { data: html } },
          ]
        : [],
    },
  };
}

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  const method = init.method ?? 'GET';
  captured.push({ url: target, method, body: init.body ? String(init.body) : undefined, headers: init.headers ?? {} });
  const json = (value) => ({ ok: true, status: 200, text: async () => JSON.stringify(value) });
  const binary = (buffer, mimeType) => ({
    ok: true,
    status: 200,
    headers: { get: () => mimeType },
    arrayBuffer: async () => buffer,
    text: async () => '',
  });

  if (target.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages') && !target.includes('/messages/send')) {
    const withFormat = target.includes('format=');
    if (!withFormat) return json({ messages: [{ id: 'm1' }, { id: 'm2' }], resultSizeEstimate: 2 });
    const id = decodeURIComponent(target.split('/messages/')[1].split('?')[0]);
    const format = new URL(target).searchParams.get('format');
    return json(gmailMessage(id, format));
  }
  if (target.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/labels')) {
    return json({ labels: [{ id: 'INBOX', name: 'INBOX', type: 'system' }, { id: 'Label_1', name: 'Ozon', type: 'user' }] });
  }
  if (target.startsWith('https://oauth2.googleapis.com/token')) {
    return json({ access_token: 'at', expires_in: 3600 });
  }
  if (target.includes(':batchUpdate')) {
    return json({ replies: [{ replaceAllText: { occurrencesChanged: 3 } }] });
  }
  if (target.startsWith('https://docs.googleapis.com/v1/documents/')) {
    const id = decodeURIComponent(target.slice('https://docs.googleapis.com/v1/documents/'.length).split('?')[0]);
    if (id === DOC_ID) return json(document);
    return json({ documentId: id, title: 'Новый', body: { content: [{ sectionBreak: {}, endIndex: 2 }] } });
  }
  if (target === SHEETS && method === 'POST') {
    return json({
      spreadsheetId: 'newsheet',
      properties: { title: 'Новая' },
      sheets: [{ properties: { title: 'Итоги', gridProperties: { rowCount: 1000, columnCount: 26 } } }],
    });
  }
  if (target.startsWith(SHEETS + '/')) {
    const rest = target.slice(SHEETS.length + 1);
    const id = decodeURIComponent(rest.split('/')[0]);
    const tail = rest.slice(rest.indexOf('/') + 1);
    if (tail.startsWith('values')) {
      if (method === 'PUT') {
        return json({ updatedRange: 'Лист1!A2:C2', updatedRows: 1, updatedColumns: 3, updatedCells: 3 });
      }
      if (tail.includes(':append')) {
        return json({ updates: { updatedRange: 'Лист1!A5:C5', updatedRows: 1, updatedCells: 3 } });
      }
      return json({ range: 'Лист1!A1:B2', values: [['a', 'b'], ['c', 'd']] });
    }
    return json({
      spreadsheetId: id,
      properties: { title: 'Бюджет' },
      sheets: [{ properties: { title: 'Лист1', gridProperties: { rowCount: 1000, columnCount: 26 } } }],
    });
  }
  if (target.startsWith('https://www.googleapis.com/drive/v3/files') && method === 'POST') {
    return json({ id: 'created', name: 'Документ', webViewLink: 'https://docs.google.com/document/d/created/edit' });
  }
  if (target.startsWith('https://www.googleapis.com/drive/v3/files?')) {
    return json({
      files: [
        { id: DOC_ID, name: 'Отчёт', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-12-01T10:00:00Z', webViewLink: 'https://docs.google.com/document/d/' + DOC_ID + '/edit' },
        { id: SHEET_ID, name: 'Бюджет', mimeType: 'application/vnd.google-apps.spreadsheet', modifiedTime: '2026-12-02T10:00:00Z' },
      ],
    });
  }
  if (target.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages/send')) {
    return json({ id: 'sent1', labelIds: ['SENT'] });
  }
  if (target.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
    if (method === 'POST') return json({ id: 'ev1', htmlLink: 'https://calendar.google.com/event?eid=ev1' });
    return json({
      items: [
        { id: 'ev1', summary: 'Созвон с Ozon', start: { dateTime: '2026-12-06T15:00:00+03:00' }, end: { dateTime: '2026-12-06T16:00:00+03:00' }, location: 'Zoom' },
        { id: 'ev2', summary: 'Отчёт', start: { date: '2026-12-07' }, end: { date: '2026-12-08' } },
      ],
    });
  }
  if (target.startsWith('https://tasks.googleapis.com/tasks/v1/users/@me/lists')) {
    return json({ items: [{ id: '@default', title: 'Мои задачи' }] });
  }
  if (target.startsWith('https://tasks.googleapis.com/tasks/v1/lists/')) {
    if (method === 'POST') return json({ id: 't1', title: JSON.parse(init.body).title });
    if (method === 'PATCH') return json({ id: 't1', title: 'Позвонить в Ozon', status: 'completed' });
    return json({ items: [{ id: 't1', title: 'Позвонить в Ozon', due: '2026-12-06T00:00:00.000Z', status: 'needsAction' }] });
  }
  if (target.startsWith('https://people.googleapis.com/v1/people:searchContacts')) {
    return json({
      results: [
        {
          person: {
            names: [{ displayName: 'Ozon Поддержка' }],
            emailAddresses: [{ value: 'seller@ozon.ru' }],
            phoneNumbers: [{ value: '+7 495 000-00-00' }],
          },
        },
      ],
    });
  }
  if (target.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
    return json({ id: 'up1', name: 'отчёт.pdf', webViewLink: 'https://drive.google.com/file/d/up1' });
  }
  if (target.includes('/export?mimeType=')) {
    return binary(Buffer.from('PK-xlsx-bytes'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  if (target.includes('alt=media')) {
    return binary(Buffer.from('raw-file-bytes'), 'application/pdf');
  }
  if (target.startsWith('https://www.googleapis.com/drive/v3/files/') && target.includes('fields=')) {
    const id = decodeURIComponent(target.split('/files/')[1].split('?')[0]);
    return json({ id, name: 'Документ', mimeType: 'application/vnd.google-apps.document' });
  }
  if (target.startsWith('https://analyticsadmin.googleapis.com/v1beta/accountSummaries')) {
    return json({
      accountSummaries: [
        {
          account: 'accounts/1',
          displayName: 'Основной аккаунт',
          propertySummaries: [
            { property: 'properties/111', displayName: 'Сайт example.com' },
            { property: 'properties/222', displayName: 'Магазин' },
          ],
        },
      ],
    });
  }
  if (target.includes(':runReport')) {
    return json({
      rowCount: 2,
      dimensionHeaders: [{ name: 'date' }],
      metricHeaders: [{ name: 'activeUsers' }, { name: 'sessions' }],
      rows: [
        { dimensionValues: [{ value: '20261201' }], metricValues: [{ value: '10' }, { value: '20' }] },
        { dimensionValues: [{ value: '20261202' }], metricValues: [{ value: '7' }, { value: '9' }] },
      ],
    });
  }
  if (target.includes(':runRealtimeReport')) {
    return json({
      rowCount: 1,
      rows: [{ dimensionValues: [{ value: 'RU' }], metricValues: [{ value: '3' }] }],
    });
  }
  if (target === 'https://www.googleapis.com/webmasters/v3/sites') {
    return json({
      siteEntry: [
        { siteUrl: 'https://example.com/', permissionLevel: 'siteOwner' },
        { siteUrl: 'sc-domain:example.org', permissionLevel: 'siteFullUser' },
      ],
    });
  }
  if (target.includes('/searchAnalytics/query')) {
    return json({
      rows: [
        { keys: ['ozon аналитика'], clicks: 10, impressions: 100, ctr: 0.1, position: 3.5 },
        { keys: ['магниты'], clicks: 4, impressions: 40, ctr: 0.1, position: 7.25 },
      ],
    });
  }
  throw new Error('неожиданный запрос: ' + method + ' ' + target);
};

const registered = new Map();
const ctx = {
  tools: { register: (definition) => (registered.set(definition.name, definition), () => {}) },
  effect: () => {},
  get: (service) =>
    service === 'credentials'
      ? { readRecord: async () => ({ kind: 'grant', payload: { refreshToken: 'rt', email: 'user@example.com' } }) }
      : undefined,
};
apply(ctx, { clientId: 'cid', clientSecret: 'sec', tokenFile: '/tmp/unused/grant.json' });

const run = (name, args) => registered.get(name).execute(args, {});
const last = () => captured[captured.length - 1];
const decoded = () => decodeURIComponent(last().url);

// Drive: запрос содержит тип и экранированное имя.
const found = await run('gdrive_search', { query: "Д'Артаньян", type: 'doc', limit: 5 });
assert.equal(found.count, 2);
const driveQuery = new URL(last().url).searchParams.get('q');
assert.match(driveQuery, /trashed = false/);
assert.match(driveQuery, /application\/vnd\.google-apps\.document/);
assert.match(driveQuery, /name contains 'Д\\'Артаньян'/);
assert.equal(found.files[0].type, 'doc');
assert.equal(found.files[1].type, 'sheet');

// Docs: чтение, дописывание, замена, создание.
const doc = await run('gdoc_read', { fileId: DOC_ID });
assert.equal(doc.title, 'Отчёт');
assert.match(doc.text, /Первый абзац/);
assert.equal(doc.truncated, false);
assert.match(last().url, new RegExp('documents/' + DOC_ID));

// Ссылка вместо id принимается везде, где ждут файл.
const byUrl = await run('gdoc_read', { fileId: 'https://docs.google.com/document/d/' + DOC_ID + '/edit?tab=t.0' });
assert.equal(byUrl.documentId, DOC_ID);

const appendedDoc = await run('gdoc_append', { fileId: DOC_ID, text: 'Хвост' });
const insert = JSON.parse(last().body);
assert.deepEqual(insert.requests[0].insertText.location, { index: 14 });
// Последний абзац не пуст — текст встаёт отдельным абзацем, а не приклеивается к нему.
assert.equal(insert.requests[0].insertText.text, '\nХвост');
assert.equal(appendedDoc.newParagraph, true);

const replaced = await run('gdoc_replace', { fileId: DOC_ID, find: 'старое', replace: 'новое' });
assert.equal(replaced.occurrencesChanged, 3);
assert.equal(JSON.parse(last().body).requests[0].replaceAllText.containsText.matchCase, true);

const created = await run('gdoc_create', { title: 'Новый', text: 'Привет' });
assert.equal(created.url, 'https://docs.google.com/document/d/created/edit');
assert.equal(JSON.parse(last().body).requests[0].insertText.location.index, 1);

// Sheets: листы, значения, запись, добавление, создание.
const tabs = await run('gsheet_read', { fileId: SHEET_ID });
assert.equal(tabs.title, 'Бюджет');
assert.equal(tabs.tabs[0].title, 'Лист1');
assert.equal(tabs.range, undefined);

const values = await run('gsheet_read', {
  fileId: 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/edit#gid=0',
  range: 'Лист1!A1:B2',
  render: 'formulas',
});
assert.deepEqual(values.values, [['a', 'b'], ['c', 'd']]);
assert.match(decoded(), /values\/Лист1!A1:B2/);
assert.match(last().url, /valueRenderOption=FORMULA/);

const written = await run('gsheet_write', {
  fileId: SHEET_ID,
  range: 'Лист1!A2:C2',
  values: [['x', 42, true]],
  mode: 'RAW',
});
assert.equal(written.updatedCells, 3);
assert.match(last().url, /valueInputOption=RAW/);
assert.deepEqual(JSON.parse(last().body).values, [['x', 42, true]]);

const appended = await run('gsheet_append', { fileId: SHEET_ID, range: 'Лист1', values: [['y']] });
assert.equal(appended.addedRows, 1);
assert.match(last().url, /:append\?valueInputOption=USER_ENTERED/);

// Без range добавление идёт на первый лист.
const appendedDefault = await run('gsheet_append', { fileId: SHEET_ID, values: [['z']] });
assert.equal(appendedDefault.addedRows, 1);
assert.match(decoded(), /values\/Лист1:append/);

const sheet = await run('gsheet_create', { title: 'Новая', sheetTitles: ['Итоги'] });
assert.equal(sheet.spreadsheetId, 'newsheet');
assert.equal(sheet.tabs[0].title, 'Итоги');
assert.deepEqual(JSON.parse(last().body).sheets, [{ properties: { title: 'Итоги' } }]);

// Объект в ячейке — ошибка, а не молчаливая сериализация.
await assert.rejects(
  () => run('gsheet_write', { fileId: SHEET_ID, range: 'A1', values: [[{ a: 1 }]] }),
  /строкой, числом/,
);

// Gmail: поиск, чтение, ярлыки.
const letters = await run('gmail_search', { query: 'from:ozon newer_than:30d', limit: 5 });
assert.equal(letters.count, 2);
assert.equal(letters.messages[0].unread, true);
assert.equal(letters.messages[0].subject, 'Отчёт за неделю');
assert.match(letters.messages[0].from, /ozon\.ru/);
const listCall = captured.find((call) => call.url.match(/\/messages\?q=/));
assert.ok(listCall, 'должен быть запрос списка писем');
assert.match(listCall.url, /q=from%3Aozon/);
assert.match(listCall.url, /maxResults=5/);

const letter = await run('gmail_read', { messageId: 'm1' });
assert.match(letter.text, /Отчёт во вложении/);
assert.match(letter.text, /120 000/);
assert.ok(!letter.text.includes('<p>'), 'HTML не должен попадать в текст, если есть text/plain');
assert.equal(letter.truncated, false);

const labels = await run('gmail_labels', {});
assert.equal(labels.count, 2);
assert.equal(labels.labels[1].type, 'user');

// Канонические значения должны быть lossless JSON — без undefined.
for (const [name, value] of [
  ['gdoc_read', doc],
  ['gsheet_read', tabs],
  ['gmail_search', letters],
  ['gmail_read', letter],
]) {
  assert.ok(!JSON.stringify(value).includes('undefined'), name + ': в результате есть undefined');
  const roundTrip = JSON.parse(JSON.stringify(value));
  assert.deepEqual(Object.keys(roundTrip), Object.keys(value), name + ': ключи меняются при сериализации');
}


// Почта: отправка кодирует письмо в RFC 2822.
const sent = await run('gmail_send', { to: 'seller@ozon.ru', subject: 'Отчёт за неделю', body: 'Смотрите во вложении' });
assert.equal(sent.id, 'sent1');
const sendCall = captured.find((call) => call.url.endsWith('/messages/send'));
const decodedRaw = Buffer.from(JSON.parse(sendCall.body).raw, 'base64url').toString('utf8');
assert.match(decodedRaw, /To: seller@ozon\.ru/);
assert.match(decodedRaw, /Subject: =\?UTF-8\?B\?/);
assert.match(decodedRaw, /Content-Type: text\/plain; charset=UTF-8/);

// Календарь: чтение периода и создание события.
const events = await run('calendar_events', { from: '2026-12-05', limit: 5 });
assert.equal(events.count, 2);
assert.equal(events.events[0].summary, 'Созвон с Ozon');
const eventsCall = captured.find((call) => call.url.includes('/calendars/primary/events?'));
assert.match(eventsCall.url, /timeMin=2026-12-05T00%3A00%3A00/);
assert.match(eventsCall.url, /maxResults=5/);
assert.match(eventsCall.url, /singleEvents=true/);

const createdEvent = await run('calendar_create_event', { summary: 'Созвон', start: '2026-12-06T15:00:00+03:00' });
assert.equal(createdEvent.id, 'ev1');
const createCall = captured.filter((call) => call.url.endsWith('/events') && call.method === 'POST').pop();
const createBody = JSON.parse(createCall.body);
assert.equal(createBody.start.dateTime, '2026-12-06T15:00:00+03:00');
assert.ok(createBody.end.dateTime, 'конец события вычисляется');

const allDay = await run('calendar_create_event', { summary: 'Отпуск', start: '2026-12-10' });
assert.equal(allDay.summary, 'Отпуск');
const allDayCall = captured.filter((call) => call.url.endsWith('/events') && call.method === 'POST').pop();
const allDayBody = JSON.parse(allDayCall.body);
assert.equal(allDayBody.start.date, '2026-12-10');
assert.equal(allDayBody.end.date, '2026-12-11');

// Задачи: списки, чтение, добавление, закрытие.
const taskLists = await run('tasks_lists', {});
assert.equal(taskLists.lists[0].id, '@default');
const taskItems = await run('tasks_list', {});
assert.equal(taskItems.count, 1);
assert.equal(taskItems.tasks[0].title, 'Позвонить в Ozon');
const addedTask = await run('tasks_add', { title: 'Проверить отчёт', due: '2026-12-08' });
assert.equal(addedTask.due, '2026-12-08T00:00:00.000Z');
const completedTask = await run('tasks_complete', { taskId: 't1' });
assert.equal(completedTask.title, 'Позвонить в Ozon');

// Контакты.
const contacts = await run('contacts_search', { query: 'Ozon' });
assert.equal(contacts.count, 1);
assert.equal(contacts.contacts[0].email, 'seller@ozon.ru');
assert.match(contacts.contacts[0].phone, /\+7/);

// Файлы: загрузка из локальной папки и экспорт документа.
const workDir = mkdtempSync(join(tmpdir(), 'dsh-gw-files-'));
const localFile = join(workDir, 'отчёт.pdf');
await writeFile(localFile, 'PDF-DATA');
const uploaded = await run('drive_upload', { path: localFile });
assert.equal(uploaded.fileId, 'up1');
assert.equal(uploaded.bytes, 8);
const uploadCall = captured.find((call) => call.url.startsWith('https://www.googleapis.com/upload/drive/v3/files'));
assert.match(String(uploadCall.headers['content-type']), /multipart\/related; boundary=/);

const downloaded = await run('drive_download', { fileId: 'doc1', path: join(workDir, 'out.docx') });
assert.equal(downloaded.path, join(workDir, 'out.docx'));
assert.equal(await readFile(join(workDir, 'out.docx'), 'utf8'), 'PK-xlsx-bytes');

// GA4 и Search Console
const gaProps = await run('ga4_properties', {});
assert.equal(gaProps.count, 1);
assert.equal(gaProps.accounts[0].properties[1].property, 'properties/222');

const report = await run('ga4_report', {
  propertyId: 'properties/111',
  metrics: ['activeUsers', 'sessions'],
  dimensions: ['date'],
  startDate: '2026-12-01',
  endDate: '2026-12-02',
  limit: 2,
  orderBy: 'activeUsers',
});
assert.equal(report.rowCount, 2);
assert.deepEqual(report.rows[0], ['20261201', '10', '20']);
const reportBody = JSON.parse(captured.filter((call) => call.url.includes(':runReport')).pop().body);
assert.deepEqual(reportBody.dateRanges, [{ startDate: '2026-12-01', endDate: '2026-12-02' }]);
assert.deepEqual(reportBody.metrics, [{ name: 'activeUsers' }, { name: 'sessions' }]);
assert.deepEqual(reportBody.orderBys, [{ metric: { metricName: 'activeUsers' }, desc: true }]);
assert.equal(reportBody.limit, '2');

const realtime = await run('ga4_report', { propertyId: '111', metrics: ['activeUsers'], realtime: true });
assert.equal(realtime.realtime, true);
assert.equal(realtime.rowCount, 1);
const realtimeBody = JSON.parse(captured.filter((call) => call.url.includes(':runRealtimeReport')).pop().body);
assert.equal(realtimeBody.dateRanges, undefined, 'в realtime-отчёте не должно быть dateRanges');

const sites = await run('gsc_sites', {});
assert.equal(sites.count, 2);
assert.equal(sites.sites[0].permissionLevel, 'siteOwner');

const gsc = await run('gsc_query', { siteUrl: 'sc-domain:example.org', rowLimit: 5 });
assert.equal(gsc.count, 2);
assert.equal(gsc.rows[0].clicks, 10);
assert.equal(gsc.rows[0].ctr, 0.1);
assert.deepEqual(gsc.dimensions, ['query']);
const gscCall = captured.filter((call) => call.url.includes('/searchAnalytics/query')).pop();
assert.match(decodeURIComponent(gscCall.url), /webmasters\/v3\/sites\/sc-domain:example\.org\/searchAnalytics\/query/);
const gscBody = JSON.parse(gscCall.body);
assert.equal(gscBody.rowLimit, 5);
assert.deepEqual(gscBody.dimensions, ['query']);
assert.match(gscBody.startDate, /^\d{4}-\d{2}-\d{2}$/);

for (const [name, value] of [
  ['ga4_properties', gaProps],
  ['ga4_report', report],
  ['gsc_sites', sites],
  ['gsc_query', gsc],
]) {
  assert.ok(!JSON.stringify(value).includes('undefined'), name + ': в результате есть undefined');
}

// Тексты отчётов читаются человеком.
const rendered = registered.get('gdoc_append').output.render({}, { chars: 5, title: 'Отчёт', url: 'u' });
assert.equal(rendered[0].type, 'text');
assert.match(rendered[0].text, /Дописано 5 символов/);

console.log('ok   api flow: 27 инструментов, адреса, параметры и разбор ответов');
process.exit(0);
