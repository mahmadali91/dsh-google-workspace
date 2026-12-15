/**
 * Инструменты Google Контактов: поиск, список, создание/обновление и группы.
 *
 * @module dsh-google-workspace/tools/contacts
 */
import { anyObject, objectSchema, text, stringArg, requiredString } from '../helpers.js';

const PEOPLE = 'https://people.googleapis.com/v1';
const PERSON_FIELDS = 'names,emailAddresses,phoneNumbers,organizations';

/** Контакт в понятном виде. */
function personView(person) {
  const name = person.names?.[0] ?? {};
  const emails = (person.emailAddresses ?? []).map((item) => item.value).filter(Boolean);
  const phones = (person.phoneNumbers ?? []).map((item) => item.value).filter(Boolean);
  const organizations = (person.organizations ?? []).map((item) => item.name).filter(Boolean);
  return {
    resourceName: person.resourceName ?? '',
    name: name.displayName ?? [name.givenName, name.familyName].filter(Boolean).join(' ') ?? '',
    givenName: name.givenName ?? '',
    familyName: name.familyName ?? '',
    emails,
    email: emails[0] ?? '',
    phones,
    phone: phones[0] ?? '',
    organizations,
    organization: organizations[0] ?? '',
  };
}

/** Собирает определения инструментов Контактов. */
export function buildContactsTools({ google }) {
  return [
    {
      name: 'contacts_search',
      description: 'Ищет контакты Google по имени, адресу или телефону и возвращает почту и телефоны.',
      parameters: objectSchema({ query: { type: 'string', description: 'Имя, часть адреса или номер.' } }, ['query']),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Контакты не найдены.']);
          return text([
            'Найдено ' + value.count + ':',
            ...value.contacts.map((contact) => '- ' + contact.name + (contact.email ? ' — ' + contact.email : '') + (contact.phone ? ' — ' + contact.phone : '') + (contact.resourceName ? ' — ' + contact.resourceName : '')),
          ]);
        },
      },
      async execute(args, exec) {
        const query = requiredString(args, 'query', 'имя или адрес');
        const payload = await google.searchContacts(query, exec?.signal);
        const results = Array.isArray(payload.results) ? payload.results : [];
        const contacts = results.map((item) => {
          const person = item?.person ?? {};
          const name = person.names?.[0]?.displayName ?? '';
          return { name, email: person.emailAddresses?.[0]?.value, phone: person.phoneNumbers?.[0]?.value, resourceName: person.resourceName };
        });
        return { count: contacts.length, contacts };
      },
    },
    {
      name: 'contacts_list',
      description: 'Показывает контакты аккаунта Google постранично: имена, почты, телефоны, организации и resourceName. Поддерживает nextPageToken.',
      parameters: objectSchema({
        limit: { type: 'integer', description: 'Сколько контактов вернуть, 1-1000 (по умолчанию 100).' },
        pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
      }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Контактов нет.']);
          return text([
            'Контакты (' + value.count + (value.totalPeople !== undefined ? ' из ' + value.totalPeople : '') + '):',
            ...value.contacts.map((contact) => '- ' + contact.name + (contact.email ? ' — ' + contact.email : '') + (contact.phone ? ' — ' + contact.phone : '') + (contact.organization ? ' — ' + contact.organization : '') + ' — ' + contact.resourceName),
            value.nextPageToken ? 'Продолжение: pageToken=' + value.nextPageToken : '',
          ]);
        },
      },
      async execute(args, exec) {
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 1000) : 100;
        const params = new URLSearchParams({ personFields: PERSON_FIELDS, pageSize: String(limit), sortOrder: 'LAST_MODIFIED_DESCENDING' });
        const pageToken = stringArg(args, 'pageToken');
        if (pageToken !== undefined) params.set('pageToken', pageToken);
        const payload = await google.call(PEOPLE + '/people/me/connections?' + params.toString(), { signal: exec?.signal, action: 'списке контактов' });
        const contacts = (Array.isArray(payload.connections) ? payload.connections : []).map(personView);
        const result = { count: contacts.length, contacts };
        if (Number.isFinite(payload.totalPeople)) result.totalPeople = payload.totalPeople;
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
    {
      name: 'contacts_save',
      description: 'Создаёт новый контакт Google или обновляет существующий (укажите resourceName из contacts_list/contacts_search). Можно задать имя (givenName/familyName), email, телефон и организацию; переданные поля заменяют соответствующие поля контакта.',
      parameters: objectSchema({
        resourceName: { type: 'string', description: 'resourceName существующего контакта для обновления; без него создаётся новый контакт.' },
        givenName: { type: 'string', description: 'Имя.' },
        familyName: { type: 'string', description: 'Фамилия.' },
        email: { type: 'string', description: 'Адрес электронной почты.' },
        phone: { type: 'string', description: 'Телефон.' },
        organization: { type: 'string', description: 'Организация или компания.' },
      }),
      output: {
        schema: anyObject,
        render: (_args, value) => text([(value.created ? 'Создан контакт' : 'Контакт обновлён') + ': ' + value.contact.name + (value.contact.email ? ' — ' + value.contact.email : '') + (value.contact.phone ? ' — ' + value.contact.phone : '') + ' (' + value.contact.resourceName + ').']),
      },
      async execute(args, exec) {
        const givenName = stringArg(args, 'givenName');
        const familyName = stringArg(args, 'familyName');
        const email = stringArg(args, 'email');
        const phone = stringArg(args, 'phone');
        const organization = stringArg(args, 'organization');
        const updateFields = [];
        const body = {};
        if (givenName !== undefined || familyName !== undefined) {
          body.names = [{ givenName: givenName ?? '', familyName: familyName ?? '' }];
          updateFields.push('names');
        }
        if (email !== undefined) { body.emailAddresses = [{ value: email }]; updateFields.push('emailAddresses'); }
        if (phone !== undefined) { body.phoneNumbers = [{ value: phone }]; updateFields.push('phoneNumbers'); }
        if (organization !== undefined) { body.organizations = [{ name: organization }]; updateFields.push('organizations'); }
        if (updateFields.length === 0) throw new Error('Укажите хотя бы одно поле: givenName, familyName, email, phone или organization.');
        const resourceName = stringArg(args, 'resourceName');
        if (resourceName !== undefined) {
          const personPath = PEOPLE + '/' + resourceName.split('/').map(encodeURIComponent).join('/');
          const existing = await google.call(personPath + '?personFields=' + PERSON_FIELDS, { signal: exec?.signal, action: 'чтении контакта' });
          body.resourceName = resourceName;
          if (typeof existing.etag === 'string') body.etag = existing.etag;
          const updated = await google.call(personPath + ':updateContact?updatePersonFields=' + updateFields.join(',') + '&personFields=' + PERSON_FIELDS, {
            method: 'PATCH',
            body,
            signal: exec?.signal,
            action: 'обновлении контакта',
          });
          return { created: false, contact: personView(updated) };
        }
        const created = await google.call(PEOPLE + '/people:createContact?personFields=' + PERSON_FIELDS, { method: 'POST', body, signal: exec?.signal, action: 'создании контакта' });
        return { created: true, contact: personView(created) };
      },
    },
    {
      name: 'contacts_groups',
      description: 'Показывает группы (метки) контактов Google с их resourceName, типом и числом участников. resourceName пригодится, чтобы понять, к какой группе относится контакт.',
      parameters: objectSchema({ limit: { type: 'integer', description: 'Сколько групп вернуть, 1-1000 (по умолчанию 200).' } }),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Групп контактов нет.']);
          return text(['Группы контактов (' + value.count + '):', ...value.groups.map((group) => '- ' + group.name + ' [' + group.type + '] — участников: ' + group.memberCount + ' — ' + group.resourceName)]);
        },
      },
      async execute(args, exec) {
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 1000) : 200;
        const fields = 'contactGroups(resourceName,name,groupType,memberCount,formattedName)';
        const payload = await google.call(PEOPLE + '/contactGroups?pageSize=' + limit + '&fields=' + encodeURIComponent(fields), { signal: exec?.signal, action: 'списке групп контактов' });
        const groups = (Array.isArray(payload.contactGroups) ? payload.contactGroups : []).map((group) => ({
          resourceName: group.resourceName ?? '',
          name: group.name ?? group.formattedName ?? '',
          type: group.groupType ?? 'USER_CONTACT_GROUP',
          memberCount: Number.isFinite(group.memberCount) ? group.memberCount : 0,
        }));
        return { count: groups.length, groups };
      },
    },
  ];
}
