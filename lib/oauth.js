/**
 * OAuth 2.0 для Google: consent-ссылка, loopback-редирект, обмен кода, refresh токена.
 *
 * @module dsh-google-workspace/oauth
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { CLIENT_SETUP_HINT, SIGN_IN_HINT } from './config.js';

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/userinfo';
const REDIRECT_PATH = '/oauth2callback';

/** Ошибка с подсказкой, что сделать дальше: её видит и модель, и пользователь. */
function hintError(message) {
  return new Error(message);
}

/** Сигнал отмены, ограниченный таймаутом запроса к Google. */
function boundedSignal(signal, ms) {
  const timeout = AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
  if (signal === undefined) return timeout;
  if (timeout === undefined) return signal;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}

/** Собирает ссылку согласия; вынесена отдельно, чтобы её можно было проверить отдельной проверкой. */
export function buildAuthUrl({ clientId, redirectUri, scopes, state, challenge, includeGrantedScopes = true }) {
  const url = new URL(AUTH_ENDPOINT);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', scopes.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  if (includeGrantedScopes !== false) url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

/** Страница для вкладки браузера после редиректа. */
function page(title, message) {
  return (
    '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex">' +
    '<title>' +
    title +
    '</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;display:grid;' +
    'place-items:center;min-height:100vh;background:#f7f7f8;color:#1a1a1a}' +
    'main{max-width:34rem;padding:2rem;background:#fff;border-radius:12px;' +
    'box-shadow:0 2px 16px rgba(0,0,0,.08)}h1{font-size:1.25rem;margin:0 0 .75rem}' +
    'p{margin:0}}</style></head><body><main><h1>' +
    title +
    '</h1><p>' +
    message +
    '</p></main></body></html>'
  );
}

/** Понятное объяснение типовых кодов ошибки Google. */
export function describeOauthError(code, description, toolName = 'gws_auth') {
  const known = {
    access_denied: 'Вы отклонили доступ. Повторите вход и нажмите «Разрешить».',
    invalid_client:
      'Google не принял OAuth-клиент: проверьте clientId и clientSecret и что клиент создан в том же проекте.',
    redirect_uri_mismatch:
      'Google не принял адрес возврата: OAuth-клиент должен быть типа «Desktop app», а не «Web application».',
    invalid_scope: 'Запрошенные разрешения недоступны этому клиенту: проверьте OAuth scopes и включённые API в Google Cloud.',
    invalid_grant: 'Google отклонил код или refresh-токен: начните вход заново (' + toolName + ' action=start).',
    admin_policy_enforced: 'Администратор вашего домена запретил доступ приложения к Google.',
    org_internal: 'Приложение ограничено вашей организацией: войдите аккаунтом из того же домена.',
  };
  return known[code] ?? (description || code);
}

/**
 * Создаёт OAuth-менеджер: один активный поток входа, кэш access-токена, обновление через refresh.
 * @param ctx контекст хоста.
 * @param cfg нормализованная конфигурация.
 * @param store хранилище гранта.
 */
export function createOAuth(ctx, cfg, store, options = {}) {
  let pending;
  let cached;
  const toolName = typeof options.toolName === 'string' && options.toolName !== '' ? options.toolName : 'gws_auth';
  const clientSetupHint = options.clientSetupHint ?? CLIENT_SETUP_HINT;
  const signInHint = options.signInHint ?? SIGN_IN_HINT;
  const successMessage = options.successMessage ??
    'Google Docs и Sheets подключены. Закройте эту вкладку и вернитесь в DeepSeek Harness — ' +
      'агент проверит вход через gws_auth action=status. Если это не тот аккаунт, удалите доступ ' +
      '(gws_auth action=forget) и войдите снова.';

  /** OAuth-клиент из config, переменных окружения или JSON-файла клиента. */
  async function client() {
    let clientId = cfg.clientId;
    let clientSecret = cfg.clientSecret;
    if ((!clientId || !clientSecret) && cfg.clientFile) {
      try {
        const parsed = JSON.parse(await readFile(cfg.clientFile, 'utf8'));
        const node = parsed.installed ?? parsed.web ?? parsed;
        clientId = clientId ?? (typeof node.client_id === 'string' ? node.client_id : undefined);
        clientSecret =
          clientSecret ?? (typeof node.client_secret === 'string' ? node.client_secret : undefined);
      } catch (error) {
        throw hintError(
          'Не удалось прочитать clientFile (' +
            cfg.clientFile +
            '): ' +
            (error instanceof Error ? error.message : String(error)) +
            '. ' +
            CLIENT_SETUP_HINT,
        );
      }
    }
    if (!clientId || !clientSecret) throw hintError(clientSetupHint);
    return { clientId, clientSecret };
  }

  /** Настроен ли OAuth-клиент — от этого зависит подсказка пользователю. */
  async function hasClient() {
    try {
      await client();
      return true;
    } catch {
      return false;
    }
  }

  /** POST на token-endpoint с form-телом. */
  async function postToken(params, signal) {
    const response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'cache-control': 'no-store' },
      body: new URLSearchParams(params),
      signal: boundedSignal(signal, cfg.timeoutMs),
    });
    const text = await response.text();
    let payload;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { error: 'invalid_response', error_description: text };
    }
    if (!response.ok) {
      const code = typeof payload.error === 'string' ? payload.error : 'http_' + response.status;
      throw hintError('Google OAuth: ' + describeOauthError(code, payload.error_description, toolName));
    }
    return payload;
  }

  /** Действующий access-токен; обновляет его по refresh-токену при истечении. */
  async function accessToken(signal) {
    const grant = await store.read();
    if (!grant || typeof grant.refreshToken !== 'string' || grant.refreshToken === '') {
      throw hintError((await hasClient()) ? signInHint : clientSetupHint);
    }
    if (
      cached &&
      cached.refreshToken === grant.refreshToken &&
      cached.expiresAt - 60000 > Date.now()
    ) {
      return cached.accessToken;
    }
    const { clientId, clientSecret } = await client();
    const payload = await postToken(
      {
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: grant.refreshToken,
        grant_type: 'refresh_token',
      },
      signal,
    );
    if (typeof payload.access_token !== 'string' || payload.access_token === '') {
      throw hintError('Google OAuth: token-endpoint не вернул access_token. Начните вход заново (' + toolName + ' action=start).');
    }
    const expiresIn = Number.isFinite(payload.expires_in) ? payload.expires_in : 3600;
    cached = {
      accessToken: payload.access_token,
      refreshToken: grant.refreshToken,
      expiresAt: Date.now() + expiresIn * 1000,
    };
    if (typeof payload.refresh_token === 'string' && payload.refresh_token !== grant.refreshToken) {
      await store.write({ ...grant, refreshToken: payload.refresh_token, updatedAt: new Date().toISOString() });
      cached.refreshToken = payload.refresh_token;
    }
    return cached.accessToken;
  }

  /** Сведения об аккаунте по текущему или явно переданному access-токену. */
  async function account(signal, tokenOverride) {
    const token =
      typeof tokenOverride === 'string' && tokenOverride !== '' ? tokenOverride : await accessToken(signal);
    const response = await fetch(USERINFO_ENDPOINT, {
      headers: { authorization: 'Bearer ' + token, 'cache-control': 'no-store' },
      signal: boundedSignal(signal, cfg.timeoutMs),
    });
    if (!response.ok) return undefined;
    const payload = await response.json();
    return typeof payload.email === 'string' ? { email: payload.email } : undefined;
  }

  /** Обмен кода авторизации на токены и сохранение доступа. */
  async function exchange(code, redirectUri, verifier) {
    const { clientId, clientSecret } = await client();
    const payload = await postToken({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    });
    const expiresIn = Number.isFinite(payload.expires_in) ? payload.expires_in : 3600;
    if (typeof payload.access_token === 'string') {
      cached = {
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token,
        expiresAt: Date.now() + expiresIn * 1000,
      };
    }
    const grant = {
      refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : undefined,
      scopes: typeof payload.scope === 'string' ? payload.scope.split(' ') : cfg.scopes,
      obtainedAt: new Date().toISOString(),
      redirectUri,
    };
    if (!grant.refreshToken) {
      throw hintError(
        'Google не вернул refresh-токен. Удалите доступ приложения на ' +
          'https://myaccount.google.com/permissions и повторите вход через ' + toolName + ' action=start.',
      );
    }
    try {
      const profile = await account(undefined, payload.access_token);
      if (profile) grant.email = profile.email;
    } catch {
      // E-mail нужен только для отчёта.
    }
    const where = await store.write(grant);
    return { grant, where };
  }

  /** Закрывает открытый поток входа. */
  function closePending() {
    if (!pending) return;
    try {
      pending.server.closeIdleConnections?.();
      pending.server.close();
    } catch {
      // Сервер мог уже закрыться после успешного редиректа.
    }
    if (pending.timer) clearTimeout(pending.timer);
    if (pending.graceTimer) clearTimeout(pending.graceTimer);
    pending = undefined;
  }

  /** Занимает первый свободный порт из диапазона cfg.port..cfg.port+9. */
  async function listen(server) {
    let lastError;
    for (let offset = 0; offset < 10; offset += 1) {
      const port = cfg.port + offset;
      try {
        await new Promise((resolve, reject) => {
          const onError = (error) => {
            server.off('listening', onListening);
            reject(error);
          };
          const onListening = () => {
            server.off('error', onError);
            resolve();
          };
          server.once('error', onError);
          server.once('listening', onListening);
          server.listen(port, '127.0.0.1');
        });
        return port;
      } catch (error) {
        lastError = error;
      }
    }
    throw hintError(
      'Не удалось занять loopback-порт для входа (' +
        cfg.port +
        '-' +
        (cfg.port + 9) +
        '): ' +
        (lastError instanceof Error ? lastError.message : String(lastError)) +
        '. Укажите свободный порт в config как port.',
    );
  }

  /** Открывает поток входа и возвращает ссылку согласия (или уже открытую ссылку). */
  async function start() {
    if (pending && !pending.expired && pending.info) return { ...pending.info, reused: true };
    closePending();
    const { clientId } = await client();
    const state = randomBytes(16).toString('hex');
    const verifier = randomBytes(48).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const session = { expired: false, info: undefined, server: undefined, timer: undefined, graceTimer: undefined };
    let redirectUri = '';

    const respond = (response, status, title, message) => {
      response.writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      response.end(page(title, message));
    };

    const server = createServer((request, response) => {
      void (async () => {
        try {
          const url = new URL(request.url ?? '/', 'http://127.0.0.1');
          if (url.pathname !== REDIRECT_PATH) {
            respond(response, 404, 'Не найдено', 'Этот адрес не обслуживает вход в Google.');
            return;
          }
          if (session.expired) {
            respond(
              response,
              410,
              'Ссылка истекла',
              'Время на вход истекло. Попросите агента снова выполнить ' + toolName + ' action=start и откройте новую ссылку.',
            );
            return;
          }
          if (url.searchParams.get('state') !== state) {
            respond(
              response,
              400,
              'Ссылка не подходит',
              'Эта ссылка устарела или открыта из другого окна. Попросите агента выполнить ' + toolName + ' action=start заново.',
            );
            return;
          }
          const error = url.searchParams.get('error');
          if (error) {
            respond(response, 400, 'Доступ не выдан', describeOauthError(error, url.searchParams.get('error_description') ?? '', toolName));
            closePending();
            return;
          }
          const code = url.searchParams.get('code');
          if (!code) {
            respond(response, 400, 'Нет кода авторизации', 'Google не вернул код. Начните вход заново: ' + toolName + ' action=start.');
            closePending();
            return;
          }
          const saved = await exchange(code, redirectUri, verifier);
          respond(
            response,
            200,
            'Доступ выдан' + (saved.grant.email ? ': ' + saved.grant.email : ''),
            successMessage,
          );
          closePending();
        } catch (failure) {
          const message = failure instanceof Error ? failure.message : String(failure);
          try {
            respond(response, 500, 'Не удалось завершить вход', message);
          } catch {
            // Вкладка могла уже закрыться.
          }
          closePending();
        }
      })();
    });

    const port = await listen(server);
    redirectUri = 'http://127.0.0.1:' + port + REDIRECT_PATH;
    session.server = server;
    pending = session;
    session.timer = setTimeout(() => {
      session.expired = true;
      session.graceTimer = setTimeout(() => {
        if (pending === session) closePending();
      }, 120000);
      session.graceTimer.unref?.();
    }, cfg.authWaitMin * 60000);
    session.timer.unref?.();

    session.info = {
      url: buildAuthUrl({ clientId, redirectUri, scopes: cfg.scopes, state, challenge, includeGrantedScopes: options.includeGrantedScopes !== false }),
      redirectUri,
      port,
      waitMinutes: cfg.authWaitMin,
    };
    return session.info;
  }

  /** Текущее состояние доступа без изменения данных. */
  async function status(signal) {
    const pendingAuth = pending !== undefined && !pending.expired;
    const grant = await store.read();
    if (!grant || typeof grant.refreshToken !== 'string' || grant.refreshToken === '') {
      const clientConfigured = await hasClient();
      return {
        authorized: false,
        clientConfigured,
        pendingAuth,
        hint: clientConfigured ? SIGN_IN_HINT : CLIENT_SETUP_HINT,
      };
    }
    let email = typeof grant.email === 'string' ? grant.email : undefined;
    let verified = false;
    try {
      const profile = await account(signal);
      if (profile) {
        email = profile.email;
        verified = true;
      }
    } catch {
      // Отчёт остаётся верным и без проверки: доступ сохранён.
    }
    const granted = Array.isArray(grant.scopes) ? grant.scopes : [];
    const missingScopes = cfg.scopes.filter((scope) => !granted.includes(scope));
    return {
      authorized: true,
      verified,
      email,
      scopes: granted.length > 0 ? granted : cfg.scopes,
      missingScopes,
      obtainedAt: typeof grant.obtainedAt === 'string' ? grant.obtainedAt : undefined,
      pendingAuth,
    };
  }

  /** Полный выход: закрывает поток входа, чистит кэш и сохранённый доступ. */
  async function forget() {
    closePending();
    cached = undefined;
    await store.clear();
  }

  return { start, status, forget, accessToken, dispose: closePending, client };
}
