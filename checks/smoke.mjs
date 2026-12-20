/**
 * Смоук-проверка: конфигурация, OAuth-ссылка, разбор документа, нормализация значений
 * и регистрация инструментов на поддельном контексте хоста.
 *
 * Запуск: node checks/smoke.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Проверки не должны видеть реальные файлы пользователя: подменяем HOME до первых вызовов.
process.env.HOME = mkdtempSync(join(tmpdir(), 'dsh-gw-check-home-'));
process.env.USERPROFILE = process.env.HOME;

import { apply } from '../index.js';
import { resolveConfig, DEFAULT_SCOPES } from '../lib/config.js';
import { buildAuthUrl } from '../lib/oauth.js';
import { appendPrefix, flattenDocument, documentEndIndex } from '../lib/text.js';
import { fileIdOf, normalizeValues, toRange } from '../lib/tools.js';
import { SKILL_NAMES, readSkillPack, parseSkillText } from '../lib/skills.js';
import { PACKAGE } from '../lib/integrations.manifest.js';

const checks = [];
const check = (name, run) => checks.push({ name, run });

check('конфигурация: значения по умолчанию', () => {
  const cfg = resolveConfig(undefined);
  assert.equal(cfg.port, 53682);
  assert.equal(cfg.maxChars, 20000);
  assert.equal(cfg.timeoutMs, 30000);
  assert.deepEqual(cfg.scopes, DEFAULT_SCOPES);
  assert.match(cfg.tokenFile, /grant\.json$/);
});

check('конфигурация: поля строки плагина и отсев мусора', () => {
  const cfg = resolveConfig({ clientId: ' id ', port: 70000, maxChars: 5, scopes: ['a', '', 3] });
  assert.equal(cfg.clientId, 'id');
  assert.equal(cfg.port, 53682);
  assert.equal(cfg.maxChars, 20000);
  assert.deepEqual(cfg.scopes, ['a']);
});

check('OAuth-ссылка содержит обязательные параметры', () => {
  const url = new URL(
    buildAuthUrl({
      clientId: 'cid',
      redirectUri: 'http://127.0.0.1:53682/oauth2callback',
      scopes: DEFAULT_SCOPES,
      state: 'st',
      challenge: 'ch',
    }),
  );
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('client_id'), 'cid');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:53682/oauth2callback');
  assert.equal(url.searchParams.get('scope'), DEFAULT_SCOPES.join(' '));
});

check('документ разбирается в текст, таблицы идут построчно', () => {
  const document = {
    body: {
      content: [
        {
          paragraph: {
            elements: [
              { textRun: { content: 'Заголовок' } },
              { inlineObjectElement: {} },
              { textRun: { content: '\n' } },
            ],
          },
          endIndex: 12,
        },
        {
          table: {
            tableRows: [
              { tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: 'A\n' } }] } }] }] },
              { tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: 'B\n' } }] } }] }] },
            ],
          },
          endIndex: 30,
        },
      ],
    },
  };
  const flat = flattenDocument(document, 1000);
  assert.equal(flat.truncated, false);
  assert.match(flat.text, /Заголовок\[изображение\]/);
  assert.match(flat.text, /\| A \|/);
  assert.match(flat.text, /\| B \|/);
  assert.equal(documentEndIndex(document), 29);
  const short = flattenDocument(document, 5);
  assert.equal(short.truncated, true);
  assert.equal(short.text.length, 5);
});

check('values нормализуются в двумерный массив', () => {
  assert.deepEqual(normalizeValues([['a', 1, true, null]]), [['a', 1, true, '']]);
  assert.deepEqual(normalizeValues(['a', 2]), [['a', 2]]);
  assert.throws(() => normalizeValues([]), /непустым массивом/);
});

check('range: строка передаётся как есть, пустая — ошибка', () => {
  assert.equal(toRange(' Лист1!A1:B2 '), 'Лист1!A1:B2');
  assert.throws(() => toRange(undefined, undefined), /range/);
});

check('apply регистрирует семьдесят четыре инструмента', async () => {
  const registered = [];
  const ctx = {
    tools: { register: (definition) => (registered.push(definition), () => {}) },
    effect: () => {},
  };
  apply(ctx, { tokenFile: '/tmp/nonexistent-dsh-google/grant.json' });
  assert.deepEqual(
    registered.map((item) => item.name).sort(),
    [
      "calendar_create_event",
      "calendar_delete",
      "calendar_events",
      "calendar_freebusy",
      "calendar_list",
      "calendar_update",
      "contacts_groups",
      "contacts_list",
      "contacts_save",
      "contacts_search",
      "drive_download",
      "drive_upload",
      "ga4_properties",
      "ga4_report",
      "gchat_messages",
      "gchat_send",
      "gchat_spaces",
      "gdoc_append",
      "gdoc_create",
      "gdoc_insert",
      "gdoc_read",
      "gdoc_replace",
      "gdrive_comments",
      "gdrive_copy",
      "gdrive_create_folder",
      "gdrive_list",
      "gdrive_move",
      "gdrive_search",
      "gdrive_share",
      "gdrive_trash",
      "gemini_auth",
      "gemini_count_tokens",
      "gemini_embed",
      "gemini_generate",
      "gemini_models",
      "gforms_get",
      "gforms_responses",
      "gmail_attachment",
      "gmail_draft",
      "gmail_forward",
      "gmail_labels",
      "gmail_modify",
      "gmail_read",
      "gmail_reply",
      "gmail_search",
      "gmail_send",
      "gmail_thread",
      "gmeet_create_space",
      "gmeet_records",
      "google_integrations_registry",
      "google_integrations_skill",
      "google_integrations_status",
      "gsc_query",
      "gsc_sites",
      "gsheet_append",
      "gsheet_create",
      "gsheet_format",
      "gsheet_read",
      "gsheet_rows",
      "gsheet_sheets",
      "gsheet_write",
      "gslides_add_slide",
      "gslides_create",
      "gslides_read",
      "gslides_replace_text",
      "gws_auth",
      "tasks_add",
      "tasks_clear",
      "tasks_complete",
      "tasks_delete",
      "tasks_list",
      "tasks_lists",
      "tasks_move",
      "tasks_update",
    ],
  );
  for (const definition of registered) {
    assert.equal(typeof definition.description, 'string');
    assert.ok(definition.description.length > 20);
    assert.equal(definition.parameters.type, 'object');
    assert.equal(typeof definition.output.render, 'function');
    assert.equal(typeof definition.execute, 'function');
  }
});

check('без гранта статус честно сообщает об отсутствии доступа', async () => {
  const registered = [];
  const ctx = {
    tools: { register: (definition) => (registered.push(definition), () => {}) },
    effect: () => {},
  };
  apply(ctx, { tokenFile: '/tmp/nonexistent-dsh-google/grant.json' });
  const auth = registered.find((item) => item.name === 'gws_auth');
  const status = await auth.execute({ action: 'status' }, {});
  assert.equal(status.authorized, false);
  assert.match(status.hint, /OAuth-клиент/);
});

check('без ключей операция с документом просит настроить OAuth-клиент', async () => {
  const registered = [];
  const ctx = {
    tools: { register: (definition) => (registered.push(definition), () => {}) },
    effect: () => {},
  };
  apply(ctx, { tokenFile: '/tmp/nonexistent-dsh-google/grant.json' });
  const read = registered.find((item) => item.name === 'gdoc_read');
  await assert.rejects(() => read.execute({ fileId: 'abc' }, {}), /OAuth-клиент/);
});

check('с ключами, но без входа операция просит выполнить вход', async () => {
  const registered = [];
  const ctx = {
    tools: { register: (definition) => (registered.push(definition), () => {}) },
    effect: () => {},
  };
  apply(ctx, {
    clientId: 'cid',
    clientSecret: 'sec',
    tokenFile: '/tmp/nonexistent-dsh-google/grant.json',
  });
  const read = registered.find((item) => item.name === 'gdoc_read');
  await assert.rejects(() => read.execute({ fileId: 'abc' }, {}), /gws_auth/);
});

check('status различает «нет ключей» и «нет входа»', async () => {
  const build = (config) => {
    const registered = [];
    apply(
      { tools: { register: (d) => (registered.push(d), () => {}) }, effect: () => {} },
      config,
    );
    return registered.find((item) => item.name === 'gws_auth');
  };
  const withoutKeys = await build({ tokenFile: '/tmp/nonexistent-dsh-google/grant.json' }).execute(
    { action: 'status' },
    {},
  );
  assert.equal(withoutKeys.authorized, false);
  assert.equal(withoutKeys.clientConfigured, false);
  assert.match(withoutKeys.hint, /OAuth-клиент/);

  const withKeys = await build({
    clientId: 'cid',
    clientSecret: 'sec',
    tokenFile: '/tmp/nonexistent-dsh-google/grant.json',
  }).execute({ action: 'status' }, {});
  assert.equal(withKeys.clientConfigured, true);
  assert.match(withKeys.hint, /gws_auth/);
});

check('volatile-поля конфигурации читаются через .get()', () => {
  const cfg = resolveConfig({
    clientId: { get: () => 'cid' },
    port: { get: () => 54000 },
    maxChars: { get: () => 5000 },
    scopes: { get: () => ['a'] },
  });
  assert.equal(cfg.clientId, 'cid');
  assert.equal(cfg.port, 54000);
  assert.equal(cfg.maxChars, 5000);
  assert.deepEqual(cfg.scopes, ['a']);
});

check('ссылка на файл превращается в id, голый id сохраняется', () => {
  assert.equal(fileIdOf('https://docs.google.com/document/d/abc123456789/edit'), 'abc123456789');
  assert.equal(fileIdOf('https://docs.google.com/spreadsheets/d/xyz987654321/edit#gid=0'), 'xyz987654321');
  assert.equal(fileIdOf('https://drive.google.com/open?id=id0000000001'), 'id0000000001');
  assert.equal(fileIdOf(' abc123456789 '), 'abc123456789');
  assert.equal(fileIdOf(''), undefined);
});

check('appendPrefix отделяет новый абзац от заполненного', () => {
  const paragraph = (text) => ({
    body: {
      content: [
        { paragraph: { elements: [{ textRun: { content: text } }] }, endIndex: text.length + 1 },
        { sectionBreak: {}, endIndex: text.length + 1 },
      ],
    },
  });
  assert.equal(appendPrefix(paragraph('Привет\n')), '\n');
  assert.equal(appendPrefix(paragraph('\n')), '');
  assert.equal(appendPrefix({ body: { content: [] } }), '');
});

check('схемы инструментов не выходят за поддерживаемое подмножество JSON Schema', async () => {
  const allowed = new Set([
    'type',
    'oneOf',
    'properties',
    'required',
    'additionalProperties',
    'items',
    'enum',
    'const',
    'description',
    'title',
    'default',
    'examples',
  ]);
  const problems = [];
  const visit = (node, path) => {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return;
    for (const key of Object.keys(node)) {
      if (!allowed.has(key)) problems.push(path + '.' + key + ' не поддерживается');
    }
    if (Object.hasOwn(node, 'oneOf')) {
      if (Object.hasOwn(node, 'type')) problems.push(path + ': type и oneOf вместе');
      if (!Array.isArray(node.oneOf) || node.oneOf.length < 2) problems.push(path + '.oneOf должен иметь >= 2 ветвей');
      (node.oneOf ?? []).forEach((branch, index) => visit(branch, path + '.oneOf[' + index + ']'));
    }
    for (const [key, child] of Object.entries(node.properties ?? {})) visit(child, path + '.properties.' + key);
    if (node.items !== undefined) visit(node.items, path + '.items');
  };
  const registered = [];
  apply(
    { tools: { register: (definition) => (registered.push(definition), () => {}) }, effect: () => {} },
    { tokenFile: '/tmp/nonexistent-dsh-google/grant.json' },
  );
  for (const definition of registered) {
    visit(definition.parameters, definition.name + '.parameters');
    visit(definition.output.schema, definition.name + '.output');
  }
  assert.deepEqual(problems, []);
});

check('markdown-чтение сохраняет заголовки, списки и таблицы', () => {
  const document = {
    body: {
      content: [
        { paragraph: { paragraphStyle: { namedStyleType: 'HEADING_1' }, elements: [{ textRun: { content: 'Раздел\n' } }] } },
        { paragraph: { bullet: { listId: 'l1', nestingLevel: 0 }, elements: [{ textRun: { content: 'Пункт\n' } }] } },
        { table: { tableRows: [{ tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: 'Ячейка\n' } }] } }] }] }] } },
        { paragraph: { elements: [{ textRun: { content: 'Обычный текст\n' } }] } },
      ],
    },
  };
  const md = flattenDocument(document, 5000, 'markdown');
  assert.match(md.text, /^## Раздел/m);
  assert.match(md.text, /^- Пункт/m);
  assert.match(md.text, /\| Ячейка \|/);
  assert.match(md.text, /Обычный текст/);
  const plain = flattenDocument(document, 5000);
  assert.doesNotMatch(plain.text, /^## Раздел/m);
});

check('набор сценариев и ролей читается без ошибок', () => {
  const pack = readSkillPack();
  assert.equal(pack.problems.length, 0);
  assert.equal(pack.skills.length, 24);
  assert.equal(SKILL_NAMES.length, 24);
  assert.ok(SKILL_NAMES.includes('gws-mail-triage'));
  assert.ok(SKILL_NAMES.includes('gws-persona-executive-assistant'));
  assert.equal(parseSkillText('---\nname: "demo"\ndescription: "Описание"\n---\n\nТело').description, 'Описание');
});

check('apply регистрирует скиллы через сервис skills хоста', async () => {
  const toolsRegistered = [];
  const skillsRegistered = [];
  const ctx = {
    tools: { register: (definition) => (toolsRegistered.push(definition), () => {}) },
    skills: { register: (definition) => (skillsRegistered.push(definition), () => {}) },
    effect: () => {},
  };
  apply(ctx, { tokenFile: '/tmp/nonexistent-dsh-google/grant.json' });
  assert.equal(toolsRegistered.length, 74);
  assert.equal(skillsRegistered.length, 24);
  for (const skill of skillsRegistered) {
    assert.match(skill.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(skill.description.length > 10);
    assert.ok(skill.content.length > 50);
    assert.equal(skill.resourceBase.kind, 'directory');
  }
});

check('локализация и версия: en/ru/zh и 0.12.1', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.12.1');
  assert.equal(PACKAGE.version, pkg.version);
  assert.ok(existsSync(new URL('../README.zh.md', import.meta.url)));
  const titles = new Set();
  for (const code of ['en', 'ru', 'zh']) {
    const locale = JSON.parse(readFileSync(new URL('../locale/' + code + '.json', import.meta.url), 'utf8'));
    assert.ok(locale.meta?.title?.length > 5, code);
    assert.ok(locale.meta.description.includes('74'), code);
    assert.ok(locale.meta.description.includes('24'), code);
    titles.add(locale.meta.title);
  }
  assert.equal(titles.size, 3);
});

let failed = 0;
for (const { name, run } of checks) {
  try {
    await run();
    console.log('ok   ' + name);
  } catch (error) {
    failed += 1;
    console.log('FAIL ' + name);
    console.log(String(error?.stack ?? error));
  }
}
if (failed > 0) {
  console.log('\n' + failed + ' of ' + checks.length + ' failed');
  process.exitCode = 1;
} else {
  console.log('\nall ' + checks.length + ' checks passed');
}
