/**
 * Инструменты Google Календаря: календари, события, участники, повторяемость,
 * напоминания, ссылка Meet, изменение, удаление и занятость.
 *
 * @module dsh-google-workspace/tools/calendar
 */
import {
  anyObject,
  objectSchema,
  text,
  stringArg,
  requiredString,
  stringList,
  hostTimeZone,
  toRfc3339,
  defaultEventEnd,
} from '../helpers.js';

const CALENDAR = 'https://www.googleapis.com/calendar/v3';

/** Представление события для ответа инструмента. */
function eventView(event, calendarId) {
  const view = {
    id: event.id,
    summary: typeof event.summary === 'string' ? event.summary : '(без названия)',
    start: event.start?.dateTime ?? event.start?.date ?? '',
    end: event.end?.dateTime ?? event.end?.date ?? '',
    location: typeof event.location === 'string' ? event.location : '',
    htmlLink: typeof event.htmlLink === 'string' ? event.htmlLink : '',
    status: typeof event.status === 'string' ? event.status : '',
    recurringEventId: typeof event.recurringEventId === 'string' ? event.recurringEventId : '',
    hangoutLink: typeof event.hangoutLink === 'string' ? event.hangoutLink : '',
    attendees: (Array.isArray(event.attendees) ? event.attendees : []).map((person) => ({
      email: person.email,
      displayName: person.displayName,
      responseStatus: person.responseStatus,
      organizer: person.organizer === true,
      self: person.self === true,
    })),
  };
  if (calendarId !== undefined && calendarId !== 'primary') view.calendarId = calendarId;
  return view;
}

/** Напоминания из аргументов инструмента в формат Calendar API. */
function remindersBody(input) {
  if (!Array.isArray(input)) throw new Error('Параметр reminders должен быть массивом вида [{method:"popup", minutes:10}].');
  const overrides = input.map((item) => {
    const method = item?.method === 'email' ? 'email' : 'popup';
    const minutes = Number(item?.minutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 40320) throw new Error('minutes в reminders — целое число минут от 0 до 40320.');
    return { method, minutes };
  });
  if (overrides.length === 0) return { useDefault: true };
  return { useDefault: false, overrides };
}

/** Участники из массива адресов. */
function attendeesFromEmails(emails) {
  return emails.map((email) => ({ email }));
}

/** Собирает определения инструментов Календаря. */
export function buildCalendarTools({ google }) {
  const definitions = [
    {
      name: 'calendar_list',
      description: 'Показывает календари Google, к которым у аккаунта есть доступ: id, название, часовой пояс, роль и основной это календарь или нет. id пригодится для calendar_events, calendar_create_event и calendar_update.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => text([
          'Календари (' + value.count + '):',
          ...value.calendars.map((calendar) => '- ' + calendar.summary + (calendar.primary ? ' (основной)' : '') + ' — ' + calendar.id + (calendar.accessRole ? ', ' + calendar.accessRole : '')),
        ]),
      },
      async execute(_args, exec) {
        const payload = await google.call(CALENDAR + '/users/me/calendarList?minAccessRole=reader&maxResults=250', {
          signal: exec?.signal,
          action: 'списке календарей',
        });
        const calendars = (Array.isArray(payload.items) ? payload.items : []).map((item) => ({
          id: item.id,
          summary: typeof item.summaryOverride === 'string' ? item.summaryOverride : typeof item.summary === 'string' ? item.summary : item.id,
          timeZone: item.timeZone,
          accessRole: item.accessRole,
          primary: item.primary === true,
          hidden: item.hidden === true,
        }));
        return { count: calendars.length, calendars };
      },
    },
    {
      name: 'calendar_events',
      description:
        'Показывает события Google Календаря за период или по текстовому запросу. Без периода — ближайшие 7 дней. calendarId по умолчанию основной календарь; укажите id из calendar_list или «all», чтобы собрать события всех календарей. Возвращает участников, ссылку Meet и токен продолжения.',
      parameters: objectSchema({
        from: { type: 'string', description: 'Начало периода, ISO (2026-12-05T00:00:00+03:00) или дата 2026-12-05; по умолчанию сейчас.' },
        to: { type: 'string', description: 'Конец периода; по умолчанию через 7 дней.' },
        query: { type: 'string', description: 'Поиск по названию или месту события.' },
        limit: { type: 'integer', description: 'Сколько событий вернуть, 1-250 (по умолчанию 25).' },
        calendarId: { type: 'string', description: 'Id календаря из calendar_list, «primary» (по умолчанию) или «all».' },
        pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken (для одного календаря).' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Событий за период нет.']);
          const lines = ['События (' + value.count + '):'];
          for (const event of value.events) {
            const attendees = event.attendees?.length ? ' — участников: ' + event.attendees.map((person) => person.email).join(', ') : '';
            lines.push(
              '- ' +
                (event.start ?? '') +
                ' — ' +
                event.summary +
                (event.location ? ' (' + event.location + ')' : '') +
                (event.calendarId ? ' [' + event.calendarId + ']' : '') +
                attendees +
                (event.hangoutLink ? ' — Meet: ' + event.hangoutLink : '') +
                ' — ' + event.id,
            );
          }
          if (value.nextPageToken) lines.push('Продолжение: pageToken=' + value.nextPageToken);
          return text(lines);
        },
      },
      async execute(args, exec) {
        const from = stringArg(args, 'from') ?? new Date().toISOString();
        const to = stringArg(args, 'to') ?? new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 250) : 25;
        const calendarId = stringArg(args, 'calendarId') ?? 'primary';
        const query = stringArg(args, 'query');
        const makeParams = (pageToken) => {
          const params = {
            timeMin: toRfc3339(from),
            timeMax: toRfc3339(to),
            singleEvents: 'true',
            orderBy: 'startTime',
            maxResults: String(limit),
          };
          if (query !== undefined) params.q = query;
          if (pageToken !== undefined) params.pageToken = pageToken;
          return params;
        };
        if (calendarId === 'all') {
          const listed = await google.call(CALENDAR + '/users/me/calendarList?minAccessRole=reader&maxResults=250', {
            signal: exec?.signal,
            action: 'списке календарей',
          });
          const calendars = (Array.isArray(listed.items) ? listed.items : []).filter((item) => item.accessRole !== 'freeBusyReader');
          const events = [];
          for (const calendar of calendars) {
            const payload = await google.listEvents(calendar.id, makeParams(undefined), exec?.signal);
            for (const item of Array.isArray(payload.items) ? payload.items : []) events.push(eventView(item, calendar.id === 'primary' ? 'primary' : calendar.id));
          }
          events.sort((a, b) => String(a.start).localeCompare(String(b.start)));
          return { count: Math.min(events.length, limit), events: events.slice(0, limit), total: events.length, calendarId: 'all' };
        }
        const payload = await google.listEvents(calendarId, makeParams(stringArg(args, 'pageToken')), exec?.signal);
        const events = (Array.isArray(payload.items) ? payload.items : []).map((event) => eventView(event, calendarId));
        const result = { count: events.length, events, calendarId };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
    {
      name: 'calendar_create_event',
      description:
        'Создаёт событие в Google Календаре. Время — ISO с часовым поясом или дата для всего дня. Можно сразу пригласить участников (attendees), задать повторяемость (recurrence, например ["RRULE:FREQ=WEEKLY;BYDAY=MO"]), напоминания и ссылку Google Meet (addMeetLink). Участникам уходят приглашения, если sendUpdates не none.',
      parameters: objectSchema(
        {
          summary: { type: 'string', description: 'Название события.' },
          start: { type: 'string', description: 'Начало: 2026-12-06T15:00:00+03:00 или 2026-12-06 для всего дня.' },
          end: { type: 'string', description: 'Конец в том же формате; по умолчанию начало +1 час или +1 день.' },
          description: { type: 'string', description: 'Описание, необязательно.' },
          location: { type: 'string', description: 'Место, необязательно.' },
          calendarId: { type: 'string', description: 'Id календаря из calendar_list; по умолчанию primary.' },
          attendees: { type: 'array', items: { type: 'string' }, description: 'Email участников, например ["anna@example.com"].' },
          recurrence: { type: 'array', items: { type: 'string' }, description: 'Правила повторения в формате RRULE, например ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10"].' },
          reminders: { type: 'array', items: { type: 'object', properties: { method: { type: 'string', enum: ['popup', 'email'] }, minutes: { type: 'integer' } }, required: ['minutes'], additionalProperties: true }, description: 'Напоминания, например [{method:"popup", minutes:10}].' },
          addMeetLink: { type: 'boolean', description: 'true — создать ссылку Google Meet и добавить её в событие.' },
          sendUpdates: { type: 'string', enum: ['all', 'externalOnly', 'none'], description: 'Кого уведомлять об изменении. По умолчанию all, если есть участники, иначе без уведомлений.' },
        },
        ['summary', 'start'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Создано событие «' + value.summary + '» на ' + value.start + ' (id ' + value.id + ').', value.hangoutLink ? 'Google Meet: ' + value.hangoutLink : '', value.url ?? '']),
      },
      async execute(args, exec) {
        const summary = requiredString(args, 'summary', 'название события');
        const startRaw = requiredString(args, 'start', 'начало события');
        const allDay = !startRaw.includes('T');
        const endRaw = stringArg(args, 'end') ?? defaultEventEnd(startRaw, allDay);
        const calendarId = stringArg(args, 'calendarId') ?? 'primary';
        const body = {
          summary,
          start: allDay ? { date: startRaw } : { dateTime: startRaw, timeZone: hostTimeZone() },
          end: allDay ? { date: endRaw } : { dateTime: endRaw, timeZone: hostTimeZone() },
        };
        const description = stringArg(args, 'description');
        const location = stringArg(args, 'location');
        if (description !== undefined) body.description = description;
        if (location !== undefined) body.location = location;
        const attendees = stringList(args.attendees, false);
        if (attendees.length > 0) body.attendees = attendeesFromEmails(attendees);
        if (Array.isArray(args.recurrence)) body.recurrence = args.recurrence.filter((rule) => typeof rule === 'string' && rule.trim() !== '');
        if (args.reminders !== undefined) body.reminders = remindersBody(args.reminders);
        if (args.addMeetLink === true) {
          body.conferenceData = { createRequest: { requestId: 'dsh-gw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
        }
        const params = new URLSearchParams();
        if (args.addMeetLink === true) params.set('conferenceDataVersion', '1');
        const sendUpdates = stringArg(args, 'sendUpdates') ?? (attendees.length > 0 ? 'all' : undefined);
        if (sendUpdates !== undefined) params.set('sendUpdates', sendUpdates);
        const query = params.toString();
        const created = await google.call(CALENDAR + '/calendars/' + encodeURIComponent(calendarId) + '/events' + (query ? '?' + query : ''), {
          method: 'POST',
          body,
          signal: exec?.signal,
          action: 'создании события',
        });
        const meetLink = created.hangoutLink ?? created.conferenceData?.entryPoints?.find((point) => point.entryPointType === 'video')?.uri;
        return { id: created.id, summary, start: startRaw, end: endRaw, calendarId, url: created.htmlLink ?? '', hangoutLink: meetLink ?? '', attendees: attendees.length };
      },
    },
    {
      name: 'calendar_update',
      description:
        'Изменяет событие Google Календаря: переносит время, меняет название, описание, место, участников, напоминания, повторяемость или ответ пользователя на приглашение (response). Меняет только переданные поля; остальные остаются как были.',
      parameters: objectSchema(
        {
          eventId: { type: 'string', description: 'Id события из calendar_events.' },
          calendarId: { type: 'string', description: 'Id календаря из calendar_list; по умолчанию primary.' },
          summary: { type: 'string', description: 'Новое название события.' },
          start: { type: 'string', description: 'Новое начало: ISO с поясом или дата для всего дня.' },
          end: { type: 'string', description: 'Новый конец; если меняется только start, длительность сохранится.' },
          description: { type: 'string', description: 'Новое описание.' },
          location: { type: 'string', description: 'Новое место.' },
          attendees: { type: 'array', items: { type: 'string' }, description: 'Полный новый список email участников (заменяет текущий).' },
          addAttendees: { type: 'array', items: { type: 'string' }, description: 'Email участников, которых нужно добавить.' },
          removeAttendees: { type: 'array', items: { type: 'string' }, description: 'Email участников, которых нужно убрать.' },
          response: { type: 'string', enum: ['accepted', 'declined', 'tentative'], description: 'Ваш ответ на приглашение: accepted, declined или tentative.' },
          recurrence: { type: 'array', items: { type: 'string' }, description: 'Новые правила RRULE; пустой массив убирает повторяемость.' },
          reminders: { type: 'array', items: { type: 'object', properties: { method: { type: 'string', enum: ['popup', 'email'] }, minutes: { type: 'integer' } }, required: ['minutes'], additionalProperties: true }, description: 'Новые напоминания; [{method:"popup", minutes:10}].' },
          sendUpdates: { type: 'string', enum: ['all', 'externalOnly', 'none'], description: 'Кого уведомлять об изменении. По умолчанию all, если затронуты участники, иначе none.' },
        },
        ['eventId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Событие «' + value.summary + '» изменено: ' + value.start + ' (id ' + value.id + ').', value.updatedFields?.length ? 'Поля: ' + value.updatedFields.join(', ') : '', value.url ?? '']),
      },
      async execute(args, exec) {
        const eventId = requiredString(args, 'eventId', 'id события из calendar_events');
        const calendarId = stringArg(args, 'calendarId') ?? 'primary';
        const base = CALENDAR + '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId);
        const current = await google.call(base, { signal: exec?.signal, action: 'чтении события' });
        const body = {};
        const updatedFields = [];
        const summary = stringArg(args, 'summary');
        if (summary !== undefined) { body.summary = summary; updatedFields.push('summary'); }
        const description = stringArg(args, 'description');
        if (description !== undefined) { body.description = description; updatedFields.push('description'); }
        const location = stringArg(args, 'location');
        if (location !== undefined) { body.location = location; updatedFields.push('location'); }
        const startRaw = stringArg(args, 'start');
        const endRaw = stringArg(args, 'end');
        if (startRaw !== undefined || endRaw !== undefined) {
          const existingAllDay = typeof current.start?.date === 'string' && !current.start?.dateTime;
          const nextStart = startRaw ?? current.start?.dateTime ?? current.start?.date ?? '';
          const nextAllDay = startRaw !== undefined ? !startRaw.includes('T') : existingAllDay;
          let nextEnd = endRaw;
          if (nextEnd === undefined) {
            if (nextAllDay) {
              let days = 1;
              if (existingAllDay) {
                const oldStart = new Date((current.start?.date ?? nextStart) + 'T00:00:00');
                const oldEnd = new Date((current.end?.date ?? current.end?.dateTime ?? nextStart) + 'T00:00:00');
                days = Math.max(1, Math.round((oldEnd - oldStart) / 86400000));
              }
              const date = new Date(nextStart + 'T00:00:00');
              date.setDate(date.getDate() + days);
              const pad = (value) => String(value).padStart(2, '0');
              nextEnd = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
            } else {
              let duration = 3600000;
              if (!existingAllDay) {
                const oldStart = new Date(current.start?.dateTime ?? nextStart).getTime();
                const oldEnd = new Date(current.end?.dateTime ?? current.end?.date ?? nextStart).getTime();
                if (Number.isFinite(oldEnd - oldStart) && oldEnd > oldStart) duration = oldEnd - oldStart;
              }
              const startDate = new Date(nextStart);
              nextEnd = Number.isNaN(startDate.getTime()) ? defaultEventEnd(nextStart, false) : new Date(startDate.getTime() + duration).toISOString();
            }
          }
          const allDay = nextAllDay;
          body.start = allDay ? { date: nextStart } : { dateTime: nextStart, timeZone: current.start?.timeZone ?? hostTimeZone() };
          body.end = allDay ? { date: nextEnd } : { dateTime: nextEnd, timeZone: current.end?.timeZone ?? hostTimeZone() };
          updatedFields.push('start', 'end');
        }
        if (Array.isArray(args.attendees)) {
          body.attendees = attendeesFromEmails(stringList(args.attendees, false));
          updatedFields.push('attendees');
        } else if (Array.isArray(args.addAttendees) || Array.isArray(args.removeAttendees)) {
          let list = Array.isArray(current.attendees) ? current.attendees.map((person) => ({ ...person })) : [];
          for (const email of stringList(args.removeAttendees, false)) list = list.filter((person) => String(person.email).toLowerCase() !== email.toLowerCase());
          for (const email of stringList(args.addAttendees, false)) {
            if (!list.some((person) => String(person.email).toLowerCase() === email.toLowerCase())) list.push({ email });
          }
          body.attendees = list;
          updatedFields.push('attendees');
        }
        const response = stringArg(args, 'response');
        if (response !== undefined) {
          const list = (Array.isArray(body.attendees) ? body.attendees : Array.isArray(current.attendees) ? current.attendees.map((person) => ({ ...person })) : []).map((person) => ({ ...person }));
          const selfIndex = list.findIndex((person) => person.self === true);
          if (selfIndex === -1) throw new Error('В событии нет вашего приглашения (attendee с self=true) — отвечать на него нельзя.');
          list[selfIndex].responseStatus = response;
          body.attendees = list;
          updatedFields.push('attendees');
        }
        if (Array.isArray(args.recurrence)) { body.recurrence = args.recurrence.filter((rule) => typeof rule === 'string' && rule.trim() !== ''); updatedFields.push('recurrence'); }
        if (args.reminders !== undefined) { body.reminders = remindersBody(args.reminders); updatedFields.push('reminders'); }
        if (updatedFields.length === 0) throw new Error('Не передано ни одного поля для изменения: укажите summary, start, end, description, location, участников, recurrence, reminders или response.');
        const params = new URLSearchParams();
        const sendUpdates = stringArg(args, 'sendUpdates') ?? (updatedFields.includes('attendees') ? 'all' : 'none');
        params.set('sendUpdates', sendUpdates);
        const updated = await google.call(base + '?' + params.toString(), { method: 'PATCH', body, signal: exec?.signal, action: 'изменении события' });
        return {
          id: eventId,
          calendarId,
          summary: typeof updated.summary === 'string' ? updated.summary : (summary ?? current.summary ?? ''),
          start: updated.start?.dateTime ?? updated.start?.date ?? startRaw ?? current.start?.dateTime ?? current.start?.date ?? '',
          end: updated.end?.dateTime ?? updated.end?.date ?? '',
          updatedFields,
          url: updated.htmlLink ?? current.htmlLink ?? '',
        };
      },
    },
    {
      name: 'calendar_delete',
      description: 'Удаляет событие Google Календаря по eventId. Отправляет уведомления участникам, если sendUpdates не none. Удаление события из календаря необратимо.',
      parameters: objectSchema(
        {
          eventId: { type: 'string', description: 'Id события из calendar_events.' },
          calendarId: { type: 'string', description: 'Id календаря из calendar_list; по умолчанию primary.' },
          sendUpdates: { type: 'string', enum: ['all', 'externalOnly', 'none'], description: 'Кого уведомлять об отмене (по умолчанию all).' },
        },
        ['eventId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Событие ' + value.eventId + ' удалено.']),
      },
      async execute(args, exec) {
        const eventId = requiredString(args, 'eventId', 'id события');
        const calendarId = stringArg(args, 'calendarId') ?? 'primary';
        const sendUpdates = stringArg(args, 'sendUpdates') ?? 'all';
        await google.call(
          CALENDAR + '/calendars/' + encodeURIComponent(calendarId) + '/events/' + encodeURIComponent(eventId) + '?sendUpdates=' + encodeURIComponent(sendUpdates),
          { method: 'DELETE', signal: exec?.signal, action: 'удалении события' },
        );
        return { eventId, calendarId, deleted: true };
      },
    },
    {
      name: 'calendar_freebusy',
      description:
        'Показывает занятость в календарях за период: для каждого календаря или email возвращает интервалы busy. Нужен, чтобы найти свободное время для встречи; по интервалам модель подбирает слот.',
      parameters: objectSchema({
        calendars: { type: 'array', items: { type: 'string' }, description: 'Email или id календарей, например ["me@example.com","anna@example.com"]; по умолчанию ["primary"].' },
        from: { type: 'string', description: 'Начало периода, ISO или дата; по умолчанию сейчас.' },
        to: { type: 'string', description: 'Конец периода; по умолчанию через 7 дней.' },
        timeZone: { type: 'string', description: 'Часовой пояс расчёта, например Europe/Moscow; по умолчанию часовой пояс компьютера.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = ['Занятость с ' + value.from + ' по ' + value.to + ':'];
          for (const calendar of value.calendars) {
            lines.push('- ' + calendar.id + (calendar.busy.length === 0 ? ': свободно' : ': занято ' + calendar.busy.length + ' интервалов'));
            for (const slot of calendar.busy) lines.push('    ' + slot.start + ' — ' + slot.end);
            for (const error of calendar.errors) lines.push('    ошибка: ' + (error.reason ?? '') + (error.message ? ' — ' + error.message : ''));
          }
          return text(lines);
        },
      },
      async execute(args, exec) {
        const ids = stringList(args.calendars, false);
        const items = (ids.length > 0 ? ids : ['primary']).map((id) => ({ id }));
        const from = toRfc3339(stringArg(args, 'from') ?? new Date().toISOString());
        const to = toRfc3339(stringArg(args, 'to') ?? new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString());
        const timeZone = stringArg(args, 'timeZone') ?? hostTimeZone();
        const payload = await google.call(CALENDAR + '/freeBusy', {
          method: 'POST',
          body: { timeMin: from, timeMax: to, timeZone, items },
          signal: exec?.signal,
          action: 'запросе занятости',
        });
        const calendars = items.map((item) => {
          const entry = payload?.calendars?.[item.id] ?? {};
          return {
            id: item.id,
            busy: (Array.isArray(entry.busy) ? entry.busy : []).map((slot) => ({ start: slot.start, end: slot.end })),
            errors: (Array.isArray(entry.errors) ? entry.errors : []).map((error) => ({ reason: error.reason, message: error.message })),
          };
        });
        return { from, to, timeZone, calendars };
      },
    },
  ];
  return definitions;
}
