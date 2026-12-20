/**
 * Проверка простой локальной настройки Gemini: gemini_auth action=setup.
 * Реальный loopback HTTP-сервер, без внешних запросов и без реальных ключей.
 * Запуск: node checks/gemini.setup.mjs
 */
import assert from 'node:assert/strict';
import { resolveConfig } from '../lib/config.js';
import { createGemini } from '../lib/gemini.js';

const records = new Map();
const credentials = {
  async readRecord(key) { return records.get(key); },
  async modifyRecord(key, update) { const next = await update(records.get(key)); records.set(key, next); return next; },
};
const ctx = { get: (service) => (service === 'credentials' ? credentials : undefined) };
let oauthStarted = 0;
const vertexOAuth = {
  async status() { return { authorized: false, verified: false, missingScopes: [], pendingAuth: false }; },
  async start() { oauthStarted += 1; return { url: 'https://accounts.google.com/o/oauth2/v2/auth?test=1', redirectUri: 'http://127.0.0.1:1234/oauth2callback', waitMinutes: 15 }; },
  async forget() {},
  async accessToken() { throw new Error('accessToken не должен вызываться в этом тесте'); },
  dispose() {},
};
const cfg = resolveConfig({ clientId: 'cid', clientSecret: 'sec', tokenFile: '/tmp/unused-dsh-gw-setup/grant.json', authWaitMin: 1 });
const gemini = createGemini(cfg, vertexOAuth, ctx);
const KEY = 'test-setup-key-1234567890';
const keyRecord = 'dsh-google-workspace/gemini';
const form = (fields, state) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), redirect: 'manual' });

assert.equal(gemini.apiKeyConfigured, false);
assert.equal(gemini.vertexProject, undefined);

// 1. Ссылка на локальную форму и её страница.
const first = await gemini.startSetup();
const firstUrl = new URL(first.url);
assert.equal(firstUrl.protocol, 'http:');
assert.equal(firstUrl.hostname, '127.0.0.1');
assert.equal(firstUrl.pathname, '/setup');
assert.match(firstUrl.searchParams.get('state'), /^[0-9a-f]{32}$/);
assert.equal(first.waitMinutes, 1);
const pageResponse = await fetch(first.url);
assert.equal(pageResponse.status, 200);
assert.match(pageResponse.headers.get('content-type'), /text\/html/);
assert.equal(pageResponse.headers.get('cache-control'), 'no-store');
assert.match(pageResponse.headers.get('content-security-policy'), /default-src 'none'/);
const page = await pageResponse.text();
assert.match(page, /Gemini в dsh-google-workspace/);
assert.match(page, /https:\/\/aistudio\.google\.com\/apikey/);
assert.match(page, /method="post" action="\/save\?state=[0-9a-f]{32}"/);
assert.match(page, /name="apiKey" type="password"/);
assert.match(page, /name="vertexProject"/);
assert.ok(!page.includes(KEY));

// 2. Чужой state и неверные данные отклоняются, запись не создаётся.
const forged = await fetch(firstUrl.origin + '/save?state=wrong', form({ apiKey: KEY }, 'wrong'));
assert.equal(forged.status, 403);
assert.match(await forged.text(), /ссылка устарела/i);
assert.equal(records.has(keyRecord), false);
const empty = await fetch(firstUrl.origin + '/save?state=' + firstUrl.searchParams.get('state'), form({ apiKey: '', vertexProject: '', vertexLocation: 'global' }));
assert.equal(empty.status, 400);
assert.match(await empty.text(), /Введите API-ключ/);
assert.equal(records.has(keyRecord), false);
const badKey = await fetch(firstUrl.origin + '/save?state=' + firstUrl.searchParams.get('state'), form({ apiKey: 'bad key with spaces', vertexLocation: 'global' }));
assert.equal(badKey.status, 400);
assert.match(await badKey.text(), /API-ключ выглядит некорректно/);
assert.equal(records.has(keyRecord), false);
const badProject = await fetch(firstUrl.origin + '/save?state=' + firstUrl.searchParams.get('state'), form({ apiKey: 'short', vertexProject: 'плохой проект!', vertexLocation: 'global' }));
assert.equal(badProject.status, 400);
assert.match(await badProject.text(), /ID проекта/);
assert.equal(records.has(keyRecord), false);

// 3. Сохранение API-ключа: credentials, немедленная готовность, ключ не эхо.
const saved = await fetch(firstUrl.origin + '/save?state=' + firstUrl.searchParams.get('state'), form({ apiKey: KEY, vertexProject: '', vertexLocation: 'global' }));
assert.equal(saved.status, 200);
const savedHtml = await saved.text();
assert.match(savedHtml, /API-ключ Gemini Developer API сохранён/);
assert.ok(!savedHtml.includes(KEY), 'ключ не должен возвращаться в HTML');
const record1 = records.get(keyRecord);
assert.equal(record1.kind, 'grant');
assert.equal(record1.payload.apiKey, KEY);
assert.equal(record1.payload.vertexProject, undefined);
assert.equal(gemini.apiKeyConfigured, true);
assert.equal(gemini.vertexProject, undefined);
assert.equal(gemini.resolveProvider('auto'), 'developer');
const status1 = await gemini.authStatus();
assert.equal(status1.apiKeyConfigured, true);
assert.equal(status1.defaultProvider, 'developer');
assert.equal(status1.vertex.configured, false);

// 4. Повторная форма не показывает ключ, но позволяет добавить проект и регион.
await new Promise((resolve) => setTimeout(resolve, 220));
const second = await gemini.startSetup();
assert.notEqual(second.url, first.url);
const page2 = await (await fetch(second.url)).text();
assert.match(page2, /API-ключ уже сохранён/);
assert.ok(!page2.includes(KEY), 'форма не должна показывать сохранённый ключ');
const secondUrl = new URL(second.url);
const savedProject = await fetch(secondUrl.origin + '/save?state=' + secondUrl.searchParams.get('state'), form({ apiKey: '', vertexProject: 'my-vertex-project', vertexLocation: 'us-central1' }));
assert.equal(savedProject.status, 200);
const projectHtml = await savedProject.text();
assert.match(projectHtml, /Проект Vertex AI сохранён/);
assert.match(projectHtml, /Ключ Developer API оставлен без изменений/);
assert.ok(!projectHtml.includes(KEY));
const record2 = records.get(keyRecord);
assert.equal(record2.payload.apiKey, KEY, 'пустое поле ключа не должно стирать сохранённый ключ');
assert.equal(record2.payload.vertexProject, 'my-vertex-project');
assert.equal(record2.payload.vertexLocation, 'us-central1');
assert.equal(gemini.apiKeyConfigured, true);
assert.equal(gemini.vertexProject, 'my-vertex-project');
assert.equal(gemini.vertexLocation, 'us-central1');
const status2 = await gemini.authStatus();
assert.equal(status2.defaultProvider, 'developer');
assert.equal(status2.vertex.configured, true);
assert.equal(status2.vertex.project, 'my-vertex-project');
assert.equal(status2.vertex.location, 'us-central1');
const started = await gemini.startVertex();
assert.equal(started.project, 'my-vertex-project');
assert.equal(started.location, 'us-central1');
assert.equal(oauthStarted, 1);

// 5. Новый экземпляр (как после перезапуска) читает сохранённое из credentials.
const restarted = createGemini(cfg, vertexOAuth, ctx);
const statusRestarted = await restarted.authStatus();
assert.equal(statusRestarted.apiKeyConfigured, true);
assert.equal(statusRestarted.vertex.configured, true);
assert.equal(restarted.resolveProvider('auto'), 'developer');

gemini.dispose();
restarted.dispose();
await new Promise((resolve) => setTimeout(resolve, 50));
await assert.rejects(() => fetch(first.url), /fetch failed|ECONNREFUSED|socket|connect/i);

console.log('ok   gemini setup: локальная форма, валидация, credentials, живое сохранение ключа/проекта, повторное чтение и dispose');
process.exit(0);
