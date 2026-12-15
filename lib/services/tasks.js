/**
 * Инструменты Google Tasks: списки, задачи, изменение, удаление, перемещение и очистка.
 *
 * @module dsh-google-workspace/tools/tasks
 */
import { anyObject, objectSchema, text, stringArg, requiredString } from '../helpers.js';

const TASKS = 'https://tasks.googleapis.com/tasks/v1';

/** Представление задачи для ответа. */
function taskView(task) {
  return {
    id: task.id,
    title: typeof task.title === 'string' ? task.title : '',
    notes: typeof task.notes === 'string' ? task.notes : '',
    due: typeof task.due === 'string' ? task.due : '',
    status: task.status === 'completed' ? 'completed' : 'needsAction',
    completed: task.status === 'completed',
    completedAt: typeof task.completed === 'string' ? task.completed : '',
    parent: typeof task.parent === 'string' ? task.parent : '',
    position: typeof task.position === 'string' ? task.position : '',
  };
}

/** Срок в формате RFC3339; дата без времени дополняется полночью UTC. */
function dueValue(raw) {
  return raw.includes('T') ? raw : raw + 'T00:00:00.000Z';
}

/** Собирает определения инструментов Google Tasks. */
export function buildTasksTools({ google }) {
  const definitions = [
    {
      name: 'tasks_lists',
      description: 'Работает со списками задач Google Tasks. action=list (по умолчанию) показывает списки и их id; create создаёт список по title; rename переименовывает список listId; delete удаляет список вместе с задачами.',
      parameters: objectSchema({
        action: { type: 'string', enum: ['list', 'create', 'rename', 'delete'], description: 'list (по умолчанию), create, rename или delete.' },
        title: { type: 'string', description: 'Название списка для create и rename.' },
        listId: { type: 'string', description: 'Id списка для rename и delete.' },
      }),
      isConcurrencySafe: (args) => (args?.action ?? 'list') === 'list',
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.action === 'create' || value.action === 'rename') return text(['Список задач «' + value.list.title + '» — ' + value.list.id]);
          if (value.action === 'delete') return text(['Список ' + value.listId + ' удалён вместе с задачами.']);
          return text(['Списки задач:', ...value.lists.map((list) => '- ' + list.title + ' — ' + list.id)]);
        },
      },
      async execute(args, exec) {
        const action = stringArg(args, 'action') ?? 'list';
        if (action === 'list') {
          const payload = await google.listTaskLists(exec?.signal);
          const lists = (Array.isArray(payload.items) ? payload.items : []).map((item) => ({ id: item.id, title: typeof item.title === 'string' ? item.title : '' }));
          return { action, count: lists.length, lists };
        }
        if (action === 'create') {
          const title = requiredString(args, 'title', 'название списка');
          const created = await google.call(TASKS + '/users/@me/lists', { method: 'POST', body: { title }, signal: exec?.signal, action: 'создании списка задач' });
          return { action, list: { id: created.id, title: created.title ?? title } };
        }
        const listId = requiredString(args, 'listId', 'id списка из tasks_lists');
        if (action === 'rename') {
          const title = requiredString(args, 'title', 'новое название списка');
          const updated = await google.call(TASKS + '/users/@me/lists/' + encodeURIComponent(listId), { method: 'PATCH', body: { title }, signal: exec?.signal, action: 'переименовании списка задач' });
          return { action, list: { id: listId, title: updated.title ?? title } };
        }
        if (action === 'delete') {
          await google.call(TASKS + '/users/@me/lists/' + encodeURIComponent(listId), { method: 'DELETE', signal: exec?.signal, action: 'удалении списка задач' });
          return { action, listId, deleted: true };
        }
        throw new Error('Неизвестное действие списков задач: ' + action);
      },
    },
    {
      name: 'tasks_list',
      description: 'Показывает задачи списка Google Tasks. По умолчанию — незакрытые задачи списка по умолчанию; showCompleted=true добавит выполненные. Выдаёт до 100 задач и nextPageToken для продолжения.',
      parameters: objectSchema({
        listId: { type: 'string', description: 'Id списка из tasks_lists; по умолчанию @default.' },
        showCompleted: { type: 'boolean', description: 'Показывать выполненные (по умолчанию false).' },
        limit: { type: 'integer', description: 'Сколько задач вернуть, 1-100 (по умолчанию 50).' },
        pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Задач нет.']);
          return text([
            'Задачи (' + value.count + '):',
            ...value.tasks.map(
              (task) =>
                '- ' + (task.completed ? '[x] ' : '[ ] ') + task.title + (task.due ? ' — до ' + task.due : '') + (task.notes ? ' — ' + task.notes.replace(/\n+/g, ' ').slice(0, 120) : '') + ' — ' + task.id,
            ),
            value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '',
          ]);
        },
      },
      async execute(args, exec) {
        const listId = stringArg(args, 'listId') ?? '@default';
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 100) : 50;
        const payload = await google.listTasks(
          listId,
          { showCompleted: args.showCompleted === true ? 'true' : 'false', maxResults: String(limit), ...(stringArg(args, 'pageToken') ? { pageToken: stringArg(args, 'pageToken') } : {}) },
          exec?.signal,
        );
        const tasks = (Array.isArray(payload.items) ? payload.items : []).map(taskView);
        const result = { count: tasks.length, tasks, listId };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
    {
      name: 'tasks_add',
      description: 'Добавляет задачу в Google Tasks. Срок — дата (2026-12-06) или ISO-время; по умолчанию список @default.',
      parameters: objectSchema(
        {
          title: { type: 'string', description: 'Текст задачи.' },
          notes: { type: 'string', description: 'Заметка к задаче, необязательно.' },
          due: { type: 'string', description: 'Срок: 2026-12-06 или 2026-12-06T18:00:00Z, необязательно.' },
          listId: { type: 'string', description: 'Id списка из tasks_lists; по умолчанию @default.' },
        },
        ['title'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Задача добавлена: «' + value.title + '»' + (value.due ? ' — до ' + value.due : '') + (value.id ? ' (id ' + value.id + ')' : '') + '.']),
      },
      async execute(args, exec) {
        const title = requiredString(args, 'title', 'текст задачи');
        const listId = stringArg(args, 'listId') ?? '@default';
        const body = { title };
        const notes = stringArg(args, 'notes');
        const due = stringArg(args, 'due');
        if (notes !== undefined) body.notes = notes;
        if (due !== undefined) body.due = dueValue(due);
        const created = await google.createTask(listId, body, exec?.signal);
        return { id: created.id, title, due: body.due ?? '', listId };
      },
    },
    {
      name: 'tasks_complete',
      description: 'Закрывает задачу Google Tasks по id из tasks_list.',
      parameters: objectSchema(
        {
          taskId: { type: 'string', description: 'Id задачи.' },
          listId: { type: 'string', description: 'Id списка из tasks_lists; по умолчанию @default.' },
        },
        ['taskId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Задача «' + value.title + '» отмечена выполненной.']),
      },
      async execute(args, exec) {
        const taskId = requiredString(args, 'taskId', 'id задачи');
        const listId = stringArg(args, 'listId') ?? '@default';
        const done = await google.completeTask(listId, taskId, exec?.signal);
        return { id: taskId, title: typeof done.title === 'string' ? done.title : '', listId };
      },
    },
    {
      name: 'tasks_update',
      description: 'Изменяет задачу Google Tasks: название, заметку, срок или статус (status=completed закроет, status=needsAction откроет снова). Меняет только переданные поля.',
      parameters: objectSchema(
        {
          taskId: { type: 'string', description: 'Id задачи из tasks_list.' },
          listId: { type: 'string', description: 'Id списка; по умолчанию @default.' },
          title: { type: 'string', description: 'Новое название задачи.' },
          notes: { type: 'string', description: 'Новая заметка.' },
          due: { type: 'string', description: 'Новый срок: дата или ISO-время.' },
          status: { type: 'string', enum: ['completed', 'needsAction'], description: 'completed — закрыть задачу, needsAction — открыть снова.' },
        },
        ['taskId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Задача «' + value.title + '» обновлена' + (value.completed ? ' — выполнена' : '') + (value.due ? ', срок ' + value.due : '') + '.']),
      },
      async execute(args, exec) {
        const taskId = requiredString(args, 'taskId', 'id задачи');
        const listId = stringArg(args, 'listId') ?? '@default';
        const body = {};
        const title = stringArg(args, 'title');
        const notes = stringArg(args, 'notes');
        const due = stringArg(args, 'due');
        const status = stringArg(args, 'status');
        if (title !== undefined) body.title = title;
        if (notes !== undefined) body.notes = notes;
        if (due !== undefined) body.due = dueValue(due);
        if (status !== undefined) {
          if (status !== 'completed' && status !== 'needsAction') throw new Error('status может быть только completed или needsAction.');
          body.status = status;
          if (status === 'completed') body.completed = new Date().toISOString();
        }
        if (Object.keys(body).length === 0) throw new Error('Не передано ни одного поля: укажите title, notes, due или status.');
        const updated = await google.call(TASKS + '/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId), {
          method: 'PATCH',
          body,
          signal: exec?.signal,
          action: 'изменении задачи',
        });
        return { ...taskView(updated), id: updated.id ?? taskId, listId };
      },
    },
    {
      name: 'tasks_delete',
      description: 'Удаляет задачу Google Tasks по taskId. Удаление задачи необратимо.',
      parameters: objectSchema(
        {
          taskId: { type: 'string', description: 'Id задачи из tasks_list.' },
          listId: { type: 'string', description: 'Id списка; по умолчанию @default.' },
        },
        ['taskId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Задача ' + value.taskId + ' удалена.']),
      },
      async execute(args, exec) {
        const taskId = requiredString(args, 'taskId', 'id задачи');
        const listId = stringArg(args, 'listId') ?? '@default';
        await google.call(TASKS + '/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId), {
          method: 'DELETE',
          signal: exec?.signal,
          action: 'удалении задачи',
        });
        return { taskId, listId, deleted: true };
      },
    },
    {
      name: 'tasks_move',
      description: 'Перемещает задачу Google Tasks: в другой список (destinationListId), под другую родительскую задачу (parent) или на позицию после указанной (previous). Без параметров перемещает задачу наверх текущего списка.',
      parameters: objectSchema(
        {
          taskId: { type: 'string', description: 'Id задачи из tasks_list.' },
          listId: { type: 'string', description: 'Текущий список задачи; по умолчанию @default.' },
          destinationListId: { type: 'string', description: 'Id списка, куда перенести задачу; по умолчанию остаётся в текущем.' },
          parent: { type: 'string', description: 'Id новой родительской задачи (для подзадачи).' },
          previous: { type: 'string', description: 'Id задачи-соседа, после которой поставить перемещаемую.' },
        },
        ['taskId'],
      ),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Задача «' + value.title + '» перемещена' + (value.listId ? ' в список ' + value.listId : '') + '.']),
      },
      async execute(args, exec) {
        const taskId = requiredString(args, 'taskId', 'id задачи');
        const listId = stringArg(args, 'listId') ?? '@default';
        const params = new URLSearchParams();
        const destination = stringArg(args, 'destinationListId');
        const parent = stringArg(args, 'parent');
        const previous = stringArg(args, 'previous');
        if (destination !== undefined) params.set('destinationTasklist', destination);
        if (parent !== undefined) params.set('parent', parent);
        if (previous !== undefined) params.set('previous', previous);
        const query = params.toString();
        const moved = await google.call(
          TASKS + '/lists/' + encodeURIComponent(listId) + '/tasks/' + encodeURIComponent(taskId) + '/move' + (query ? '?' + query : ''),
          { method: 'POST', signal: exec?.signal, action: 'перемещении задачи' },
        );
        return { ...taskView(moved), id: moved.id ?? taskId, listId: destination ?? listId };
      },
    },
    {
      name: 'tasks_clear',
      description: 'Очищает список Google Tasks от всех выполненных задач. Незакрытые задачи остаются. Действие необратимо.',
      parameters: objectSchema({ listId: { type: 'string', description: 'Id списка из tasks_lists; по умолчанию @default.' } }),
      output: {
        schema: anyObject,
        render: (_args, value) => text(['Выполненные задачи из списка ' + value.listId + ' очищены.']),
      },
      async execute(args, exec) {
        const listId = stringArg(args, 'listId') ?? '@default';
        await google.call(TASKS + '/lists/' + encodeURIComponent(listId) + '/clear', {
          method: 'POST',
          signal: exec?.signal,
          action: 'очистке выполненных задач',
        });
        return { listId, cleared: true };
      },
    },
  ];
  return definitions;
}
