/**
 * Google Ecosystem Manager внутри dsh-google-workspace:
 * статус интеграций, реестр официальных навыков и ленивое чтение официальных инструкций.
 *
 * @module dsh-google-workspace/integrations
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE, SOURCES, SKILL_GROUPS, MCP_PRESETS, DOCS } from './integrations.manifest.js';

const PACKAGE_DIR = fileURLToPath(new URL('..', import.meta.url));
const SKILLS_DIR = join(PACKAGE_DIR, 'skills');

function toolVersion(command, args) {
  try {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 5000 });
    if (result.error) return undefined;
    return String(result.stdout ?? '').split('\n').map((line) => line.trim()).find((line) => line !== '') || undefined;
  } catch { return undefined; }
}
function findBinary(name, candidates) {
  for (const dir of candidates) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}
export function binaryReport() {
  const pathDirs = String(process.env.PATH ?? '').split(':').filter(Boolean);
  const dirs = [process.env.DSH_GOOGLE_TOOLS_DIR, join(homedir(), '.local', 'bin'), join(homedir(), '.dsh', 'google-tools', 'bin'), ...pathDirs].filter(Boolean);
  const binaries = {};
  for (const [key, name, args] of [['gwscli', 'gwscli', ['version']], ['gcloud', 'gcloud', ['version']], ['firebase', 'firebase', ['--version']], ['uv', 'uv', ['--version']], ['analytics_mcp', 'analytics-mcp', null], ['ads_mcp', 'google-ads-mcp', null]]) {
    const found = findBinary(name, dirs);
    binaries[key] = { found: Boolean(found), path: found ?? '', version: found && args ? (toolVersion(found, args) ?? '') : '' };
  }
  return binaries;
}
export function readWorkspaceVersion() {
  try { const pkg = JSON.parse(readFileSync(join(PACKAGE_DIR, 'package.json'), 'utf8')); return { installed: true, version: pkg.version, name: pkg.name }; }
  catch { return { installed: false }; }
}
function text(lines) { return [{ type: 'text', text: lines.filter(Boolean).join('\n') }]; }
const anyObject = { type: 'object', additionalProperties: true };
function objectSchema(properties, required) { const schema = { type: 'object', properties: properties ?? {} }; if (Array.isArray(required) && required.length) schema.required = required; return schema; }
function stringArg(args, key) { const value = args?.[key]; return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined; }
function requiredString(args, key) { const value = stringArg(args, key); if (value === undefined) throw new Error('Нужен параметр ' + key); return value; }

export function buildEcosystemTools({ ctx, cfg }) {
  const definitions = [
    {
      name: 'google_integrations_status',
      description: 'Показывает состояние Google Ecosystem в DSH: версию dsh-google-workspace, доступность CLI (gwscli, gcloud, firebase, uv, analytics-mcp, google-ads-mcp), группы официальных навыков, MCP-серверы и режим безопасности (readOnly, подтверждения, журнал). Только чтение.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: { schema: anyObject, render: (_args, value) => text([
        'dsh-google-workspace ' + value.package?.version,
        'CLI: ' + Object.entries(value.cli ?? {}).map(([k, v]) => k + '=' + (v.found ? (v.version || 'ok') : 'нет')).join(', '),
        'Официальные навыки: ' + (value.skillGroups ?? []).map((g) => g.router + ' (' + g.upstream.length + ')').join(', '),
        'Безопасность: readOnly=' + value.safety?.readOnly + ', confirmMutations=' + value.safety?.confirmMutations + ', auditLog=' + value.safety?.auditLog,
        'MCP-серверы: ' + ((value.mcpServers ?? []).length ? value.mcpServers.map((s) => (s.name ?? '?') + ':' + (s.status ?? '?')).join(', ') : 'нет данных mcp-manager'),
      ]) },
      async execute() {
        let mcpServers = [];
        let mcpNote = '';
        try {
          let manager;
          try { if (typeof ctx.get === 'function') manager = ctx.get('mcpManager'); } catch { /* сервис не внедрён */ }
          if (!manager) { try { manager = ctx.mcpManager; } catch { /* сервис не внедрён */ } }
          if (manager && typeof manager.list === 'function') {
            const list = await Promise.resolve(manager.list());
            mcpServers = (Array.isArray(list) ? list : []).map((item) => ({ name: item.name ?? item.serverName, configured: item.configured, status: typeof item.status === 'object' ? (item.status?.state ?? item.status?.kind ?? JSON.stringify(item.status)) : item.status }));
          } else mcpNote = 'mcpManager недоступен через ctx.get; MCP-строки бандла работают как отдельные mcp-client rows';
          if (manager && mcpServers.length === 0) mcpNote = 'mcpManager не перечисляет отдельные mcp-client rows бандла: google-firebase и google-analytics подключены в cordis.patch.yml с toolLoading on-demand';
        } catch (e) { mcpNote = String(e?.message ?? e); }
        return {
          package: PACKAGE,
          workspace: readWorkspaceVersion(),
          cli: binaryReport(),
          sources: SOURCES.map((s) => ({ id: s.id, title: s.title, commit: s.commit ?? s.version, license: s.license })),
          skillGroups: Object.entries(SKILL_GROUPS).map(([router, upstream]) => ({ router, upstream })),
          mcpServers,
          mcpNote,
          docs: DOCS,
          safety: { readOnly: cfg.readOnly, confirmMutations: cfg.confirmMutations, auditLog: cfg.auditLog },
        };
      },
    },
    {
      name: 'google_integrations_registry',
      description: 'Показывает реестр Google Ecosystem: официальные источники и закреплённые коммиты, группы официальных навыков (router → upstream), пресеты MCP-серверов Google (Firebase, Analytics, Ads, Workspace MCP) с требованиями и ограничениями.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: { schema: anyObject, render: (_args, value) => text(['Источники: ' + value.sources.map((s) => s.id + '@' + String(s.commit ?? s.version ?? '')).join(', '), 'Группы навыков: ' + value.skillGroups.map((g) => g.router + ' → ' + g.upstream.length).join(', '), 'MCP-пресеты: ' + Object.keys(value.mcpPresets).join(', ')]) },
      async execute() { return { package: PACKAGE, sources: SOURCES, skillGroups: Object.entries(SKILL_GROUPS).map(([router, upstream]) => ({ router, upstream })), mcpPresets: MCP_PRESETS, docs: DOCS }; },
    },
    {
      name: 'google_integrations_skill',
      description: 'Возвращает официальную инструкцию Google из реестра (ленивая загрузка). Укажи group (google-cloud, google-firebase, google-ads, google-analytics, google-workspace-cli) и name из списка; необязательно file — относительный путь внутри папки навыка (по умолчанию SKILL.md).',
      parameters: objectSchema({ group: { type: 'string', description: 'Группа официальных навыков.' }, name: { type: 'string', description: 'Имя навыка из google_integrations_status/registry.' }, file: { type: 'string', description: 'Относительный путь внутри папки навыка; по умолчанию SKILL.md.' } }, ['group', 'name']),
      isConcurrencySafe: () => true,
      output: { schema: anyObject, render: (_args, value) => text([value.group + '/' + value.name + ' (' + value.file + '):', '', value.text]) },
      async execute(args) {
        const group = requiredString(args, 'group');
        const skillName = requiredString(args, 'name');
        const file = stringArg(args, 'file') ?? 'SKILL.md';
        if (!SKILL_GROUPS[group] || !SKILL_GROUPS[group].includes(skillName)) throw new Error('Официальный навык не найден в реестре: ' + group + '/' + skillName + '. Доступно: ' + (SKILL_GROUPS[group] ?? []).join(', '));
        const base = resolve(SKILLS_DIR, group, 'upstream', skillName);
        const target = resolve(base, file);
        if (target !== base && !target.startsWith(base + sep)) throw new Error('Путь выходит за пределы навыка.');
        const info = await stat(target);
        if (!info.isFile()) throw new Error('Не файл: ' + file);
        if (info.size > 2 * 1024 * 1024) throw new Error('Файл больше 2 МБ.');
        const content = await readFile(target, 'utf8');
        return { group, name: skillName, file, source: SOURCES.find((s) => s.id === (group === 'google-firebase' ? 'firebase-agent-skills' : group === 'google-workspace-cli' ? 'gwscli-packaged' : 'google-skills'))?.repository, bytes: info.size, text: content };
      },
    },
  ];
  return definitions.map((definition) => ({ ...definition, async execute(args, exec) { const value = await definition.execute(args, exec); return value === undefined ? value : JSON.parse(JSON.stringify(value)); } }));
}
export { PACKAGE, SOURCES, SKILL_GROUPS, MCP_PRESETS, DOCS };
