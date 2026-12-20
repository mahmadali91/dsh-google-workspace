/**
 * Проверка Gemini внутри dsh-google-workspace без сети: Developer API по ключу,
 * Vertex AI по отдельному OAuth-гранту, единые инструменты, безопасность и рендеры.
 * Запуск: node checks/gemini.flow.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.HOME = mkdtempSync(join(tmpdir(), 'dsh-gw-gemini-home-'));
for (const key of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'DSH_GEMINI_MODEL', 'DSH_GEMINI_EMBED_MODEL', 'DSH_VERTEX_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'DSH_VERTEX_LOCATION', 'GOOGLE_CLOUD_LOCATION']) delete process.env[key];

import { apply } from '../index.js';
import { resolveConfig, DEFAULT_GEMINI_MODEL, DEFAULT_GEMINI_EMBED_MODEL } from '../lib/config.js';
import { createGemini, VERTEX_SCOPES } from '../lib/gemini.js';
import { classifyGoogleTool } from '../lib/safety.js';
import { createOAuth } from '../lib/oauth.js';

const captured = [];
let mode = 'normal';
function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  };
}
function bodyOf(init) {
  const raw = init?.body;
  if (typeof raw !== 'string') return undefined;
  try { return JSON.parse(raw); } catch { return raw; }
}

globalThis.fetch = async (url, init = {}) => {
  const target = String(url);
  const method = init.method ?? 'GET';
  const parsed = new URL(target);
  const headers = {};
  for (const [key, value] of Object.entries(init.headers ?? {})) headers[key.toLowerCase()] = value;
  captured.push({ target, origin: parsed.origin, path: parsed.pathname, method, headers, body: bodyOf(init), query: parsed.searchParams });

  if (target.startsWith('https://oauth2.googleapis.com/token')) return response({ access_token: 'vertex-access-token', refresh_token: 'vertex-rt', expires_in: 3600, scope: VERTEX_SCOPES.join(' ') });
  if (target.startsWith('https://www.googleapis.com/oauth2/v3/userinfo')) return response({ email: 'vertex@example.com' });
  if (mode === 'badkey') return response({ error: { code: 400, message: 'API key ' + (headers['x-goog-api-key'] ?? '') + ' is not valid.', status: 'INVALID_ARGUMENT' } }, 400);

  if (parsed.origin === 'https://generativelanguage.googleapis.com') {
    assert.equal(headers['x-goog-api-key'], 'dev-secret-key', 'Developer API должен получать ключ только в x-goog-api-key');
    assert.equal(headers.authorization, undefined);
    if (parsed.pathname === '/v1beta/models' && method === 'GET') return response({
      models: [
        { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', supportedGenerationMethods: ['generateContent', 'countTokens'], inputTokenLimit: 1048576, outputTokenLimit: 65536 },
        { name: 'models/gemini-embedding-001', displayName: 'Gemini Embedding 001', supportedGenerationMethods: ['embedContent', 'batchEmbedContents'] },
        { name: 'models/gemma-3-27b-it', displayName: 'Gemma', supportedGenerationMethods: ['generateContent'] },
      ],
      nextPageToken: 'dev-next',
    });
    if (parsed.pathname === '/v1beta/models/gemini-3.5-flash-lite:generateContent' && method === 'POST') return response({
      candidates: [{ content: { role: 'model', parts: [{ text: 'скрытая мысль', thought: true }, { text: '{"answer":"ok"}' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, totalTokenCount: 14, thoughtsTokenCount: 2 },
      modelVersion: 'gemini-3.5-flash-lite-001', responseId: 'resp-dev-1',
    });
    if (parsed.pathname === '/v1beta/models/gemini-3.5-flash-lite:countTokens' && method === 'POST') return response({ totalTokens: 123, cachedContentTokenCount: 7 });
    if (parsed.pathname === '/v1beta/models/gemini-embedding-001:batchEmbedContents' && method === 'POST') return response({
      embeddings: [{ values: [0.1, 0.2, 0.3, 0.4] }, { values: [0.5, 0.6, 0.7, 0.8] }],
      usageMetadata: { promptTokenCount: 6 },
    });
  }

  if (parsed.origin === 'https://us-central1-aiplatform.googleapis.com') {
    assert.equal(headers.authorization, 'Bearer vertex-access-token', 'Vertex AI должен получать OAuth access token');
    assert.equal(headers['x-goog-api-key'], undefined, 'Vertex AI не должен получать Gemini API key');
    if (parsed.pathname === '/v1beta1/publishers/google/models' && method === 'GET') return response({
      publisherModels: [
        { name: 'publishers/google/models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', versionId: '001', supportedActions: ['generateContent', 'countTokens'] },
        { name: 'publishers/google/models/gemini-embedding-001', displayName: 'Gemini Embedding 001', versionId: '001' },
        { name: 'publishers/google/models/gemma-3-27b-it', displayName: 'Gemma', versionId: '001' },
      ],
      nextPageToken: 'vertex-next',
    });
    if (parsed.pathname === '/v1/projects/test-proj/locations/us-central1/publishers/google/models/gemini-3.5-flash-lite:generateContent' && method === 'POST') return response({
      candidates: [{ content: { role: 'model', parts: [{ text: 'Ответ Vertex' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 },
      modelVersion: 'gemini-3.5-flash-lite-001', responseId: 'resp-vertex-1',
    });
    if (parsed.pathname === '/v1/projects/test-proj/locations/us-central1/publishers/google/models/gemini-3.5-flash-lite:countTokens' && method === 'POST') return response({ totalTokens: 321 });
    if (parsed.pathname.endsWith('/publishers/google/models/gemini-embedding-001:predict') && method === 'POST') {
      const text = captured[captured.length - 1].body.instances[0].content;
      return response({ predictions: [{ embeddings: { values: text === 'A' ? [0.1, 0.2, 0.3, 0.4] : [0.5, 0.6, 0.7, 0.8], statistics: { token_count: 3, truncated: false } } }] });
    }
  }
  throw new Error('Неожиданный запрос в тесте Gemini: ' + method + ' ' + target);
};

const records = new Map();
records.set('dsh-google-workspace/vertex', { kind: 'grant', payload: { refreshToken: 'vertex-rt', email: 'vertex@example.com', scopes: [...VERTEX_SCOPES], obtainedAt: '2026-12-20T00:00:00.000Z' } });
const credentials = {
  async readRecord(key) { return records.get(key); },
  async modifyRecord(key, update) { const next = await update(records.get(key)); records.set(key, next); return next; },
  async deleteRecord(key) { records.delete(key); },
};
const registered = new Map();
const handlers = [];
let effectFactory;
const ctx = {
  tools: { register: (definition) => (registered.set(definition.name, definition), () => registered.delete(definition.name)) },
  skills: { register: () => () => {} },
  effect: (factory) => { effectFactory = factory; },
  on: (event, handler) => { if (event === 'tools/pre-execute') handlers.push(handler); return () => {}; },
  get: (service) => (service === 'credentials' ? credentials : undefined),
};
const baseConfig = {
  clientId: 'cid', clientSecret: 'sec', tokenFile: '/tmp/unused-dsh-gw-gemini/grant.json',
  geminiApiKey: 'dev-secret-key', vertexProject: 'test-proj', vertexLocation: 'us-central1',
};
apply(ctx, baseConfig);
const run = (name, args, exec = {}) => registered.get(name).execute(args, exec);
const from = (origin, suffix) => captured.filter((call) => call.origin === origin && call.path.endsWith(suffix));
const last = () => captured[captured.length - 1];

// ===== Конфигурация и классификация безопасности =====
assert.equal(resolveConfig({}).geminiModel, DEFAULT_GEMINI_MODEL);
assert.equal(resolveConfig({}).geminiEmbedModel, DEFAULT_GEMINI_EMBED_MODEL);
assert.equal(resolveConfig({}).vertexLocation, 'global');
assert.equal(resolveConfig({ geminiApiKey: '  k1  ', geminiTimeoutMs: 5, geminiMaxOutputTokens: 99999999 }).geminiApiKey, 'k1');
assert.equal(resolveConfig({ geminiTimeoutMs: 5 }).geminiTimeoutMs, 120000);
assert.equal(resolveConfig({ geminiMaxOutputTokens: 99999999 }).geminiMaxOutputTokens, 2048);
assert.equal(resolveConfig({ vertexLocation: 'bad location/!x' }).vertexLocation, 'global');
assert.deepEqual(classifyGoogleTool('gemini_generate', {}), { google: true, mutating: false, billable: true });
assert.deepEqual(classifyGoogleTool('gemini_embed', {}), { google: true, mutating: false, billable: true });
assert.equal(classifyGoogleTool('gemini_models', {}).mutating, false);
assert.equal(classifyGoogleTool('gemini_count_tokens', {}).billable, undefined);
assert.equal(classifyGoogleTool('gemini_auth', { action: 'start' }).mutating, false);
for (const name of ['gemini_auth', 'gemini_models', 'gemini_generate', 'gemini_count_tokens', 'gemini_embed']) assert.ok(registered.has(name), name);

// ===== Статус обоих провайдеров и отдельный OAuth-грант Vertex =====
const status = await run('gemini_auth', { action: 'status' });
assert.equal(status.apiKeyConfigured, true);
assert.equal(status.defaultProvider, 'developer');
assert.equal(status.vertex.authorized, true);
assert.equal(status.vertex.verified, true);
assert.equal(status.vertex.email, 'vertex@example.com');
assert.equal(status.vertex.project, 'test-proj');
assert.equal(status.vertex.location, 'us-central1');
assert.deepEqual(status.vertex.missingScopes, []);
assert.ok(records.has('dsh-google-workspace/vertex'));
assert.ok(!records.has('dsh-google-workspace/default'), 'Vertex-статус не должен создавать/читать грант Workspace');
assert.ok(captured.some((call) => call.target === 'https://oauth2.googleapis.com/token'), 'должен обновляться токен Vertex по refresh-token');
assert.match(registered.get('gemini_auth').output.render({}, status)[0].text, /API-ключ настроен/);
assert.match(registered.get('gemini_auth').output.render({}, status)[0].text, /вход выполнен/i);

// ===== Списки моделей: Developer и Vertex =====
const devModels = await run('gemini_models', {});
assert.equal(devModels.provider, 'developer');
assert.equal(devModels.count, 2);
assert.deepEqual(devModels.models.map((m) => m.id), ['gemini-3.5-flash-lite', 'gemini-embedding-001']);
assert.equal(devModels.nextPageToken, 'dev-next');
assert.equal(devModels.models[0].methods.includes('generateContent'), true);
assert.equal(last().query.get('pageSize'), '50');
const devNext = await run('gemini_models', { provider: 'developer', pageSize: 500, pageToken: 'dev-next' });
assert.equal(last().query.get('pageSize'), '100');
assert.equal(last().query.get('pageToken'), 'dev-next');
assert.equal(devNext.count, 2);
const vertexModels = await run('gemini_models', { provider: 'vertex', pageSize: 2, pageToken: 'vp1' });
assert.equal(vertexModels.provider, 'vertex');
assert.equal(vertexModels.count, 2);
assert.deepEqual(vertexModels.models.map((m) => m.id), ['gemini-3.5-flash-lite', 'gemini-embedding-001']);
assert.equal(vertexModels.nextPageToken, 'vertex-next');
assert.equal(last().origin, 'https://us-central1-aiplatform.googleapis.com');
assert.equal(last().headers['x-goog-user-project'], 'test-proj');
assert.equal(last().query.get('pageToken'), 'vp1');
assert.match(registered.get('gemini_models').output.render({}, vertexModels)[0].text, /gemini-3\.5-flash-lite/);

// ===== Генерация Developer: ключ, промпт, system, JSON-схема =====
const devGen = await run('gemini_generate', {
  prompt: 'Привет, Gemini', system: 'Отвечай JSON', temperature: 0.2, maxOutputTokens: 512,
  jsonSchema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] },
});
const devBody = last().body;
assert.equal(last().origin, 'https://generativelanguage.googleapis.com');
assert.equal(last().path, '/v1beta/models/gemini-3.5-flash-lite:generateContent');
assert.equal(devBody.contents[0].role, 'user');
assert.equal(devBody.contents[0].parts[0].text, 'Привет, Gemini');
assert.equal(devBody.systemInstruction.parts[0].text, 'Отвечай JSON');
assert.equal(devBody.generationConfig.temperature, 0.2);
assert.equal(devBody.generationConfig.maxOutputTokens, 512);
assert.equal(devBody.generationConfig.responseMimeType, 'application/json');
assert.equal(devBody.generationConfig.responseJsonSchema.type, 'object');
assert.equal(devGen.provider, 'developer');
assert.equal(devGen.text, '{"answer":"ok"}');
assert.deepEqual(devGen.json, { answer: 'ok' });
assert.equal(devGen.finishReason, 'STOP');
assert.equal(devGen.usage.totalTokenCount, 14);
assert.equal(devGen.usage.thoughtsTokenCount, 2);
assert.equal(devGen.modelVersion, 'gemini-3.5-flash-lite-001');
assert.match(registered.get('gemini_generate').output.render({}, devGen)[0].text, /"answer":"ok"/);
assert.match(registered.get('gemini_generate').output.render({}, devGen)[0].text, /Gemini: developer/);



// ===== Генерация Vertex: Bearer-токен, project/location/model, raw contents =====
const vertexGen = await run('gemini_generate', { provider: 'vertex', prompt: 'Ответь по-русски' });
assert.equal(last().origin, 'https://us-central1-aiplatform.googleapis.com');
assert.equal(last().path, '/v1/projects/test-proj/locations/us-central1/publishers/google/models/gemini-3.5-flash-lite:generateContent');
assert.equal(last().headers.authorization, 'Bearer vertex-access-token');
assert.equal(last().headers['x-goog-api-key'], undefined);
assert.equal(last().body.contents[0].parts[0].text, 'Ответь по-русски');
assert.equal(last().body.generationConfig.maxOutputTokens, 2048);
assert.equal(last().body.generationConfig.temperature, undefined);
assert.equal(vertexGen.provider, 'vertex');
assert.equal(vertexGen.text, 'Ответ Vertex');
assert.equal(vertexGen.finishReason, 'STOP');
assert.equal(vertexGen.usage.totalTokenCount, 7);
assert.match(registered.get('gemini_generate').output.render({}, vertexGen)[0].text, /Ответ Vertex/);
assert.match(registered.get('gemini_generate').output.render({}, vertexGen)[0].text, /Vertex/);

const contents = [{ role: 'user', parts: [{ text: 'Что на фото?' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }];
const multipart = await run('gemini_generate', { provider: 'vertex', contents });
assert.deepEqual(last().body.contents, contents);
assert.equal(last().body.generationConfig.maxOutputTokens, 2048);
assert.equal(multipart.text, 'Ответ Vertex');
await assert.rejects(run('gemini_generate', { prompt: 'x', contents }), /что-то одно/);
await assert.rejects(run('gemini_generate', { temperature: 3, prompt: 'x' }), /temperature/);
await assert.rejects(run('gemini_generate', { maxOutputTokens: 0, prompt: 'x' }), /maxOutputTokens/);
await assert.rejects(run('gemini_generate', { provider: 'bogus', prompt: 'x' }), /provider/);

// ===== Подсчёт токенов обоими провайдерами =====
const devTokens = await run('gemini_count_tokens', { prompt: 'Сколько токенов?' });
assert.equal(devTokens.provider, 'developer');
assert.equal(devTokens.totalTokens, 123);
assert.equal(devTokens.cachedContentTokenCount, 7);
assert.equal(last().path, '/v1beta/models/gemini-3.5-flash-lite:countTokens');
assert.equal(last().body.contents[0].parts[0].text, 'Сколько токенов?');
const vertexTokens = await run('gemini_count_tokens', { provider: 'vertex', prompt: 'Сколько токенов?' });
assert.equal(vertexTokens.provider, 'vertex');
assert.equal(vertexTokens.totalTokens, 321);
assert.equal(last().origin, 'https://us-central1-aiplatform.googleapis.com');
assert.match(registered.get('gemini_count_tokens').output.render({}, vertexTokens)[0].text, /321/);

// ===== Embeddings Developer: batchEmbedContents, все поля конфигурации =====
let before = captured.length;
const devEmbed = await run('gemini_embed', { provider: 'developer', texts: ['A', 'B'], taskType: 'RETRIEVAL_DOCUMENT', title: 'Doc', dimensions: 4, autoTruncate: false });
let calls = captured.slice(before);
assert.equal(calls.length, 1);
assert.equal(calls[0].path, '/v1beta/models/gemini-embedding-001:batchEmbedContents');
assert.equal(calls[0].body.requests.length, 2);
assert.equal(calls[0].body.requests[0].model, 'models/gemini-embedding-001');
assert.equal(calls[0].body.requests[0].content.parts[0].text, 'A');
assert.deepEqual(calls[0].body.requests[0].embedContentConfig, { outputDimensionality: 4, taskType: 'RETRIEVAL_DOCUMENT', title: 'Doc', autoTruncate: false });
assert.equal(devEmbed.provider, 'developer');
assert.equal(devEmbed.count, 2);
assert.equal(devEmbed.dimensions, 4);
assert.equal(devEmbed.embeddings[1].index, 1);
assert.deepEqual(devEmbed.embeddings[1].values, [0.5, 0.6, 0.7, 0.8]);
assert.equal(devEmbed.usage.promptTokenCount, 6);
assert.match(registered.get('gemini_embed').output.render({}, devEmbed)[0].text, /Embeddings · developer/);

// ===== Embeddings Vertex: gemini-embedding-001 принимает один текст на запрос =====
before = captured.length;
const vertexEmbed = await run('gemini_embed', { provider: 'vertex', texts: ['A', 'B'], taskType: 'RETRIEVAL_DOCUMENT', title: 'Doc', dimensions: 4, autoTruncate: false });
calls = captured.slice(before);
assert.equal(calls.length, 2, 'для Vertex по одному predict на каждый текст');
for (let i = 0; i < calls.length; i += 1) {
  assert.equal(calls[i].path, '/v1/projects/test-proj/locations/us-central1/publishers/google/models/gemini-embedding-001:predict');
  assert.equal(calls[i].headers.authorization, 'Bearer vertex-access-token');
  assert.equal(calls[i].body.instances.length, 1);
  assert.equal(calls[i].body.instances[0].content, ['A', 'B'][i]);
  assert.equal(calls[i].body.instances[0].task_type, 'RETRIEVAL_DOCUMENT');
  assert.equal(calls[i].body.instances[0].title, 'Doc');
  assert.deepEqual(calls[i].body.parameters, { outputDimensionality: 4, autoTruncate: false });
}
assert.equal(vertexEmbed.provider, 'vertex');
assert.equal(vertexEmbed.count, 2);
assert.equal(vertexEmbed.dimensions, 4);
assert.deepEqual(vertexEmbed.embeddings[1].values, [0.5, 0.6, 0.7, 0.8]);
assert.equal(vertexEmbed.usage.promptTokenCount, 6);

// ===== Embeddings: валидация входа =====
await assert.rejects(run('gemini_embed', { text: 'x', texts: ['y'] }), /text или texts/);
await assert.rejects(run('gemini_embed', { text: '   ' }), /пуст/);
await assert.rejects(run('gemini_embed', { texts: new Array(9).fill('x') }), /не более 8/);
await assert.rejects(run('gemini_embed', { text: 'x', dimensions: 5000 }), /dimensions/);
await assert.rejects(run('gemini_embed', { text: 'x', taskType: 'NOT_A_TASK' }), /taskType/);
await assert.rejects(run('gemini_embed', { texts: ['ok', ''] }), /texts\[1\]/);
assert.equal(devEmbed.taskType, 'RETRIEVAL_DOCUMENT');

// ===== Подтверждение платных запросов и read-only =====
assert.equal(typeof handlers[0], 'function');
const next = async () => 'NEXT';
let gate = await handlers[0]({ name: 'gemini_generate', arguments: { prompt: 'hi' } }, next);
assert.equal(gate.kind, 'ask');
assert.match(gate.reason, /платный запрос Gemini/);
gate = await handlers[0]({ name: 'gemini_embed', arguments: { text: 'x' } }, next);
assert.equal(gate.kind, 'ask');
assert.equal(await handlers[0]({ name: 'gemini_models', arguments: {} }, next), 'NEXT');
assert.equal(await handlers[0]({ name: 'gemini_count_tokens', arguments: { prompt: 'x' } }, next), 'NEXT');
assert.equal(await handlers[0]({ name: 'gemini_auth', arguments: { action: 'start' } }, next), 'NEXT');

const handlers2 = [];
const ctx2 = {
  tools: { register: () => () => {} },
  skills: { register: () => () => {} },
  effect: () => {},
  on: (event, handler) => { if (event === 'tools/pre-execute') handlers2.push(handler); return () => {}; },
  get: (service) => (service === 'credentials' ? credentials : undefined),
};
apply(ctx2, { ...baseConfig, readOnly: true, confirmGemini: false });
assert.equal(await handlers2[0]({ name: 'gemini_generate', arguments: { prompt: 'hi' } }, next), 'NEXT', 'confirmGemini=false отключает подтверждение');
assert.equal(await handlers2[0]({ name: 'gemini_embed', arguments: { text: 'hi' } }, next), 'NEXT');
gate = await handlers2[0]({ name: 'gmail_send', arguments: { to: 'a@b.c' } }, next);
assert.equal(gate.kind, 'deny', 'readOnly по-прежнему защищает изменяющие Google-инструменты');

// ===== Статус без гранта, forget и ссылка согласия Vertex =====
await run('gemini_auth', { action: 'forget' });
assert.ok(!records.has('dsh-google-workspace/vertex'));
const afterForget = await run('gemini_auth', { action: 'status' });
assert.equal(afterForget.apiKeyConfigured, true, 'forget не удаляет API-ключ Developer API');
assert.equal(afterForget.defaultProvider, 'developer');
assert.equal(afterForget.vertex.authorized, false);
assert.match(registered.get('gemini_auth').output.render({}, afterForget)[0].text, /вход не выполнен/);
const started = await run('gemini_auth', { action: 'start' });
const consent = new URL(started.url);
assert.equal(started.action, 'start');
assert.equal(started.provider, 'vertex');
assert.equal(started.project, 'test-proj');
assert.equal(consent.searchParams.get('scope'), VERTEX_SCOPES.join(' '));
assert.equal(consent.searchParams.get('include_granted_scopes'), null, 'Vertex-грант не должен наследовать scopes Workspace');
assert.equal(consent.searchParams.get('access_type'), 'offline');
assert.equal(consent.searchParams.get('prompt'), 'consent');
assert.match(started.url, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
assert.match(registered.get('gemini_auth').output.render({}, started)[0].text, /cloud-platform/);
const startedAgain = await run('gemini_auth', { action: 'start' });
assert.equal(startedAgain.reused, true);
assert.equal(startedAgain.url, started.url);
const pending = await run('gemini_auth', { action: 'status' });
assert.equal(pending.vertex.pendingAuth, true);
assert.equal(pending.vertex.authorized, false);

// Закрываем loopback-сервер и снимаем обработчики (как делает хост при выгрузке плагина).
assert.equal(typeof effectFactory, 'function');
const teardown = effectFactory();
assert.equal(typeof teardown, 'function');
teardown();

// ===== Ошибка Developer API не раскрывает ключ =====
mode = 'badkey';
const badGemini = createGemini(resolveConfig({ geminiApiKey: 'bad-secret-key', geminiTimeoutMs: 1000 }), {
  accessToken: async () => 'unused', status: async () => ({}), start: async () => ({}), forget: async () => {},
});
let badError;
try { await badGemini.generate({ prompt: 'hi' }); } catch (error) { badError = error; }
assert.ok(badError, 'ожидалась ошибка API ключа');
assert.match(badError.message, /\[скрыт\]/);
assert.ok(!badError.message.includes('bad-secret-key'));
assert.ok(!badError.message.includes('dev-secret-key'));
mode = 'normal';

// ===== Без настроенных провайдеров — понятная ошибка, а не сетевой вызов =====
const noProvider = createGemini(resolveConfig({}), { accessToken: async () => 'x' });
await assert.rejects(noProvider.generate({ prompt: 'hi' }), /не настроен/);
await assert.rejects(noProvider.generate({ provider: 'vertex', prompt: 'hi' }), /vertexProject/);
await assert.rejects(noProvider.generate({ provider: 'developer', prompt: 'hi' }), /geminiApiKey/);

// ===== Отдельный OAuth-менеджер: пользовательская страница и область только Vertex =====
const vcfg = { ...resolveConfig({ clientId: 'cid', clientSecret: 'sec', tokenFile: '/tmp/unused-dsh-gw-gemini/grant.json' }), profile: 'vertex', scopes: VERTEX_SCOPES };
let vstore = { read: async () => undefined, write: async () => 'memory', clear: async () => {} };
const voauth = createOAuth(ctx, vcfg, vstore, { toolName: 'gemini_auth', includeGrantedScopes: false });
const vstart = await voauth.start();
assert.equal(new URL(vstart.url).searchParams.get('scope'), VERTEX_SCOPES.join(' '));
assert.equal(new URL(vstart.url).searchParams.get('include_granted_scopes'), null);
voauth.dispose();

console.log('ok   gemini flow: 5 инструментов, Developer API (ключ) + Vertex AI (отдельный OAuth), модели, генерация, JSON-схема, токены, embeddings, подтверждения и защита секретов');
process.exit(0);
