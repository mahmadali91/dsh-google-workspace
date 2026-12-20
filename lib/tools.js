/**
 * Определения инструментов, которые плагин отдаёт модели: вход и сборка
 * наборов по сервисам.
 *
 * @module dsh-google-workspace/tools
 */
import { anyObject, objectSchema, text, requiredString } from './helpers.js';
import { buildGmailTools } from './services/gmail.js';
import { buildCalendarTools } from './services/calendar.js';
import { buildTasksTools } from './services/tasks.js';
import { buildDriveTools } from './services/drive.js';
import { buildSheetsTools } from './services/sheets.js';
import { buildDocsTools } from './services/docs.js';
import { buildSlidesTools } from './services/slides.js';
import { buildFormsTools } from './services/forms.js';
import { buildChatTools } from './services/chat.js';
import { buildMeetTools } from './services/meet.js';
import { buildContactsTools } from './services/contacts.js';
import { buildAnalyticsTools } from './services/analytics.js';
import { buildGeminiTools } from './services/gemini.js';

export {
  anyObject,
  scalar,
  matrix,
  objectSchema,
  text,
  stringArg,
  requiredString,
  stringList,
  fileIdOf,
  requiredFileId,
  FILE_ID_DESCRIPTION,
  normalizeValues,
  toRange,
  tabList,
  renderOption,
  inputOption,
  isoDaysAgo,
  resolveLocalPath,
  sanitizeName,
  mimeFromName,
  hostTimeZone,
  toRfc3339,
  defaultEventEnd,
  buildRawMessage,
  defaultExportFor,
  driveQuote,
  hexToRgb,
  columnIndex,
} from './helpers.js';

/** Определение инструмента входа: OAuth-ссылка, статус и выход. */
function authDefinition({ oauth, cfg }) {
  return {
    name: 'gws_auth',
    description:
      'Доступ к Google Workspace: Docs, Sheets, Drive, Gmail, Calendar, Tasks, Contacts, Slides, Forms, Chat, Meet, а также GA4 и Search Console. action=status показывает, под каким аккаунтом выполнен вход и каких разрешений не хватает; action=start даёт ссылку согласия Google; action=forget удаляет сохранённый доступ.',
    parameters: objectSchema(
      {
        action: {
          type: 'string',
          enum: ['start', 'status', 'forget'],
          description: 'start — начать вход, status — проверить доступ, forget — удалить доступ.',
        },
      },
      ['action'],
    ),
    output: {
      schema: anyObject,
      render: (_args, value) => {
        if (value.action === 'start') {
          return text([
            'Откройте ссылку и подтвердите доступ к Google Workspace:',
            value.url,
            '',
            'Ссылка действует ' + value.waitMinutes + ' мин. После подтверждения напишите «готово» — я проверю вход.' +
              (value.reused ? ' Это та же ссылка, что была выдана раньше.' : ''),
          ]);
        }
        if (value.action === 'forget') {
          return text(['Сохранённый доступ удалён. Для новой работы нужен новый вход: gws_auth action=start.']);
        }
        if (value.action === 'status' && value.authorized === true) {
          const missing = Array.isArray(value.missingScopes) ? value.missingScopes : [];
          return text([
            'Вход выполнен' + (value.email ? ': ' + value.email : '') + '.',
            missing.length > 0
              ? 'Не хватает разрешений: ' +
                missing.map((scope) => String(scope).replace('https://www.googleapis.com/auth/', '')).join(', ') +
                '. Выполните gws_auth action=forget, затем action=start, чтобы подтвердить их.'
              : '',
            value.verified === false ? 'Проверка у Google не удалась, но сохранённый доступ на месте.' : '',
            value.obtainedAt ? 'Доступ получен: ' + value.obtainedAt : '',
          ]);
        }
        return text([
          'Доступ к Google ещё не выдан.',
          value.pendingAuth === true ? 'Сейчас открыт вход: подтвердите доступ по выданной ссылке.' : '',
          value.hint ?? '',
        ]);
      },
    },
    async execute(args, exec) {
      const action = requiredString(args, 'action', 'start, status или forget');
      if (action === 'start') {
        const info = await oauth.start();
        return { action: 'start', url: info.url, redirectUri: info.redirectUri, waitMinutes: info.waitMinutes, reused: info.reused === true, profile: cfg.profile };
      }
      if (action === 'forget') {
        await oauth.forget();
        return { action: 'forget', authorized: false, profile: cfg.profile };
      }
      if (action !== 'status') throw new Error('Неизвестное действие: ' + action);
      return { action: 'status', profile: cfg.profile, ...(await oauth.status(exec?.signal)) };
    },
  };
}

/**
 * Собирает список определений инструментов.
 * @param deps нормализованная конфигурация, OAuth и клиент Google API.
 */
export function buildTools({ cfg, oauth, google, gemini }) {
  const definitions = [
    authDefinition({ oauth, cfg }),
    ...buildAnalyticsTools({ cfg, google }),
    ...buildGmailTools({ cfg, google }),
    ...buildCalendarTools({ cfg, google }),
    ...buildTasksTools({ cfg, google }),
    ...buildDriveTools({ cfg, google }),
    ...buildSheetsTools({ cfg, google }),
    ...buildDocsTools({ cfg, google }),
    ...buildSlidesTools({ cfg, google }),
    ...buildFormsTools({ cfg, google }),
    ...buildChatTools({ cfg, google }),
    ...buildMeetTools({ cfg, google }),
    ...buildContactsTools({ cfg, google }),
    ...buildGeminiTools({ cfg, gemini }),
  ];

  // Реестр инструментов требует lossless JSON: undefined-поля недопустимы.
  return definitions.map((definition) => ({
    ...definition,
    async execute(args, exec) {
      const value = await definition.execute(args, exec);
      return value === undefined ? value : JSON.parse(JSON.stringify(value));
    },
  }));
}
