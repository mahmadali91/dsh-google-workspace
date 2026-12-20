/**
 * Инструменты Gemini внутри нашего плагина: Developer API по ключу и Vertex AI.
 * Единые имена и параметры; провайдер выбирается явно или автоматически.
 *
 * @module dsh-google-workspace/tools/gemini
 */
import { anyObject, objectSchema, text, stringArg } from '../helpers.js';
import { GEMINI_TASK_TYPES } from '../gemini.js';
import { MAX_GEMINI_OUTPUT_TOKENS, MAX_GEMINI_EMBED_DIMENSIONS, MAX_GEMINI_EMBED_TEXTS, DEFAULT_EMBED_DIMENSIONS } from '../config.js';

const PROVIDER_DESCRIPTION = 'Провайдер: developer — Gemini Developer API по API-ключу (Google AI Studio); vertex — Vertex AI по OAuth Google Cloud. Не указан — auto: developer, если задан ключ, иначе vertex.';

function providerSchema() {
  return { type: 'string', enum: ['developer', 'vertex'], description: PROVIDER_DESCRIPTION };
}

function modelSchema(what) {
  return { type: 'string', description: 'id модели из gemini_models для ' + what + '. По умолчанию модель из настроек плагина.' };
}

/** Собирает определения инструментов Gemini. */
export function buildGeminiTools({ cfg, gemini }) {
  return [
    {
      name: 'gemini_auth',
      description:
        'Проверяет и настраивает доступ к Gemini. action=setup — самый простой способ: выдаёт ссылку на локальную страницу, где можно вставить API-ключ Developer API и ID проекта Vertex AI (ключ сохраняется в DSH credentials, не в чат). После setup(action=status) проверит доступ; action=start выдаёт ссылку согласия Vertex AI; action=forget удаляет только сохранённый грант Vertex, не API-ключ. Также поддерживаются поля geminiApiKey/vertexProject и переменные GEMINI_API_KEY/GOOGLE_CLOUD_PROJECT.',
      parameters: objectSchema(
        {
          action: { type: 'string', enum: ['setup', 'start', 'status', 'forget'], description: 'setup — открыть локальную форму для ввода API-ключа и проекта, start — начать OAuth Vertex AI, status — проверить доступ, forget — удалить сохранённый грант Vertex AI.' },
        },
        ['action'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'setup') {
            return text([
              'Откройте локальную страницу настройки Gemini (она работает только на этом компьютере):',
              value.url,
              '',
              'На странице есть прямая ссылка на Google AI Studio → API keys. Вставьте API-ключ и нажмите «Сохранить». Поле «ID проекта» нужно только для второго варианта — Vertex AI; его можно оставить пустым и добавить позже.',
              'Ключ сохраняется в DSH credentials и не показывается в чате. После сохранения закройте вкладку и напишите «готово». Ссылка действует ' + value.waitMinutes + ' мин.',
            ]);
          }
          if (value.action === 'start') {
            return text([
              'Откройте ссылку и подтвердите доступ Vertex AI к проекту ' + value.project + ' (облачная платформа, cloud-platform):',
              value.url,
              '',
              'Ссылка действует ' + value.waitMinutes + ' мин. После подтверждения напишите «готово» — я проверю вход через gemini_auth action=status.' + (value.reused ? ' Это та же ссылка, что была выдана раньше.' : ''),
            ]);
          }
          if (value.action === 'forget') return text(['Сохранённый доступ Vertex AI удалён. API-ключ Gemini Developer API не изменён. Для повторной работы выполните gemini_auth action=start.']);
          const vertex = value.vertex ?? {};
          const lines = [value.apiKeyConfigured ? 'Gemini Developer API: API-ключ настроен.' : 'Gemini Developer API: API-ключ не задан. Запустите gemini_auth action=setup — я дам простую локальную страницу для вставки ключа.'];
          if (vertex.configured) {
            lines.push('Vertex AI: проект ' + vertex.project + ', регион ' + vertex.location + '.');
            if (vertex.authorized) {
              lines.push('Vertex AI: вход выполнен' + (vertex.email ? ': ' + vertex.email : '') + '.');
              const missing = Array.isArray(vertex.missingScopes) ? vertex.missingScopes : [];
              if (missing.length > 0) lines.push('Не хватает разрешений: ' + missing.join(', ') + '. Выполните gemini_auth action=start и подтвердите cloud-platform.');
              if (vertex.verified === false) lines.push('Проверка токена у Google не удалась, но сохранённый доступ на месте.');
            } else {
              lines.push('Vertex AI: вход не выполнен. Выполните gemini_auth action=start и подтвердите доступ.');
              if (vertex.pendingAuth === true) lines.push('Сейчас открыт вход: подтвердите доступ по выданной ссылке.');
            }
            if (vertex.error) lines.push('Ошибка статуса Vertex AI: ' + vertex.error);
          } else {
            lines.push('Vertex AI: проект не задан. Его можно добавить в локальной форме gemini_auth action=setup или в поле vertexProject.');
          }
          lines.push('Провайдер по умолчанию: ' + (value.defaultProvider === 'developer' ? 'Gemini Developer API (ключ)' : value.defaultProvider === 'vertex' ? 'Vertex AI' : 'не настроен') + '.');
          return text(lines);
        },
      },
      async execute(args, exec) {
        const action = stringArg(args, 'action');
        if (action === 'setup') {
          const info = await gemini.startSetup();
          return { action: 'setup', url: info.url, waitMinutes: info.waitMinutes };
        }
        if (action === 'start') {
          const info = await gemini.startVertex();
          return { action: 'start', provider: 'vertex', url: info.url, redirectUri: info.redirectUri, waitMinutes: info.waitMinutes, reused: info.reused === true, project: info.project, location: info.location };
        }
        if (action === 'forget') {
          await gemini.forgetVertex();
          return { action: 'forget', vertex: { authorized: false } };
        }
        if (action !== 'status') throw new Error('Неизвестное действие gemini_auth: ' + action);
        return { action: 'status', ...(await gemini.authStatus(exec?.signal)) };
      },
    },
    {
      name: 'gemini_models',
      description: 'Показывает доступные Gemini-модели выбранного провайдера: Developer API по API-ключу или Vertex AI по проекту/региону. Используйте id из списка в model для gemini_generate, gemini_count_tokens и gemini_embed.',
      parameters: objectSchema({
        provider: providerSchema(),
        pageSize: { type: 'integer', description: 'Сколько моделей запросить у провайдера, 1–100 (по умолчанию 50).' },
        pageToken: { type: 'string', description: 'Токен следующей страницы из предыдущего ответа (nextPageToken).' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (!Array.isArray(value.models) || value.models.length === 0) return text(['Gemini-модели не найдены (провайдер ' + value.provider + '). Проверьте API-ключ или проект/регион; для Vertex убедитесь, что вход выполнен.']);
          const lines = ['Gemini-модели (' + value.provider + '), показано ' + value.count + ':'];
          for (const model of value.models) {
            let line = '- ' + model.id;
            if (model.displayName) line += ' — ' + model.displayName;
            if (Array.isArray(model.methods) && model.methods.length > 0) line += ' [' + model.methods.join(', ') + ']';
            lines.push(line);
          }
          if (value.nextPageToken) lines.push('Есть продолжение: pageToken=' + value.nextPageToken);
          return text(lines);
        },
      },
      async execute(args, exec) {
        const token = stringArg(args, 'pageToken');
        return gemini.listModels({ provider: stringArg(args, 'provider'), pageSize: Number.isInteger(args.pageSize) ? args.pageSize : 50, pageToken: token, signal: exec?.signal });
      },
    },
    {
      name: 'gemini_generate',
      description: 'Генерирует ответ Gemini по текстовому prompt или полному contents (мультимодальные части и история). Поддерживает system, temperature, maxOutputTokens и JSON по схеме jsonSchema. Работает через Developer API по API-ключу или Vertex AI по OAuth. Платная операция: по умолчанию требует подтверждения confirmGemini.',
      parameters: objectSchema({
        provider: providerSchema(),
        model: modelSchema('генерации'),
        prompt: { type: 'string', description: 'Текст запроса для простого случая. Укажите prompt или contents, но не оба сразу.' },
        contents: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Полный массив Gemini Content[] для истории или мультимодального ввода: [{role:"user", parts:[{text:"..."}]}]. Вместо prompt.' },
        system: { type: 'string', description: 'Системная инструкция (systemInstruction), необязательно.' },
        temperature: { type: 'number', description: 'Случайность ответа 0–2. Необязательно; для новых моделей может игнорироваться.' },
        maxOutputTokens: { type: 'integer', description: 'Предел токенов ответа, 1–' + MAX_GEMINI_OUTPUT_TOKENS + '. По умолчанию geminiMaxOutputTokens из настроек (2048).' },
        jsonSchema: { type: 'object', additionalProperties: true, description: 'JSON Schema для структурированного ответа. Включает application/json; итог будет в text и, если JSON разобран, в json.' },
      }),
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = [];
          if (value.blockReason) lines.push('Gemini заблокировал запрос: ' + value.blockReason + '. Переформулируйте запрос.');
          if (typeof value.text === 'string' && value.text !== '') lines.push(value.text);
          else if (!value.blockReason) lines.push('Gemini не вернул текст ответа.');
          if (value.jsonParseError) lines.push('', 'Структурированный JSON не разобран: ' + value.jsonParseError);
          if (value.finishReason && value.finishReason !== 'STOP') {
            lines.push('', 'finishReason=' + value.finishReason + (value.finishMessage ? ': ' + value.finishMessage : '') + (value.finishReason === 'MAX_TOKENS' ? ' — ответ мог быть обрезан, увеличьте maxOutputTokens.' : ''));
          }
          const usage = value.usage;
          const bits = [value.provider, value.model];
          if (value.finishReason) bits.push(value.finishReason);
          if (usage) bits.push('токены: вход ' + (usage.promptTokenCount ?? '?') + ', ответ ' + (usage.candidatesTokenCount ?? usage.totalTokenCount ?? '?'));
          lines.push('', 'Gemini: ' + bits.join(' · '));
          return text(lines);
        },
      },
      async execute(args, exec) {
        const temperature = args.temperature;
        if (temperature !== undefined && (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2)) throw new Error('Gemini: temperature должна быть числом от 0 до 2.');
        const maxOutput = args.maxOutputTokens;
        if (maxOutput !== undefined && (!Number.isInteger(maxOutput) || maxOutput < 1 || maxOutput > MAX_GEMINI_OUTPUT_TOKENS)) throw new Error('Gemini: maxOutputTokens должен быть целым числом от 1 до ' + MAX_GEMINI_OUTPUT_TOKENS + '.');
        const generationConfig = { maxOutputTokens: maxOutput ?? gemini.maxOutputTokens };
        if (temperature !== undefined) generationConfig.temperature = temperature;
        const schema = args.jsonSchema;
        if (schema !== undefined) {
          if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) throw new Error('Gemini: jsonSchema должен быть JSON Schema объектом.');
          generationConfig.responseMimeType = 'application/json';
          generationConfig.responseJsonSchema = schema;
        }
        const result = await gemini.generate({
          provider: stringArg(args, 'provider'),
          model: stringArg(args, 'model'),
          prompt: typeof args.prompt === 'string' ? args.prompt : undefined,
          contents: args.contents,
          system: stringArg(args, 'system'),
          generationConfig,
          signal: exec?.signal,
        });
        if (schema !== undefined && typeof result.text === 'string' && result.text.trim() !== '') {
          try { result.json = JSON.parse(result.text); }
          catch (error) { result.jsonParseError = error instanceof Error ? error.message : String(error); }
        }
        return result;
      },
    },
    {
      name: 'gemini_count_tokens',
      description: 'Подсчитывает входные токены Gemini для prompt или contents через countTokens. Нужен, чтобы оценить размер запроса до платной генерации. Поддерживает Developer API и Vertex AI.',
      parameters: objectSchema({
        provider: providerSchema(),
        model: modelSchema('подсчёта токенов'),
        prompt: { type: 'string', description: 'Текст для подсчёта. Укажите prompt или contents.' },
        contents: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Полный Gemini Content[] для подсчёта вместо prompt.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Входных токенов: ' + value.totalTokens + ' · ' + value.provider + ' · ' + value.model + (value.cachedContentTokenCount !== undefined ? ' · кешированных: ' + value.cachedContentTokenCount : '')]),
      },
      async execute(args, exec) {
        return gemini.countTokens({
          provider: stringArg(args, 'provider'),
          model: stringArg(args, 'model'),
          prompt: typeof args.prompt === 'string' ? args.prompt : undefined,
          contents: args.contents,
          signal: exec?.signal,
        });
      },
    },
    {
      name: 'gemini_embed',
      description: 'Возвращает embeddings для text (одного) или texts (до ' + MAX_GEMINI_EMBED_TEXTS + ' строк): Developer API через batchEmbedContents с API-ключом или Vertex AI через gemini-embedding-001:predict по одному тексту на запрос. taskType помогает выбрать назначение вектора; dimensions по умолчанию ' + DEFAULT_EMBED_DIMENSIONS + '. Платная операция: по умолчанию требует подтверждения confirmGemini.',
      parameters: objectSchema({
        provider: providerSchema(),
        model: modelSchema('embeddings'),
        text: { type: 'string', description: 'Один текст для embedding. Укажите text или texts.' },
        texts: { type: 'array', items: { type: 'string' }, description: 'До ' + MAX_GEMINI_EMBED_TEXTS + ' текстов для embeddings. Укажите text или texts.' },
        taskType: { type: 'string', enum: GEMINI_TASK_TYPES, description: 'Задача embeddings: RETRIEVAL_QUERY или RETRIEVAL_DOCUMENT для поиска, SEMANTIC_SIMILARITY, CLASSIFICATION, CLUSTERING, QUESTION_ANSWERING, FACT_VERIFICATION, CODE_RETRIEVAL_QUERY. Необязательно.' },
        title: { type: 'string', description: 'Заголовок документа для taskType=RETRIEVAL_DOCUMENT, необязательно.' },
        dimensions: { type: 'integer', description: 'Размерность вектора 1–' + MAX_GEMINI_EMBED_DIMENSIONS + '. По умолчанию ' + DEFAULT_EMBED_DIMENSIONS + ' для компактного результата.' },
        autoTruncate: { type: 'boolean', description: 'Обрезать длинный текст автоматически (необязательно; по умолчанию у провайдера).' },
      }),
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = ['Embeddings · ' + value.provider + ' · ' + value.model + ' · ' + value.count + ' × ' + value.dimensions];
          for (const entry of value.embeddings) lines.push('[' + entry.index + '] ' + JSON.stringify(entry.values));
          if (value.usage && Number.isFinite(value.usage.promptTokenCount)) lines.push('Входных токенов: ' + value.usage.promptTokenCount);
          return text(lines);
        },
      },
      async execute(args, exec) {
        const hasOne = typeof args.text === 'string';
        const hasMany = args.texts !== undefined;
        if (hasOne && hasMany) throw new Error('Gemini: укажите что-то одно — text или texts.');
        let texts;
        if (hasOne) {
          if (args.text.trim() === '') throw new Error('Gemini: text не должен быть пустым.');
          texts = [args.text];
        } else if (hasMany) {
          if (!Array.isArray(args.texts) || args.texts.length === 0) throw new Error('Gemini: texts должен быть непустым массивом строк.');
          texts = args.texts;
        } else throw new Error('Gemini: нужен text или texts.');
        if (args.dimensions !== undefined && (!Number.isInteger(args.dimensions) || args.dimensions < 1 || args.dimensions > MAX_GEMINI_EMBED_DIMENSIONS)) throw new Error('Gemini: dimensions должен быть целым числом от 1 до ' + MAX_GEMINI_EMBED_DIMENSIONS + '.');
        const taskType = stringArg(args, 'taskType');
        if (taskType !== undefined && !GEMINI_TASK_TYPES.includes(taskType)) throw new Error('Gemini: неизвестный taskType ' + taskType + '. Допустимо: ' + GEMINI_TASK_TYPES.join(', ') + '.');
        if (args.autoTruncate !== undefined && typeof args.autoTruncate !== 'boolean') throw new Error('Gemini: autoTruncate должен быть логическим значением.');
        return gemini.embed({ provider: stringArg(args, 'provider'), model: stringArg(args, 'model'), texts, taskType, title: stringArg(args, 'title'), dimensions: args.dimensions, autoTruncate: args.autoTruncate, signal: exec?.signal });
      },
    },
  ];
}
