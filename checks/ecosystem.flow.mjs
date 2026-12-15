/**
 * Проверки Google Ecosystem внутри dsh-google-workspace: классификация, approvals, журнал, реестр.
 */
import assert from 'node:assert/strict';
import { apply } from '../index.js';
import { classifyGoogleTool, isGoogleTool, sanitizeArgs } from '../lib/safety.js';
import { PACKAGE, SOURCES, SKILL_GROUPS, MCP_PRESETS } from '../lib/integrations.manifest.js';
import { resolveConfig } from '../lib/config.js';
import { recordKey, grantFile } from '../lib/store.js';

assert.equal(PACKAGE.name, 'dsh-google-workspace');
for (const source of SOURCES) if (source.id !== 'gwscli-packaged') assert.match(String(source.commit), /^[0-9a-f]{40}$/);
assert.equal(Object.values(SKILL_GROUPS).reduce((n, list) => n + list.length, 0), 38);
assert.ok(MCP_PRESETS.firebase && MCP_PRESETS.analytics && MCP_PRESETS.ads && MCP_PRESETS.workspace);
assert.equal(isGoogleTool('gmail_send'), true);
assert.equal(isGoogleTool('gmail_send_other'), false);
for (const name of ['gmail_search', 'gmail_read', 'gdoc_read', 'gdrive_list', 'gsheet_read', 'tasks_list', 'google_integrations_status', 'gws_auth', 'mcp__google-analytics__run_report', 'mcp__google-analytics__get_account_summaries', 'mcp__google-firebase__firebase_list_projects', 'mcp__google-firebase__developerknowledge_search_documents']) assert.equal(classifyGoogleTool(name, {}).mutating, false, name);
for (const name of ['gmail_send', 'gmail_reply', 'gmail_forward', 'drive_upload', 'drive_download', 'gdrive_trash', 'gdrive_share', 'gdoc_append', 'gsheet_write', 'gslides_add_slide', 'calendar_create_event', 'contacts_save', 'tasks_delete', 'mcp__google-ads__create_campaign', 'mcp__google-ads__confirm_campaign_change', 'mcp__google-ads__execute_mutation', 'mcp__google-firebase__firebase_deploy', 'mcp__google-firebase__firebase_update_environment']) { if (name !== 'drive_download') assert.equal(classifyGoogleTool(name, {}).mutating, true, name); }
assert.equal(classifyGoogleTool('drive_download', {}).mutating, false);
assert.equal(classifyGoogleTool('gmail_labels', { action: 'list' }).mutating, false);
assert.equal(classifyGoogleTool('gmail_labels', { action: 'delete' }).mutating, true);
assert.equal(classifyGoogleTool('tasks_lists', { action: 'list' }).mutating, false);
assert.equal(classifyGoogleTool('tasks_lists', { action: 'delete' }).mutating, true);
assert.equal(classifyGoogleTool('gdrive_comments', { action: 'list' }).mutating, false);
assert.equal(classifyGoogleTool('gdrive_comments', { action: 'reply' }).mutating, true);
assert.equal(classifyGoogleTool('gmail_draft', { action: 'list' }).mutating, false);
assert.equal(classifyGoogleTool('gmail_draft', { action: 'send' }).mutating, true);
const redacted = sanitizeArgs({ token: 'secret-value', nested: { refreshToken: 'abc' }, text: 'x'.repeat(400) });
assert.equal(redacted.token, '[скрыто]');
assert.equal(redacted.nested.refreshToken, '[скрыто]');
assert.ok(redacted.text.length <= 241);

const listeners = new Map();
let effect;
const ctx = {
  tools: { register: () => () => {} },
  skills: { register: () => () => {} },
  on: (event, fn) => { listeners.set(event, fn); return () => {}; },
  effect: (fn) => { effect = fn; },
};
apply(ctx, { readOnly: true, confirmMutations: true, tokenFile: '/tmp/nonexistent-dsh-google/grant.json' });
assert.ok(listeners.has('tools/pre-execute'));
assert.ok(listeners.has('tools/result'));
const pre = listeners.get('tools/pre-execute');
let nextCalls = 0;
const next = async () => { nextCalls += 1; return { kind: 'allow' }; };
assert.equal((await pre({ name: 'gmail_send', arguments: {} }, next)).kind, 'deny');
assert.equal(nextCalls, 0);
assert.equal((await pre({ name: 'gmail_search', arguments: {} }, next)).kind, 'allow');
assert.equal(nextCalls, 1);
assert.equal((await pre({ name: 'bash', arguments: {} }, next)).kind, 'allow');
assert.equal(nextCalls, 2);
assert.equal(typeof effect, 'function');
effect();
const listeners2 = new Map();
const ctx2 = { tools: { register: () => () => {} }, skills: { register: () => () => {} }, on: (event, fn) => { listeners2.set(event, fn); return () => {}; }, effect: (fn) => { effect = fn; } };
apply(ctx2, { tokenFile: '/tmp/nonexistent-dsh-google/grant.json' });
const ask = await listeners2.get('tools/pre-execute')({ name: 'gmail_send', arguments: {} }, next);
assert.equal(ask.kind, 'ask');
assert.match(ask.reason, /gmail_send/);

const cfgDefault = resolveConfig({ tokenFile: '/tmp/grant.json' });
const cfgWork = resolveConfig({ tokenFile: '/tmp/grant.json', profile: 'work', readOnly: true, confirmMutations: false });
assert.equal(cfgDefault.profile, 'default');
assert.equal(cfgWork.profile, 'work');
assert.equal(cfgDefault.readOnly, false);
assert.equal(cfgDefault.confirmMutations, true);
assert.equal(cfgWork.readOnly, true);
assert.equal(cfgWork.confirmMutations, false);
assert.equal(recordKey(cfgDefault), 'dsh-google-workspace/default');
assert.equal(recordKey(cfgWork), 'dsh-google-workspace/work');
assert.equal(grantFile(cfgDefault), '/tmp/grant.json');
assert.equal(grantFile(cfgWork), '/tmp/grant.work.json');
assert.equal(resolveConfig({ profile: 'плохой профиль!' }).profile, 'default');
const capturedTools = new Map();
const ctx3 = { tools: { register: (def) => (capturedTools.set(def.name, def), () => {}) }, skills: { register: () => () => {} }, on: () => () => {}, effect: () => {} };
apply(ctx3, { tokenFile: '/tmp/nonexistent-dsh-google/grant.json' });
const run = (name, args) => capturedTools.get(name).execute(args ?? {}, {});
const status = await run('google_integrations_status');
assert.equal(status.package.version, '0.10.0');
assert.equal(status.safety.confirmMutations, true);
assert.equal(status.skillGroups.find((g) => g.router === 'google-firebase').upstream.length, 15);
const registry = await run('google_integrations_registry');
assert.equal(registry.sources.length, 4);
assert.ok(registry.mcpPresets.analytics);
const official = await run('google_integrations_skill', { group: 'google-analytics', name: 'google-analytics-data-api-basics' });
assert.match(official.text, /Google Analytics/);
await assert.rejects(() => run('google_integrations_skill', { group: 'google-analytics', name: 'google-analytics-data-api-basics', file: '../../google-cloud/upstream/gcloud/SKILL.md' }), /выходит за пределы/);
await assert.rejects(() => run('google_integrations_skill', { group: 'google-cloud', name: 'нет-такого' }), /не найден/);
console.log('ok   ecosystem: 69 instruments, 38 official skills, safety gate/read-only/audit and lazy skill loading');
