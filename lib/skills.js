/**
 * Набор скиллов-сценариев и ролей плагина: чтение SKILL.md, простая проверка
 * frontmatter и регистрация в сервисе skills хоста.
 *
 * @module dsh-google-workspace/skills
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Абсолютный путь к каталогу skills внутри пакета. */
export function bundledSkillsDir() {
  return fileURLToPath(new URL('../skills/', import.meta.url));
}

/** Разбирает SKILL.md: YAML-подобный frontmatter (name, description) и тело. */
export function parseSkillText(input) {
  const raw = String(input ?? '');
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
  if (!match) return { name: '', description: '', content: raw.trim() };
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const item = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!item) continue;
    let value = item[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1).replace(/''/g, "'");
    }
    fields[item[1]] = value;
  }
  return { name: fields.name ?? '', description: fields.description ?? '', content: raw.slice(match[0].length).trim() };
}

/** Читает все скиллы каталога; возвращает корректные определения. */
export function readSkillPack(directory = bundledSkillsDir()) {
  const skills = [];
  const problems = [];
  let entries = [];
  try {
    entries = readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  } catch (error) {
    problems.push('каталог skills недоступен: ' + String(error?.message ?? error));
  }
  for (const entry of entries) {
    let raw;
    try {
      raw = readFileSync(join(directory, entry, 'SKILL.md'), 'utf8');
    } catch {
      problems.push(entry + ': нет SKILL.md');
      continue;
    }
    const parsed = parseSkillText(raw);
    if (!parsed.name.match(SKILL_NAME) || parsed.name !== entry) {
      problems.push(entry + ': name во frontmatter должен совпадать с именем каталога');
      continue;
    }
    if (parsed.description.trim() === '') {
      problems.push(entry + ': пустое description');
      continue;
    }
    if (parsed.content.trim() === '') {
      problems.push(entry + ': пустое тело скилла');
      continue;
    }
    skills.push({
      name: parsed.name,
      description: parsed.description,
      content: parsed.content,
      resourceBase: { kind: 'directory', path: join(directory, entry) },
      source: 'runtime',
    });
  }
  return { skills, problems };
}

/** Имена скиллов, упакованных в плагин. */
export const SKILL_NAMES = readSkillPack().skills.map((skill) => skill.name);

/**
 * Регистрирует скиллы в сервисе skills. Возвращает функцию очистки.
 * @param service сервис skills хоста (ctx.skills).
 * @param warn вывод предупреждений.
 */
export function registerSkills(service, directory = bundledSkillsDir(), warn = () => {}) {
  if (!service || typeof service.register !== 'function') {
    warn('Сервис skills недоступен — скиллы-сценарии не зарегистрированы.');
    return () => {};
  }
  const { skills, problems } = readSkillPack(directory);
  for (const problem of problems) warn(problem);
  const disposers = [];
  for (const skill of skills) {
    try {
      const remove = service.register(skill);
      if (typeof remove === 'function') disposers.push(remove);
    } catch (error) {
      warn('Не удалось зарегистрировать скилл ' + skill.name + ': ' + String(error?.message ?? error));
    }
  }
  return () => {
    for (const remove of disposers.splice(0).reverse()) {
      try {
        remove();
      } catch {
        // Очистка не должна ронять выгрузку плагина.
      }
    }
  };
}
