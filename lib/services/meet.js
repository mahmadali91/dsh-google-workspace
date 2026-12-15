/**
 * Инструменты Google Meet: создание пространства встречи и отчёт по конференциям.
 *
 * @module dsh-google-workspace/tools/meet
 */
import { anyObject, objectSchema, text, stringArg, requiredString } from '../helpers.js';

const MEET = 'https://meet.googleapis.com/v2';

/** Имя ресурса Meet: добавляет префикс, если передали короткий id. */
function resourceName(value, prefix) {
  const raw = requiredString({ value }, 'value', 'имя ресурса из ответа Meet');
  return raw.startsWith(prefix + '/') ? raw : prefix + '/' + raw;
}

/** Читает все страницы списка (не больше 10 страниц). */
async function listAll(google, url, key, signal) {
  const out = [];
  let pageToken;
  for (let page = 0; page < 10; page += 1) {
    const joiner = url.includes('?') ? '&' : '?';
    const payload = await google.call(url + (pageToken ? joiner + 'pageToken=' + encodeURIComponent(pageToken) : ''), { signal, action: 'чтении списка Meet' });
    if (Array.isArray(payload[key])) out.push(...payload[key]);
    pageToken = payload.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

/** Собирает определения инструментов Google Meet. */
export function buildMeetTools({ google }) {
  return [
    {
      name: 'gmeet_create_space',
      description: 'Создаёт новое пространство Google Meet и возвращает ссылку для подключения (meetingUri) и код встречи. Нужен аккаунт, у которого включён Meet API.',
      parameters: objectSchema({}),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Пространство Meet создано: ' + value.meetingUri, 'Код встречи: ' + value.meetingCode, 'Имя ресурса: ' + value.name]),
      },
      async execute(_args, exec) {
        const created = await google.call(MEET + '/spaces', { method: 'POST', body: {}, signal: exec?.signal, action: 'создании пространства Meet' });
        return { name: created.name, meetingUri: created.meetingUri ?? '', meetingCode: created.meetingCode ?? '' };
      },
    },
    {
      name: 'gmeet_records',
      description:
        'Показывает записи конференций Google Meet за последние 30 дней (имя, код встречи, время начала и конца). Если передать conferenceRecord — имя записи conferenceRecords/… из списка, вернёт участников с продолжительностью участия (participantSessions). Нужен аккаунт Google Workspace и доступ meetings.space.readonly.',
      parameters: objectSchema({
        conferenceRecord: { type: 'string', description: 'Имя записи conferenceRecords/… из списка; если указано — вернуть участников этой конференции.' },
        limit: { type: 'integer', description: 'Сколько записей вернуть в списке, 1-100 (по умолчанию 25).' },
        pageToken: { type: 'string', description: 'Токен продолжения списка записей.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.conferenceRecord) {
            if (value.count === 0) return text(['Участников в этой конференции нет.']);
            return text([
              'Конференция ' + value.conferenceRecord + ' — участников: ' + value.count,
              ...value.participants.map((person) => '- ' + (person.displayName || person.email || '(аноним)') + (person.email ? ' <' + person.email + '>' : '') + ' — ' + person.durationSeconds + ' с, сессий ' + person.sessions + ' (' + (person.earliestStartTime || '') + ' — ' + (person.latestEndTime || '') + ')'),
            ]);
          }
          if (value.count === 0) return text(['Записей конференций нет.']);
          return text([
            'Записи конференций (' + value.count + '):',
            ...value.records.map((record) => '- ' + record.name + ' — код ' + record.meetingCode + ' — ' + record.startTime + ' — ' + (record.endTime || 'идёт') + (record.space ? ' — ' + record.space : '')),
            value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '',
            'Чтобы узнать участников, передайте conferenceRecord из списка.',
          ]);
        },
      },
      async execute(args, exec) {
        const recordArg = stringArg(args, 'conferenceRecord');
        if (recordArg !== undefined) {
          const record = recordArg.startsWith('conferenceRecords/') ? recordArg : 'conferenceRecords/' + recordArg;
          const participants = await listAll(google, MEET + '/' + record + '/participants?pageSize=100', 'participants', exec?.signal);
          const out = [];
          for (const participant of participants) {
            const sessions = await listAll(google, MEET + '/' + participant.name + '/participantSessions?pageSize=100', 'participantSessions', exec?.signal);
            let durationMs = 0;
            for (const session of sessions) {
              const start = new Date(session.startTime ?? '').getTime();
              const end = new Date(session.endTime ?? session.startTime ?? '').getTime();
              if (Number.isFinite(start) && Number.isFinite(end) && end > start) durationMs += end - start;
            }
            out.push({
              name: participant.name,
              displayName: participant.signedinUser?.displayName ?? participant.anonymousUser?.displayName ?? '',
              email: participant.signedinUser?.email ?? '',
              earliestStartTime: participant.earliestStartTime ?? '',
              latestEndTime: participant.latestEndTime ?? '',
              sessions: sessions.length,
              durationSeconds: Math.round(durationMs / 1000),
            });
          }
          return { conferenceRecord: record, count: out.length, participants: out };
        }
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 25;
        const params = new URLSearchParams({ pageSize: String(limit) });
        const pageToken = stringArg(args, 'pageToken');
        if (pageToken !== undefined) params.set('pageToken', pageToken);
        const payload = await google.call(MEET + '/conferenceRecords?' + params.toString(), { signal: exec?.signal, action: 'чтении записей конференций' });
        const records = (Array.isArray(payload.conferenceRecords) ? payload.conferenceRecords : []).map((record) => ({
          name: record.name,
          space: record.space ?? '',
          meetingCode: record.meetingCode ?? '',
          startTime: record.startTime ?? '',
          endTime: record.endTime ?? '',
          expireTime: record.expireTime ?? '',
        }));
        const result = { count: records.length, records };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
  ];
}
