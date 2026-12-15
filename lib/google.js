/**
 * Обёртка над Google REST API: авторизованный запрос, разбор ошибок, таймаут.
 *
 * @module dsh-google-workspace/google
 */
const DOCS_BASE = 'https://docs.googleapis.com/v1/documents';
const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3';
const TASKS_BASE = 'https://tasks.googleapis.com/tasks/v1';
const PEOPLE_BASE = 'https://people.googleapis.com/v1';
const UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3/files';
const ANALYTICS_ADMIN_BASE = 'https://analyticsadmin.googleapis.com/v1beta';
const ANALYTICS_DATA_BASE = 'https://analyticsdata.googleapis.com/v1beta';
const SEARCH_CONSOLE_BASE = 'https://www.googleapis.com/webmasters/v3';

export const EXPORT_TYPES = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv',
  txt: 'text/plain',
};
const SHEETS_EXPORT = 'https://docs.google.com/spreadsheets/d';
const DOCS_EXPORT = 'https://docs.google.com/document/d';

export const DOC_MIME = 'application/vnd.google-apps.document';
export const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

/** Человеческое объяснение ответа Google вместо голого кода. */
function apiError(status, payload, action) {
  const detail =
    payload?.error?.message ?? payload?.error_description ?? (typeof payload?.raw === 'string' ? payload.raw : '');
  if (status === 401) {
    return new Error(
      'Google: токен доступа не принят (401). Вызовите gws_auth action=start и подтвердите доступ заново.',
    );
  }
  if (status === 403) {
    if (String(detail).match(/insufficient|scope/i)) {
      return new Error(
        'Google: у сохранённого доступа нет нужного разрешения (' +
          detail +
          '). Выполните gws_auth action=forget, затем gws_auth action=start и подтвердите новый набор прав.',
      );
    }
    return new Error(
      'Google: доступ запрещён (403) при ' +
        action +
        ': ' +
        (detail || 'нет прав на объект или не включён нужный API в Google Cloud') +
        '. Проверьте, что файл расшарен этому аккаунту и нужный API включён в Google Cloud.',
    );
  }
  if (status === 404) {
    return new Error(
      'Google: объект не найден (404) при ' + action + ': ' + (detail || 'файла нет или у аккаунта нет к нему доступа') +
        '. Найдите файл через gdrive_search (он же покажет, документ это или таблица) и используйте его id или ссылку.',
    );
  }
  return new Error('Google API ' + status + ' при ' + action + ': ' + (detail || 'без описания'));
}

/** AbortSignal с таймаутом, живущий вместе с родительским сигналом отмены. */
function withTimeout(signal, ms) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error('Google: запрос не уложился в ' + ms + ' мс. Повторите вызов или увеличьте timeoutMs в настройках плагина.')),
    ms,
  );
  timer.unref?.();
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    },
  };
}

/**
 * Клиент Google API для инструментов плагина.
 * @param cfg нормализованная конфигурация.
 * @param oauth менеджер OAuth (источник access-токена).
 */
export function createGoogle(cfg, oauth) {
  /** Авторизованный JSON-запрос; тело и ответ — JSON. */
  async function call(url, { method = 'GET', body, signal, action = 'запросе' } = {}) {
    const token = await oauth.accessToken(signal);
    const bound = withTimeout(signal, cfg.timeoutMs);
    try {
      const headers = { authorization: 'Bearer ' + token, accept: 'application/json' };
      const init = { method, headers, signal: bound.signal };
      if (body !== undefined) {
        headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      const response = await fetch(url, init);
      const raw = await response.text();
      let payload;
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch {
        payload = { raw };
      }
      if (!response.ok) throw apiError(response.status, payload, action);
      return payload;
    } finally {
      bound.done();
    }
  }

  /** Метаданные и тело документа. */
  function getDocument(documentId, signal) {
    return call(DOCS_BASE + '/' + encodeURIComponent(documentId) + '?fields=documentId,title,body', {
      signal,
      action: 'чтении документа',
    });
  }

  /** Пакетное изменение документа. */
  function batchUpdateDocument(documentId, requests, signal) {
    return call(DOCS_BASE + '/' + encodeURIComponent(documentId) + ':batchUpdate', {
      method: 'POST',
      body: { requests },
      signal,
      action: 'правке документа',
    });
  }

  /** Метаданные таблицы: заголовок и листы. */
  function getSpreadsheet(spreadsheetId, signal) {
    return call(
      SHEETS_BASE + '/' + encodeURIComponent(spreadsheetId) + '?fields=spreadsheetId,properties.title,sheets.properties',
      { signal, action: 'чтении таблицы' },
    );
  }

  /** Значения диапазона. */
  function getValues(spreadsheetId, range, renderOption, signal) {
    const suffix = range ? '/' + encodeURIComponent(range) : '';
    return call(
      SHEETS_BASE +
        '/' +
        encodeURIComponent(spreadsheetId) +
        '/values' +
        suffix +
        '?valueRenderOption=' +
        encodeURIComponent(renderOption),
      { signal, action: 'чтении значений' },
    );
  }

  /** Перезапись диапазона. */
  function updateValues(spreadsheetId, range, values, inputOption, signal) {
    return call(
      SHEETS_BASE +
        '/' +
        encodeURIComponent(spreadsheetId) +
        '/values/' +
        encodeURIComponent(range) +
        '?valueInputOption=' +
        encodeURIComponent(inputOption),
      { method: 'PUT', body: { range, majorDimension: 'ROWS', values }, signal, action: 'записи значений' },
    );
  }

  /** Добавление строк после последней заполненной. */
  function appendValues(spreadsheetId, range, values, inputOption, signal) {
    return call(
      SHEETS_BASE +
        '/' +
        encodeURIComponent(spreadsheetId) +
        '/values/' +
        encodeURIComponent(range) +
        ':append?valueInputOption=' +
        encodeURIComponent(inputOption) +
        '&insertDataOption=INSERT_ROWS',
      { method: 'POST', body: { range, majorDimension: 'ROWS', values }, signal, action: 'добавлении строк' },
    );
  }

  /** Создание таблицы. */
  function createSpreadsheet(title, sheetTitles, signal) {
    const body = { properties: { title } };
    if (Array.isArray(sheetTitles) && sheetTitles.length > 0) {
      body.sheets = sheetTitles.map((sheetTitle) => ({ properties: { title: sheetTitle } }));
    }
    return call(SHEETS_BASE, { method: 'POST', body, signal, action: 'создании таблицы' });
  }

  /** Поиск файлов Drive по имени и типу. */
  function searchFiles(query, limit, signal) {
    const params = new URLSearchParams({
      q: query,
      pageSize: String(limit),
      orderBy: 'modifiedTime desc',
      fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    });
    return call(DRIVE_BASE + '/files?' + params.toString(), { signal, action: 'поиске файлов' });
  }

  /** Создание файла в Drive. */
  function createFile(name, mimeType, signal) {
    return call(DRIVE_BASE + '/files?fields=id,name,webViewLink', {
      method: 'POST',
      body: { name, mimeType },
      signal,
      action: 'создании файла',
    });
  }

  /** Поиск писем по запросу Gmail. */
  function searchMessages(query, limit, signal) {
    const params = new URLSearchParams({ q: query, maxResults: String(limit) });
    return call(GMAIL_BASE + '/messages?' + params.toString(), { signal, action: 'поиске писем' });
  }

  /** Письмо целиком (full) или только заголовки (metadata). */
  function getMessage(id, format, signal) {
    return call(
      GMAIL_BASE + '/messages/' + encodeURIComponent(id) + '?format=' + encodeURIComponent(format),
      { signal, action: 'чтении письма' },
    );
  }

  /** Список ярлыков аккаунта. */
  function listLabels(signal) {
    return call(GMAIL_BASE + '/labels', { signal, action: 'списке ярлыков' });
  }

  /** Отправка письма (RFC 2822 в base64url). */
  function sendMessage(raw, signal) {
    return call(GMAIL_BASE + '/messages/send', {
      method: 'POST',
      body: { raw },
      signal,
      action: 'отправке письма',
    });
  }

  /** Список событий календаря. */
  function listEvents(calendarId, params, signal) {
    const query = new URLSearchParams(params).toString();
    return call(
      CALENDAR_BASE + '/calendars/' + encodeURIComponent(calendarId) + '/events?' + query,
      { signal, action: 'чтении календаря' },
    );
  }

  /** Создание события. */
  function createEvent(calendarId, body, signal) {
    return call(CALENDAR_BASE + '/calendars/' + encodeURIComponent(calendarId) + '/events', {
      method: 'POST',
      body,
      signal,
      action: 'создании события',
    });
  }

  /** Списки задач аккаунта. */
  function listTaskLists(signal) {
    return call(TASKS_BASE + '/users/@me/lists?maxResults=100', { signal, action: 'списке задач' });
  }

  /** Задачи одного списка. */
  function listTasks(listId, params, signal) {
    const query = new URLSearchParams(params).toString();
    return call(TASKS_BASE + '/lists/' + encodeURIComponent(listId) + '/tasks?' + query, {
      signal,
      action: 'чтении задач',
    });
  }

  /** Новая задача в списке. */
  function createTask(listId, body, signal) {
    return call(TASKS_BASE + '/lists/' + encodeURIComponent(listId) + '/tasks', {
      method: 'POST',
      body,
      signal,
      action: 'создании задачи',
    });
  }

  /** Закрытие задачи. */
  function completeTask(listId, taskId, signal) {
    return call(
      TASKS_BASE + '/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId),
      { method: 'PATCH', body: { status: 'completed' }, signal, action: 'закрытии задачи' },
    );
  }

  /** Поиск контактов по имени или адресу. */
  function searchContacts(query, signal) {
    const params = new URLSearchParams({
      query,
      readMask: 'names,emailAddresses,phoneNumbers',
      pageSize: '10',
    });
    return call(PEOPLE_BASE + '/people:searchContacts?' + params.toString(), {
      signal,
      action: 'поиске контактов',
    });
  }

  /** Двоичный запрос к Google API: скачивание файла или экспорт. */
  async function download(url, signal) {
    const token = await oauth.accessToken(signal);
    const bound = withTimeout(signal, cfg.timeoutMs);
    try {
      const response = await fetch(url, {
        headers: { authorization: 'Bearer ' + token },
        signal: bound.signal,
      });
      if (!response.ok) {
        const text = await response.text();
        let payload;
        try {
          payload = JSON.parse(text);
        } catch {
          payload = { raw: text };
        }
        throw apiError(response.status, payload, 'скачивании файла');
      }
      const array = await response.arrayBuffer();
      return {
        data: Buffer.from(array),
        mimeType: response.headers.get('content-type') ?? 'application/octet-stream',
      };
    } finally {
      bound.done();
    }
  }

  /** Загрузка файла в Drive (multipart: метаданные + содержимое). */
  async function upload(meta, data, signal) {
    const token = await oauth.accessToken(signal);
    const boundary = '==dshgw' + Math.random().toString(16).slice(2);
    const head = Buffer.from(
      '--' +
        boundary +
        '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        JSON.stringify(meta) +
        '\r\n--' +
        boundary +
        '\r\nContent-Type: ' +
        meta.mimeType +
        '\r\n\r\n',
    );
    const tail = Buffer.from('\r\n--' + boundary + '--');
    const body = Buffer.concat([head, data, tail]);
    const bound = withTimeout(signal, cfg.timeoutMs);
    try {
      const response = await fetch(UPLOAD_BASE + '?uploadType=multipart&fields=id,name,webViewLink', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + token,
          'content-type': 'multipart/related; boundary=' + boundary,
        },
        body,
        signal: bound.signal,
      });
      const text = await response.text();
      let payload;
      try {
        payload = text ? JSON.parse(text) : {};
      } catch {
        payload = { raw: text };
      }
      if (!response.ok) throw apiError(response.status, payload, 'загрузке файла');
      return payload;
    } finally {
      bound.done();
    }
  }

  /** GA4: аккаунты и их свойства (Analytics Admin API). */
  function listAccountSummaries(signal) {
    return call(ANALYTICS_ADMIN_BASE + '/accountSummaries?pageSize=200', {
      signal,
      action: 'чтении списка GA4-аккаунтов',
    });
  }

  /** GA4: отчёт runReport для свойства. */
  function runGa4Report(propertyId, body, signal) {
    const id = String(propertyId).replace(/^properties\//, '');
    return call(ANALYTICS_DATA_BASE + '/properties/' + encodeURIComponent(id) + ':runReport', {
      method: 'POST',
      body,
      signal,
      action: 'запросе отчёта GA4',
    });
  }

  /** GA4: отчёт в реальном времени. */
  function runGa4RealtimeReport(propertyId, body, signal) {
    const id = String(propertyId).replace(/^properties\//, '');
    return call(ANALYTICS_DATA_BASE + '/properties/' + encodeURIComponent(id) + ':runRealtimeReport', {
      method: 'POST',
      body,
      signal,
      action: 'запросе отчёта GA4 в реальном времени',
    });
  }

  /** Search Console: список подтверждённых сайтов. */
  function listSearchConsoleSites(signal) {
    return call(SEARCH_CONSOLE_BASE + '/sites', { signal, action: 'чтении списка сайтов Search Console' });
  }

  /** Search Console: запрос аналитики поиска по сайту. */
  function searchConsoleQuery(siteUrl, body, signal) {
    return call(
      SEARCH_CONSOLE_BASE + '/sites/' + encodeURIComponent(siteUrl) + '/searchAnalytics/query',
      { method: 'POST', body, signal, action: 'запросе аналитики Search Console' },
    );
  }

  /** Метаданные файла Drive (mimeType нужен, чтобы выбрать media или export). */
  function getFileMeta(fileId, signal) {
    return call(DRIVE_BASE + '/files/' + encodeURIComponent(fileId) + '?fields=id,name,mimeType,size', {
      signal,
      action: 'чтении метаданных файла',
    });
  }

  return {
    searchMessages,
    getMessage,
    listLabels,
    sendMessage,
    listEvents,
    createEvent,
    listTaskLists,
    listTasks,
    createTask,
    completeTask,
    searchContacts,
    download,
    upload,
    getFileMeta,
    listAccountSummaries,
    runGa4Report,
    runGa4RealtimeReport,
    listSearchConsoleSites,
    searchConsoleQuery,
    getDocument,
    batchUpdateDocument,
    getSpreadsheet,
    getValues,
    updateValues,
    appendValues,
    createSpreadsheet,
    searchFiles,
    createFile,
  };
}

export const documentUrl = (documentId) => DOCS_EXPORT + '/' + documentId + '/edit';
export const spreadsheetUrl = (spreadsheetId) => SHEETS_EXPORT + '/' + spreadsheetId + '/edit';
