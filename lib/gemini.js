/**
 * Gemini внутри dsh-google-workspace: Developer API по API-ключу и Vertex AI по OAuth.
 * Оба провайдера используют единый интерфейс инструментов; ключ и токены не попадают в ошибки.
 *
 * @module dsh-google-workspace/gemini
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_EMBED_MODEL,
  DEFAULT_VERTEX_LOCATION,
  DEFAULT_GEMINI_TIMEOUT_MS,
  DEFAULT_EMBED_DIMENSIONS,
  MAX_GEMINI_EMBED_TEXTS,
  MAX_GEMINI_OUTPUT_TOKENS,
  MAX_GEMINI_EMBED_DIMENSIONS,
} from './config.js';

export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const VERTEX_CLOUD_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
export const VERTEX_SCOPES = [VERTEX_CLOUD_SCOPE, 'openid', 'https://www.googleapis.com/auth/userinfo.email'];
export const GEMINI_TASK_TYPES = [
  'RETRIEVAL_QUERY',
  'RETRIEVAL_DOCUMENT',
  'SEMANTIC_SIMILARITY',
  'CLASSIFICATION',
  'CLUSTERING',
  'QUESTION_ANSWERING',
  'FACT_VERIFICATION',
  'CODE_RETRIEVAL_QUERY',
];
const DEVELOPER = 'developer';
const VERTEX = 'vertex';
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const USAGE_KEYS = ['promptTokenCount', 'candidatesTokenCount', 'totalTokenCount', 'thoughtsTokenCount', 'cachedContentTokenCount'];

/** Идентификатор модели без префикса publishers/google/models/ или models/. */
export function normalizeGeminiModel(value, fallback) {
  let raw = typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
  if (typeof raw !== 'string' || raw.trim() === '') throw new Error('Gemini: не задана модель. Укажите model или geminiModel в настройках.');
  raw = raw.trim().replace(/^publishers\/google\/models\//, '').replace(/^models\//, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._@-]{0,119}$/.test(raw)) {
    throw new Error('Gemini: недопустимое имя модели «' + String(value).slice(0, 140) + '». Используйте id из gemini_models, например gemini-3.5-flash-lite.');
  }
  return raw;
}

/** Проверяет Content[] запроса; возвращает исходный массив без изменения данных. */
function normalizeContents(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('Gemini: contents должен быть непустым массивом Content[] вида [{role:"user", parts:[{text:"..."}]}].');
  }
  for (let i = 0; i < value.length; i += 1) {
    const content = value[i];
    if (content === null || typeof content !== 'object' || Array.isArray(content)) throw new Error('Gemini: contents[' + i + '] должен быть объектом Content.');
    if (!Array.isArray(content.parts) || content.parts.length === 0) throw new Error('Gemini: contents[' + i + '].parts должен быть непустым массивом.');
    if (content.role !== undefined && content.role !== 'user' && content.role !== 'model') throw new Error('Gemini: contents[' + i + '].role может быть только user или model.');
  }
  return value;
}

/** Превращает prompt или contents в Content[]. */
function requestContents(prompt, contents) {
  const hasPrompt = typeof prompt === 'string';
  const hasContents = contents !== undefined;
  if (hasPrompt && hasContents) throw new Error('Gemini: укажите что-то одно — prompt или contents.');
  if (hasPrompt) {
    if (prompt.trim() === '') throw new Error('Gemini: prompt пуст.');
    return [{ role: 'user', parts: [{ text: prompt }] }];
  }
  if (hasContents) return normalizeContents(contents);
  throw new Error('Gemini: нужен prompt или contents.');
}

function boundedSignal(signal, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error('Gemini: запрос не уложился в ' + ms + ' мс. Повторите вызов или увеличьте geminiTimeoutMs в настройках плагина.'));
  }, ms);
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

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error('Запрос отменён'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Запрос отменён'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function scrub(text, apiKey) {
  let out = String(text ?? '');
  if (typeof apiKey === 'string' && apiKey.length > 0) out = out.split(apiKey).join('[скрыт]');
  return out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [скрыт]');
}

function pickUsage(raw) {
  if (raw === null || typeof raw !== 'object') return undefined;
  const out = {};
  for (const key of USAGE_KEYS) if (Number.isFinite(raw[key])) out[key] = raw[key];
  return Object.keys(out).length > 0 ? out : undefined;
}

function embeddingValues(entry) {
  const values = Array.isArray(entry?.values) ? entry.values : undefined;
  if (!values || values.length === 0 || !values.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  return values;
}

/**
 * Создаёт клиент Gemini для двух провайдеров и управление отдельным OAuth-грантом Vertex.
 * @param cfg нормализованная конфигурация плагина.
 * @param vertexOAuth OAuth-менеджер отдельного гранта Vertex (scope cloud-platform).
 */
export function createGemini(cfg, vertexOAuth, ctx) {
  let apiKey = typeof cfg.geminiApiKey === 'string' && cfg.geminiApiKey !== '' ? cfg.geminiApiKey : undefined;
  let project = typeof cfg.vertexProject === 'string' && cfg.vertexProject !== '' ? cfg.vertexProject : undefined;
  let location = typeof cfg.vertexLocation === 'string' && /^[a-z0-9][a-z0-9-]{0,38}$/.test(cfg.vertexLocation) ? cfg.vertexLocation : DEFAULT_VERTEX_LOCATION;
  const timeoutMs = Number.isInteger(cfg.geminiTimeoutMs) ? cfg.geminiTimeoutMs : DEFAULT_GEMINI_TIMEOUT_MS;
  let vertexOrigin = location === 'global' ? 'https://aiplatform.googleapis.com' : 'https://' + location + '-aiplatform.googleapis.com';
  const geminiRecordKey = cfg.profile && cfg.profile !== 'default' ? 'dsh-google-workspace/' + cfg.profile + '-gemini' : 'dsh-google-workspace/gemini';
  let setupServer;
  let setupTimer;

  function setLocation(next) {
    location = typeof next === 'string' && /^[a-z0-9][a-z0-9-]{0,38}$/.test(next) ? next : DEFAULT_VERTEX_LOCATION;
    vertexOrigin = location === 'global' ? 'https://aiplatform.googleapis.com' : 'https://' + location + '-aiplatform.googleapis.com';
  }

  function credentialsService() {
    try { return ctx && typeof ctx.get === 'function' ? ctx.get('credentials') : undefined; } catch { return undefined; }
  }

  /** Подхватить ключ и проект, сохранённые локальной формой gemini_auth action=setup. */
  async function loadSavedSettings() {
    const service = credentialsService();
    if (!service || typeof service.readRecord !== 'function') return;
    try {
      const record = await service.readRecord(geminiRecordKey);
      const saved = record && record.payload && typeof record.payload === 'object' ? record.payload : undefined;
      if (!saved) return;
      if (typeof saved.apiKey === 'string' && saved.apiKey.trim() !== '') apiKey = saved.apiKey.trim();
      if (typeof saved.vertexProject === 'string' && saved.vertexProject.trim() !== '') project = saved.vertexProject.trim();
      if (typeof saved.vertexLocation === 'string' && saved.vertexLocation.trim() !== '') setLocation(saved.vertexLocation.trim());
    } catch {
      // Ошибка чтения не должна скрывать уже настроенный ключ из конфигурации/окружения.
    }
  }

  function closeSetup() {
    if (setupTimer) clearTimeout(setupTimer);
    setupTimer = undefined;
    if (setupServer) {
      try { setupServer.closeIdleConnections?.(); setupServer.close(); } catch { /* сервер мог уже закрыться */ }
      setupServer = undefined;
    }
  }

  function resolveProvider(requested) {
    const want = typeof requested === 'string' && requested.trim() !== '' ? requested.trim().toLowerCase() : 'auto';
    if (want === 'auto') {
      if (apiKey) return DEVELOPER;
      if (project) return VERTEX;
      throw new Error('Gemini не настроен: задайте geminiApiKey (или GEMINI_API_KEY) для Developer API либо vertexProject и выполните gemini_auth action=start для Vertex AI.');
    }
    if (want === DEVELOPER) {
      if (!apiKey) throw new Error('Gemini Developer API: не задан geminiApiKey. Укажите ключ из Google AI Studio в настройках плагина или переменную GEMINI_API_KEY.');
      return DEVELOPER;
    }
    if (want === VERTEX) {
      if (!project) throw new Error('Vertex AI: не задан vertexProject. Укажите ID проекта Google Cloud в настройках плагина (или GOOGLE_CLOUD_PROJECT), затем выполните gemini_auth action=start.');
      return VERTEX;
    }
    throw new Error('Gemini: неизвестный provider «' + String(requested).slice(0, 40) + '». Допустимо: auto, developer, vertex.');
  }

  function vertexModelUrl(model, method) {
    if (!project) throw new Error('Vertex AI: не задан проект.');
    return vertexOrigin + '/v1/projects/' + encodeURIComponent(project) + '/locations/' + encodeURIComponent(location) + '/publishers/google/models/' + encodeURIComponent(model) + ':' + method;
  }

  function apiError(provider, status, payload, action) {
    const prefix = provider === DEVELOPER ? 'Gemini Developer API' : 'Vertex AI';
    const rawDetail = payload?.error?.message ?? payload?.error_description ?? (typeof payload?.raw === 'string' ? payload.raw : '');
    const detail = scrub(rawDetail, apiKey).slice(0, 1200);
    if (status === 401) {
      return new Error(provider === DEVELOPER
        ? 'Gemini Developer API: ключ не принят (401) при ' + action + '. Проверьте geminiApiKey и ограничения ключа в Google AI Studio.'
        : 'Vertex AI: токен доступа не принят (401) при ' + action + '. Выполните gemini_auth action=start и подтвердите доступ (или action=forget, затем start).');
    }
    if (status === 403) {
      if (provider === VERTEX) {
        return new Error('Vertex AI: доступ запрещён (403) при ' + action + ': ' + (detail || 'нет прав или не включён API') + '. Проверьте, что включён aiplatform.googleapis.com, проект ' + project + ' с биллингом, у аккаунта есть роль roles/aiplatform.user, а регион ' + location + ' поддерживает модель.');
      }
      return new Error('Gemini Developer API: доступ запрещён (403) при ' + action + ': ' + (detail || 'ключ ограничен или квота недоступна') + '. Проверьте ограничения API-ключа, включённый Generative Language API и тариф/квоту в Google AI Studio.');
    }
    if (status === 404) {
      return new Error(prefix + ': ресурс не найден (404) при ' + action + ': ' + (detail || 'нет такого ресурса') + '. Проверьте id модели через gemini_models, а для Vertex — vertexProject и vertexLocation.');
    }
    if (status === 429) {
      return new Error(prefix + ': превышена квота или частота запросов (429) при ' + action + ': ' + (detail || 'quota exceeded') + '. Подождите, проверьте лимиты и тариф в Google AI Studio / Google Cloud, затем повторите.');
    }
    if (status === 400 && /api.?key/i.test(detail)) {
      return new Error('Gemini Developer API: ключ не принят (400) при ' + action + ': ' + detail + '. Проверьте geminiApiKey: ключ из Google AI Studio должен быть активен и без лишних ограничений.');
    }
    return new Error(prefix + ' API ' + status + ' при ' + action + ': ' + (detail || 'без описания'));
  }

  /** Один HTTP-вызов с авторизацией провайдера, таймаутом и повторами временных ошибок. */
  async function request(provider, { url, method = 'GET', body, headers, signal, action, attempts = 3 }) {
    let lastError;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const bound = boundedSignal(signal, timeoutMs);
      try {
        let authHeaders;
        if (provider === DEVELOPER) {
          authHeaders = { 'x-goog-api-key': apiKey };
        } else {
          const token = await vertexOAuth.accessToken(signal);
          authHeaders = { authorization: 'Bearer ' + token };
        }
        const finalHeaders = { accept: 'application/json', ...(headers ?? {}), ...authHeaders };
        const init = { method, headers: finalHeaders, signal: bound.signal };
        if (body !== undefined) {
          finalHeaders['content-type'] = 'application/json';
          init.body = JSON.stringify(body);
        }
        const response = await fetch(url, init);
        const raw = await response.text();
        let payload;
        try {
          payload = raw ? JSON.parse(raw) : {};
        } catch {
          payload = { raw: scrub(raw, apiKey).slice(0, 2000) };
        }
        if (!response.ok) {
          const error = apiError(provider, response.status, payload, action);
          error.status = response.status;
          error.retryable = RETRYABLE.has(response.status);
          error.retryAfter = response.headers?.get?.('retry-after');
          if (error.retryable && attempt < attempts - 1) lastError = error;
          else throw error;
        } else {
          return payload;
        }
      } catch (error) {
        if (!error?.retryable) throw error;
        if (attempt >= attempts - 1) throw error;
        lastError = error;
      } finally {
        bound.done();
      }
      const after = Number(lastError?.retryAfter);
      const waitMs = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 5000) : 500 * Math.pow(2, attempt);
      await pause(waitMs, signal);
    }
    throw lastError ?? new Error('Gemini: не удалось выполнить запрос');
  }

  /** Список моделей выбранного провайдера; для Vertex — v1beta1 publishers/google/models. */
  async function listModels({ provider, pageSize, pageToken, signal } = {}) {
    await loadSavedSettings();
    const chosen = resolveProvider(provider);
    const size = Number.isInteger(pageSize) ? Math.min(Math.max(pageSize, 1), 100) : 50;
    const query = new URLSearchParams({ pageSize: String(size) });
    if (typeof pageToken === 'string' && pageToken.trim() !== '') query.set('pageToken', pageToken.trim());
    let raw;
    let next;
    if (chosen === DEVELOPER) {
      const payload = await request(DEVELOPER, {
        url: GEMINI_API_BASE + '/models?' + query.toString(),
        signal,
        action: 'получении списка моделей',
      });
      raw = Array.isArray(payload.models) ? payload.models : [];
      next = typeof payload.nextPageToken === 'string' ? payload.nextPageToken : undefined;
    } else {
      const payload = await request(VERTEX, {
        url: vertexOrigin + '/v1beta1/publishers/google/models?' + query.toString(),
        headers: { 'x-goog-user-project': project },
        signal,
        action: 'получении списка моделей Vertex AI',
      });
      raw = Array.isArray(payload.publisherModels) ? payload.publisherModels : Array.isArray(payload.models) ? payload.models : [];
      next = typeof payload.nextPageToken === 'string' ? payload.nextPageToken : undefined;
    }
    const models = [];
    for (const item of raw) {
      if (item === null || typeof item !== 'object') continue;
      const fullName = typeof item.name === 'string' ? item.name : '';
      const id = (fullName.replace(/^models\//, '').split('/').filter(Boolean).pop() ?? '').replace(/^@/, '');
      if (id === '' || !/^gemini/i.test(id)) continue;
      const entry = { id };
      if (typeof item.displayName === 'string' && item.displayName !== '') entry.displayName = item.displayName;
      const methodsRaw = Array.isArray(item.supportedGenerationMethods) ? item.supportedGenerationMethods : Array.isArray(item.supportedActions) ? item.supportedActions : [];
      const methods = methodsRaw.filter((m) => typeof m === 'string' && m !== '');
      if (methods.length > 0) entry.methods = methods;
      if (typeof item.version === 'string' && item.version !== '') entry.version = item.version;
      if (typeof item.versionId === 'string' && item.versionId !== '') entry.versionId = item.versionId;
      if (Number.isFinite(item.inputTokenLimit)) entry.inputTokenLimit = item.inputTokenLimit;
      if (Number.isFinite(item.outputTokenLimit)) entry.outputTokenLimit = item.outputTokenLimit;
      models.push(entry);
    }
    return { provider: chosen, count: models.length, models, ...(next ? { nextPageToken: next } : {}) };
  }

  /** Генерация текста/JSON через generateContent выбранного провайдера. */
  async function generate({ provider, model, prompt, contents, system, generationConfig, signal } = {}) {
    await loadSavedSettings();
    const chosen = resolveProvider(provider);
    const chosenModel = normalizeGeminiModel(model, cfg.geminiModel || DEFAULT_GEMINI_MODEL);
    const list = requestContents(prompt, contents);
    const body = { contents: list };
    if (typeof system === 'string' && system.trim() !== '') body.systemInstruction = { parts: [{ text: system }] };
    if (generationConfig !== null && typeof generationConfig === 'object' && Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;
    const url = chosen === DEVELOPER
      ? GEMINI_API_BASE + '/models/' + encodeURIComponent(chosenModel) + ':generateContent'
      : vertexModelUrl(chosenModel, 'generateContent');
    const payload = await request(chosen, { url, method: 'POST', body, signal, action: 'генерации', attempts: 2 });
    return normalizeGenerateResponse(chosen, chosenModel, payload);
  }

  function normalizeGenerateResponse(chosen, chosenModel, payload) {
    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    const first = candidates.length > 0 ? candidates[0] : undefined;
    const parts = Array.isArray(first?.content?.parts) ? first.content.parts : [];
    const textParts = [];
    for (const part of parts) {
      if (part?.thought === true) continue;
      if (typeof part?.text === 'string') textParts.push(part.text);
    }
    const out = { provider: chosen, model: chosenModel, text: textParts.join(''), finishReason: first?.finishReason ?? null, candidateCount: candidates.length };
    if (typeof payload.modelVersion === 'string') out.modelVersion = payload.modelVersion;
    if (typeof payload.responseId === 'string') out.responseId = payload.responseId;
    if (typeof first?.finishMessage === 'string') out.finishMessage = first.finishMessage;
    const usage = pickUsage(payload.usageMetadata);
    if (usage) out.usage = usage;
    const blockReason = payload.promptFeedback?.blockReason;
    if (typeof blockReason === 'string' && blockReason !== '' && blockReason !== 'BLOCK_REASON_UNSPECIFIED') out.blockReason = blockReason;
    return out;
  }

  /** Подсчёт токенов входа для prompt/contents через countTokens. */
  async function countTokens({ provider, model, prompt, contents, signal } = {}) {
    await loadSavedSettings();
    const chosen = resolveProvider(provider);
    const chosenModel = normalizeGeminiModel(model, cfg.geminiModel || DEFAULT_GEMINI_MODEL);
    const list = requestContents(prompt, contents);
    const url = chosen === DEVELOPER
      ? GEMINI_API_BASE + '/models/' + encodeURIComponent(chosenModel) + ':countTokens'
      : vertexModelUrl(chosenModel, 'countTokens');
    const payload = await request(chosen, { url, method: 'POST', body: { contents: list }, signal, action: 'подсчёте токенов' });
    const total = Number.isFinite(payload.totalTokens) ? payload.totalTokens : Number.isFinite(payload.tokenCount) ? payload.tokenCount : undefined;
    if (total === undefined) throw new Error((chosen === DEVELOPER ? 'Gemini Developer API' : 'Vertex AI') + ': ответ countTokens не содержит totalTokens.');
    const out = { provider: chosen, model: chosenModel, totalTokens: total };
    if (Number.isFinite(payload.cachedContentTokenCount)) out.cachedContentTokenCount = payload.cachedContentTokenCount;
    return out;
  }

  /** Embeddings текста/текстов: batchEmbedContents у Developer API и gemini-embedding-001:predict у Vertex. */
  async function embed({ provider, model, texts, taskType, title, dimensions, autoTruncate, signal } = {}) {
    await loadSavedSettings();
    const chosen = resolveProvider(provider);
    const chosenModel = normalizeGeminiModel(model, cfg.geminiEmbedModel || DEFAULT_GEMINI_EMBED_MODEL);
    if (!Array.isArray(texts) || texts.length === 0) throw new Error('Gemini: нужен непустой text или texts.');
    if (texts.length > MAX_GEMINI_EMBED_TEXTS) throw new Error('Gemini: не более ' + MAX_GEMINI_EMBED_TEXTS + ' текстов за один вызов embeddings. Разделите на несколько вызовов.');
    for (let i = 0; i < texts.length; i += 1) if (typeof texts[i] !== 'string' || texts[i].trim() === '') throw new Error('Gemini: texts[' + i + '] должен быть непустой строкой.');
    const dim = dimensions === undefined ? DEFAULT_EMBED_DIMENSIONS : dimensions;
    if (!Number.isInteger(dim) || dim < 1 || dim > MAX_GEMINI_EMBED_DIMENSIONS) throw new Error('Gemini: dimensions должен быть целым числом от 1 до ' + MAX_GEMINI_EMBED_DIMENSIONS + '.');
    const embeddings = [];
    let promptTokens = 0;
    let hasTokens = false;
    const extraConfig = {};
    if (typeof taskType === 'string' && taskType.trim() !== '') extraConfig.taskType = taskType.trim();
    if (typeof title === 'string' && title.trim() !== '') extraConfig.title = title.trim();
    if (typeof autoTruncate === 'boolean') extraConfig.autoTruncate = autoTruncate;

    if (chosen === DEVELOPER) {
      const cfgForEmbedding = { outputDimensionality: dim, ...extraConfig };
      const body = { requests: texts.map((input) => ({ model: 'models/' + chosenModel, content: { parts: [{ text: input }] }, embedContentConfig: cfgForEmbedding })) };
      const payload = await request(DEVELOPER, {
        url: GEMINI_API_BASE + '/models/' + encodeURIComponent(chosenModel) + ':batchEmbedContents',
        method: 'POST', body, signal, action: 'embeddings', attempts: 2,
      });
      const entries = Array.isArray(payload.embeddings) ? payload.embeddings : [];
      if (entries.length !== texts.length) throw new Error('Gemini Developer API: ожидалось ' + texts.length + ' embedding-векторов, получено ' + entries.length + '.');
      for (let i = 0; i < entries.length; i += 1) {
        const values = embeddingValues(entries[i]);
        if (!values) throw new Error('Gemini Developer API: embedding[' + i + '] не содержит числовой вектор values.');
        embeddings.push({ index: i, values });
      }
      if (Number.isFinite(payload.usageMetadata?.promptTokenCount)) { promptTokens = payload.usageMetadata.promptTokenCount; hasTokens = true; }
    } else {
      for (let i = 0; i < texts.length; i += 1) {
        const instance = { content: texts[i] };
        if (extraConfig.taskType) instance.task_type = extraConfig.taskType;
        if (extraConfig.title) instance.title = extraConfig.title;
        const parameters = { outputDimensionality: dim };
        if (typeof autoTruncate === 'boolean') parameters.autoTruncate = autoTruncate;
        const payload = await request(VERTEX, {
          url: vertexModelUrl(chosenModel, 'predict'), method: 'POST',
          body: { instances: [instance], parameters }, signal, action: 'embeddings (текст ' + (i + 1) + ' из ' + texts.length + ')', attempts: 2,
        });
        const pred = Array.isArray(payload.predictions) && payload.predictions.length > 0 ? payload.predictions[0] : undefined;
        const vector = pred?.embeddings ?? pred?.embedding;
        const values = embeddingValues(vector);
        if (!values) throw new Error('Vertex AI: ответ predict для текста ' + (i + 1) + ' не содержит числовой вектор embeddings.values.');
        embeddings.push({ index: i, values });
        const tokenCount = vector?.statistics?.token_count ?? vector?.statistics?.tokenCount;
        if (Number.isFinite(tokenCount)) { promptTokens += tokenCount; hasTokens = true; }
      }
    }
    const first = embeddings[0]?.values ?? [];
    const out = { provider: chosen, model: chosenModel, count: embeddings.length, dimensions: first.length, embeddings };
    if (typeof taskType === 'string' && taskType.trim() !== '') out.taskType = taskType.trim();
    if (hasTokens) out.usage = { promptTokenCount: promptTokens };
    return out;
  }

  function setupEscape(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function setupPage(state, { error = '', message = '', complete = false } = {}) {
    const keyHint = apiKey
      ? '<p class="hint">API-ключ уже сохранён. Оставьте поле пустым, чтобы не менять его.</p>'
      : '<p class="hint">Вставьте ключ из Google AI Studio. Ключ хранится в DSH credentials и не попадает в чат.</p>';
    const notice = error ? '<p class="error">' + setupEscape(error) + '</p>' : message ? '<p class="ok">' + setupEscape(message) + '</p>' : '';
    const action = complete ? '' :
      '<form method="post" action="/save?state=' + setupEscape(state) + '">' +
      '<label for="apiKey">API-ключ Gemini Developer API</label>' +
      '<input id="apiKey" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="AIza…">' +
      keyHint +
      '<p><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Открыть Google AI Studio → API keys</a> — войдите в Google и нажмите Create API key.</p>' +
      '<hr><p><b>Vertex AI — необязательно сейчас</b></p>' +
      '<label for="vertexProject">ID проекта Google Cloud для Vertex AI</label>' +
      '<input id="vertexProject" name="vertexProject" type="text" autocomplete="off" spellcheck="false" value="' + setupEscape(project ?? '') + '" placeholder="my-gcp-project">' +
      '<label for="vertexLocation">Регион Vertex AI</label>' +
      '<input id="vertexLocation" name="vertexLocation" type="text" autocomplete="off" spellcheck="false" value="' + setupEscape(location) + '">' +
      '<p class="hint">Для Vertex нужен проект с включённым aiplatform.googleapis.com и биллингом. После сохранения проекта выберите в чате подтверждение доступа Vertex.</p>' +
      '<button type="submit">Сохранить настройки Gemini</button>' +
      '</form>';
    const tail = complete
      ? '<p>Вернитесь в DeepSeek Harness и напишите «готово» — агент проверит доступ и при необходимости продолжит настройку.</p>'
      : '<p>После сохранения просто закройте эту вкладку и напишите в чат «готово».</p>';
    return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Gemini — настройка в DSH</title>' +
      '<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f4f6fb;color:#182032}main{max-width:37rem;margin:2.5rem auto;padding:2rem;background:#fff;border-radius:16px;box-shadow:0 8px 32px rgba(24,32,50,.12)}h1{font-size:1.45rem;margin:0 0 .6rem}label{display:block;font-weight:650;margin:1rem 0 .35rem}input{box-sizing:border-box;width:100%;padding:.75rem .85rem;border:1px solid #b9c2d4;border-radius:9px;font:inherit}input:focus{outline:3px solid #c5d6ff;border-color:#3c6fe0}.hint{font-size:.9rem;color:#4e5a70;margin:.4rem 0 .7rem}.error{background:#ffe9e9;color:#8c1f1f;border:1px solid #f1b5b5;padding:.75rem;border-radius:9px}.ok{background:#e6f6ec;color:#175b35;border:1px solid #9dd3b1;padding:.75rem;border-radius:9px}hr{border:0;border-top:1px solid #e4e8ef;margin:1.5rem 0 0}button{margin-top:1.25rem;width:100%;padding:.85rem 1rem;font:inherit;font-weight:700;color:#fff;background:#2563eb;border:0;border-radius:9px;cursor:pointer}button:hover{background:#1d4fc4}a{color:#1b56c9}p{font-size:.95rem}</style></head><body><main>' +
      '<h1>Gemini в dsh-google-workspace</h1>' + notice +
      '<p>Оба способа работают в одном плагине. Для быстрого старта достаточно <b>API-ключа Developer API</b>; Vertex AI можно добавить здесь же позже.</p>' +
      action + tail + '</main></body></html>';
  }

  function sendSetup(response, status, state, options) {
    response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'" });
    response.end(setupPage(state, options));
  }

  /** Локальная страница: вставить API-ключ и проект без поиска по настройкам DSH. */
  async function startSetup() {
    await loadSavedSettings();
    closeSetup();
    const state = randomBytes(16).toString('hex');
    return new Promise((resolve, reject) => {
      const server = createServer((request, response) => {
        void (async () => {
          try {
            const url = new URL(request.url ?? '/', 'http://127.0.0.1');
            if (url.searchParams.get('state') !== state) {
              sendSetup(response, 403, state, { error: 'Эта ссылка устарела. Запросите новую команду gemini_auth action=setup.' });
              return;
            }
            if (request.method === 'GET' && url.pathname === '/setup') {
              sendSetup(response, 200, state, {});
              return;
            }
            if (request.method === 'POST' && url.pathname === '/save') {
              let raw = '';
              let total = 0;
              for await (const chunk of request) {
                total += chunk.length;
                if (total > 32768) {
                  sendSetup(response, 413, state, { error: 'Слишком большой запрос.' });
                  return;
                }
                raw += chunk.toString('utf8');
              }
              const form = new URLSearchParams(raw);
              const newKey = (form.get('apiKey') ?? '').trim();
              const newProject = (form.get('vertexProject') ?? '').trim();
              const newLocation = (form.get('vertexLocation') ?? '').trim() || DEFAULT_VERTEX_LOCATION;
              if (newKey !== '' && !/^\S{8,512}$/.test(newKey)) {
                sendSetup(response, 400, state, { error: 'API-ключ выглядит некорректно: ожидается одна строка без пробелов длиной от 8 до 512 символов.' });
                return;
              }
              if (newProject !== '' && !/^[A-Za-z0-9][A-Za-z0-9.:_-]{2,99}$/.test(newProject)) {
                sendSetup(response, 400, state, { error: 'ID проекта должен состоять из латинских букв, цифр, дефисов, точек или двоеточия.' });
                return;
              }
              if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(newLocation)) {
                sendSetup(response, 400, state, { error: 'Регион Vertex AI указан неверно. Пример: global или us-central1.' });
                return;
              }
              const effectiveKey = newKey || apiKey;
              const effectiveProject = newProject || project;
              if (!effectiveKey && !effectiveProject) {
                sendSetup(response, 400, state, { error: 'Введите API-ключ Gemini Developer API. Без него и без проекта Vertex доступ к Gemini не настроен.' });
                return;
              }
              try {
                const service = credentialsService();
                if (!service || typeof service.modifyRecord !== 'function') {
                  throw new Error('Сервис credentials DSH недоступен. Сохранение ключа через форму сейчас невозможно.');
                }
                await service.modifyRecord(geminiRecordKey, async (record) => {
                  const payload = { ...(record && record.payload && typeof record.payload === 'object' ? record.payload : {}) };
                  if (effectiveKey) payload.apiKey = effectiveKey;
                  else delete payload.apiKey;
                  if (effectiveProject) payload.vertexProject = effectiveProject;
                  else delete payload.vertexProject;
                  payload.vertexLocation = newLocation;
                  return { kind: 'grant', payload };
                });
                apiKey = effectiveKey;
                project = effectiveProject;
                setLocation(newLocation);
                const message = newKey
                  ? (effectiveProject ? 'API-ключ Developer API и проект Vertex AI сохранены.' : 'API-ключ Gemini Developer API сохранён.')
                  : (effectiveProject ? 'Проект Vertex AI сохранён. Ключ Developer API оставлен без изменений.' : 'Настройки сохранены.');
                sendSetup(response, 200, state, { message, complete: true });
                response.once('finish', () => setTimeout(closeSetup, 100));
              } catch (error) {
                const detail = scrub(error instanceof Error ? error.message : String(error), newKey || apiKey).slice(0, 500);
                sendSetup(response, 500, state, { error: 'Не удалось сохранить настройки: ' + detail });
              }
              return;
            }
            sendSetup(response, 404, state, { error: 'Страница не найдена.' });
          } catch (error) {
            try { sendSetup(response, 500, state, { error: 'Внутренняя ошибка формы: ' + scrub(error instanceof Error ? error.message : String(error), apiKey).slice(0, 300) }); } catch { /* вкладка уже закрыта */ }
          }
        })();
      });
      setupServer = server;
      server.once('error', (error) => {
        if (setupServer === server) setupServer = undefined;
        reject(error);
      });
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        const port = address && typeof address === 'object' ? address.port : 0;
        setupTimer = setTimeout(closeSetup, (Number.isFinite(cfg.authWaitMin) ? cfg.authWaitMin : 15) * 60000);
        setupTimer.unref?.();
        resolve({ url: 'http://127.0.0.1:' + port + '/setup?state=' + state, waitMinutes: Number.isFinite(cfg.authWaitMin) ? cfg.authWaitMin : 15 });
      });
    });
  }

  /** Состояние обоих вариантов доступа: только флаги и метаданные, без секретов. */
  async function authStatus(signal) {
    await loadSavedSettings();
    const vertex = { configured: Boolean(project), project: project ?? null, location, authorized: false };
    if (project && vertexOAuth) {
      try {
        const state = await vertexOAuth.status(signal);
        Object.assign(vertex, state);
        delete vertex.hint;
      } catch (error) {
        vertex.error = scrub(error instanceof Error ? error.message : String(error), apiKey);
      }
    }
    return { apiKeyConfigured: Boolean(apiKey), defaultProvider: apiKey ? DEVELOPER : project ? VERTEX : null, vertex };
  }

  /** Начать отдельное OAuth-согласие Vertex AI (scope cloud-platform). */
  async function startVertex() {
    await loadSavedSettings();
    if (!project) throw new Error('Vertex AI: сначала укажите проект в локальной форме gemini_auth action=setup или в vertexProject настроек плагина.');
    const info = await vertexOAuth.start();
    return { ...info, project, location };
  }

  async function forgetVertex() {
    await vertexOAuth.forget();
  }

  return {
    get apiKeyConfigured() { return Boolean(apiKey); },
    get vertexProject() { return project; },
    get vertexLocation() { return location; },
    maxOutputTokens: Number.isInteger(cfg.geminiMaxOutputTokens) ? Math.min(cfg.geminiMaxOutputTokens, MAX_GEMINI_OUTPUT_TOKENS) : 2048,
    resolveProvider, listModels, generate, countTokens, embed, authStatus, startVertex, forgetVertex, startSetup, dispose: closeSetup,
  };
}
