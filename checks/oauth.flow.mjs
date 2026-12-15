/**
 * Живая проверка OAuth-потока: loopback-сервер, PKCE-ссылка, обмен кода, хранение гранта,
 * обновление access-токена. Запросы к Google подменены заглушкой.
 *
 * Запуск: node checks/oauth.flow.mjs
 */
import assert from 'node:assert/strict';
import { rm, stat } from 'node:fs/promises';
import { createOAuth } from '../lib/oauth.js';
import { createStore } from '../lib/store.js';
import { resolveConfig } from '../lib/config.js';

const TOKEN_FILE = '/tmp/dsh-gw-check/grant.json';
const cfg = resolveConfig({
  clientId: 'cid.apps.googleusercontent.com',
  clientSecret: 'secret',
  port: 53991,
  tokenFile: TOKEN_FILE,
  timeoutMs: 5000,
});

const realFetch = globalThis.fetch;
const calls = [];
globalThis.fetch = async (url, init) => {
  const target = String(url);
  calls.push({ url: target, body: init?.body ? String(init.body) : '' });
  if (target.startsWith('https://oauth2.googleapis.com/token')) {
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600, scope: 'docs sheets' }),
    };
  }
  if (target.startsWith('https://www.googleapis.com/oauth2/v3/userinfo')) {
    return { ok: true, status: 200, json: async () => ({ email: 'user@example.com' }) };
  }
  throw new Error('неожиданный запрос: ' + target);
};

const context = { get: () => undefined };
const store = createStore(context, cfg);
const oauth = createOAuth(context, cfg, store);

await rm('/tmp/dsh-gw-check', { recursive: true, force: true });

// 1. Ссылка согласия и loopback-сервер.
const started = await oauth.start();
const consent = new URL(started.url);
assert.equal(consent.searchParams.get('code_challenge_method'), 'S256');
assert.equal(consent.searchParams.get('access_type'), 'offline');
assert.equal(started.redirectUri, 'http://127.0.0.1:' + started.port + '/oauth2callback');
const state = consent.searchParams.get('state');
assert.ok(state && state.length === 32);

// 2. Чужой state отклоняется.
const forged = await realFetch(started.redirectUri + '?code=x&state=wrong');
assert.equal(forged.status, 400);

// 3. Настоящий редирект обменивает код и сохраняет грант.
const callback = await realFetch(started.redirectUri + '?code=good&state=' + state);
assert.equal(callback.status, 200);
const html = await callback.text();
assert.match(html, /Доступ выдан/);
assert.match(html, /user@example\.com/);

const grant = await store.read();
assert.equal(grant.refreshToken, 'rt-1');
assert.equal(grant.email, 'user@example.com');
assert.deepEqual(grant.scopes, ['docs', 'sheets']);
const mode = (await stat(TOKEN_FILE)).mode & 0o777;
assert.equal(mode, 0o600);
const exchangeCall = calls.find((call) => call.body.includes('grant_type=authorization_code'));
assert.ok(exchangeCall.body.includes('code_verifier='), 'PKCE-verifier должен уходить в обмен кода');
assert.ok(exchangeCall.body.includes('redirect_uri=http%3A%2F%2F127.0.0.1'));

// 4. Кэш access-токена работает без нового запроса.
const before = calls.length;
assert.equal(await oauth.accessToken(), 'at-1');
assert.equal(calls.length, before);

// 5. Новый экземпляр (после перезапуска плагина) обновляет токен по refresh-токену.
const oauth2 = createOAuth(context, cfg, store);
assert.equal(await oauth2.accessToken(), 'at-1');
const refreshCall = calls.find((call) => call.body.includes('grant_type=refresh_token'));
assert.ok(refreshCall, 'должен быть запрос обновления токена');
assert.ok(refreshCall.body.includes('refresh_token=rt-1'));

// 6. status показывает аккаунт, forget удаляет грант.
const status = await oauth2.status();
assert.equal(status.authorized, true);
assert.equal(status.email, 'user@example.com');
assert.equal(status.verified, true);
await oauth2.forget();
assert.equal(await store.read(), undefined);
assert.equal((await oauth2.status()).authorized, false);

oauth.dispose();
oauth2.dispose();
await rm('/tmp/dsh-gw-check', { recursive: true, force: true });
console.log('ok   oauth flow: ссылка → редирект → обмен → хранение → refresh → forget');
process.exit(0);
