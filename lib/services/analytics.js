/**
 * Инструменты отчётности: Google Analytics 4 и Google Search Console.
 *
 * @module dsh-google-workspace/tools/analytics
 */
import { anyObject, objectSchema, text, stringArg, requiredString, isoDaysAgo } from '../helpers.js';

/** Собирает определения инструментов аналитики. */
export function buildAnalyticsTools({ google }) {
  return [
    {
      name: 'ga4_properties',
      description: 'Показывает аккаунты Google Analytics 4 и их свойства с id (properties/...). Нужен, чтобы взять propertyId для ga4_report.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Свойства GA4 не найдены. Проверьте, что Analytics Admin API включён и у аккаунта есть доступ к ресурсу.']);
          const lines = ['Аккаунты GA4 (' + value.count + '):'];
          for (const account of value.accounts) {
            lines.push('- ' + account.displayName + ' — ' + account.account);
            for (const property of account.properties) lines.push('    · ' + property.displayName + ' — ' + property.property);
          }
          return text(lines);
        },
      },
      async execute(_args, exec) {
        const payload = await google.listAccountSummaries(exec?.signal);
        const accounts = (Array.isArray(payload.accountSummaries) ? payload.accountSummaries : []).map((account) => ({
          account: typeof account.account === 'string' ? account.account : '',
          displayName: typeof account.displayName === 'string' ? account.displayName : '',
          properties: (Array.isArray(account.propertySummaries) ? account.propertySummaries : []).map((property) => ({
            property: typeof property.property === 'string' ? property.property : '',
            displayName: typeof property.displayName === 'string' ? property.displayName : '',
          })),
        }));
        return { count: accounts.length, accounts };
      },
    },
    {
      name: 'ga4_report',
      description:
        'Строит отчёт Google Analytics 4 по свойству: метрики и разрезы за период, либо отчёт в реальном времени. Возвращает строки значений в порядке dimensions, затем metrics. Для следующих строк передайте offset; rowCount — всего строк в отчёте.',
      parameters: objectSchema(
        {
          propertyId: { type: 'string', description: 'Id свойства: «properties/123456789» или просто «123456789» (из ga4_properties).' },
          metrics: { type: 'array', items: { type: 'string' }, description: 'Метрики, например ["activeUsers", "sessions"].' },
          dimensions: { type: 'array', items: { type: 'string' }, description: 'Разрезы, например ["date"] или ["sessionSource", "sessionMedium"].' },
          startDate: { type: 'string', description: 'Начало периода: 2026-11-01, today, yesterday, 28daysAgo. По умолчанию 28daysAgo.' },
          endDate: { type: 'string', description: 'Конец периода; по умолчанию today.' },
          limit: { type: 'integer', description: 'Сколько строк вернуть, 1-1000 (по умолчанию 100).' },
          offset: { type: 'integer', description: 'Смещение для продолжения выдачи, 0-100000 (по умолчанию 0).' },
          orderBy: { type: 'string', description: 'Имя метрики или разреза для сортировки по убыванию (необязательно).' },
          realtime: { type: 'boolean', description: 'true — отчёт в реальном времени (без дат), false — обычный отчёт.' },
        },
        ['propertyId', 'metrics'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.rows.length === 0) return text(['Строк нет: за период не было данных или выбранные метрики пусты.']);
          const header = [...value.dimensions, ...value.metrics].join(' | ');
          return text([
            (value.realtime ? 'GA4 в реальном времени ' : 'GA4 ') +
              value.propertyId +
              (value.realtime ? '' : ' — ' + value.startDate + ' — ' + value.endDate) +
              ', строк: ' + value.rows.length + ' из ' + value.rowCount + (value.offset > 0 ? ', смещение ' + value.offset : ''),
            header,
            ...value.rows.map((row) => row.join(' | ')),
            value.rows.length + value.offset < value.rowCount ? 'Продолжение: offset=' + (value.offset + value.rows.length) + ', limit=' + value.limit : '',
          ]);
        },
      },
      async execute(args, exec) {
        const propertyId = requiredString(args, 'propertyId', 'id свойства GA4');
        const metrics = Array.isArray(args.metrics) ? args.metrics.filter((m) => typeof m === 'string' && m.trim() !== '') : [];
        if (metrics.length === 0) throw new Error('Нужен параметр metrics: хотя бы одна метрика GA4, например activeUsers.');
        const dimensions = Array.isArray(args.dimensions) ? args.dimensions.filter((d) => typeof d === 'string' && d.trim() !== '') : [];
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 1000) : 100;
        const offset = Number.isInteger(args.offset) ? Math.min(Math.max(args.offset, 0), 100000) : 0;
        const realtime = args.realtime === true;
        const startDate = stringArg(args, 'startDate') ?? '28daysAgo';
        const endDate = stringArg(args, 'endDate') ?? 'today';
        const body = {
          dimensions: dimensions.map((name) => ({ name })),
          metrics: metrics.map((name) => ({ name })),
          limit: String(limit),
        };
        if (offset > 0) body.offset = String(offset);
        if (!realtime) body.dateRanges = [{ startDate, endDate }];
        const orderBy = stringArg(args, 'orderBy');
        if (orderBy !== undefined) body.orderBys = [metrics.includes(orderBy) ? { metric: { metricName: orderBy }, desc: true } : { dimension: { dimensionName: orderBy }, desc: true }];
        const payload = realtime ? await google.runGa4RealtimeReport(propertyId, body, exec?.signal) : await google.runGa4Report(propertyId, body, exec?.signal);
        const rows = (Array.isArray(payload.rows) ? payload.rows : []).map((row) => [
          ...(Array.isArray(row.dimensionValues) ? row.dimensionValues.map((v) => (typeof v?.value === 'string' ? v.value : '')) : []),
          ...(Array.isArray(row.metricValues) ? row.metricValues.map((v) => (typeof v?.value === 'string' ? v.value : '')) : []),
        ]);
        const rowCount = Number.isFinite(payload.rowCount) ? payload.rowCount : rows.length + offset;
        return { propertyId, realtime, startDate: realtime ? undefined : startDate, endDate: realtime ? undefined : endDate, dimensions, metrics, limit, offset, rowCount, rows };
      },
    },
    {
      name: 'gsc_sites',
      description: 'Показывает сайты, подтверждённые в Google Search Console, с уровнем доступа — нужны для gsc_query.',
      parameters: objectSchema({}),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Сайтов в Search Console нет. Добавьте и подтвердите ресурс в Search Console.']);
          return text(['Сайты Search Console (' + value.count + '):', ...value.sites.map((site) => '- ' + site.siteUrl + ' (' + site.permissionLevel + ')')]);
        },
      },
      async execute(_args, exec) {
        const payload = await google.listSearchConsoleSites(exec?.signal);
        const sites = (Array.isArray(payload.siteEntry) ? payload.siteEntry : []).map((site) => ({ siteUrl: typeof site.siteUrl === 'string' ? site.siteUrl : '', permissionLevel: typeof site.permissionLevel === 'string' ? site.permissionLevel : '' }));
        return { count: sites.length, sites };
      },
    },
    {
      name: 'gsc_query',
      description: 'Возвращает аналитику поиска Search Console по сайту: клики, показы, CTR и позицию в разрезе запросов, страниц, стран, устройств или дат. Для продолжения выдачи передайте startRow (например, 1000 после первых 1000 строк).',
      parameters: objectSchema(
        {
          siteUrl: { type: 'string', description: 'Адрес сайта из gsc_sites, например «sc-domain:example.com» или «https://example.com/».' },
          startDate: { type: 'string', description: 'Начало периода, YYYY-MM-DD; по умолчанию 28 дней назад.' },
          endDate: { type: 'string', description: 'Конец периода, YYYY-MM-DD; по умолчанию сегодня.' },
          dimensions: { type: 'array', items: { type: 'string' }, description: 'Разрезы: query, page, country, device, date. По умолчанию ["query"].' },
          rowLimit: { type: 'integer', description: 'Сколько строк вернуть, 1-1000 (по умолчанию 100).' },
          startRow: { type: 'integer', description: 'Строка, с которой начать выдачу (0 — сначала, 1000 — после первых 1000).' },
        },
        ['siteUrl'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Данных нет: за период не было показов, ресурс ещё не накопил статистику или startRow за пределами выдачи.']);
          return text([
            'Search Console ' + value.siteUrl + ' — ' + value.startDate + ' — ' + value.endDate + ', строк: ' + value.count + (value.startRow > 0 ? ', начиная с ' + value.startRow : ''),
            [...value.dimensions, 'клики', 'показы', 'CTR', 'позиция'].join(' | '),
            ...value.rows.map((row) => [...row.keys, String(row.clicks), String(row.impressions), (row.ctr * 100).toFixed(2) + '%', row.position.toFixed(1)].join(' | ')),
          ]);
        },
      },
      async execute(args, exec) {
        const siteUrl = requiredString(args, 'siteUrl', 'адрес сайта из gsc_sites');
        const startDate = stringArg(args, 'startDate') ?? isoDaysAgo(28);
        const endDate = stringArg(args, 'endDate') ?? isoDaysAgo(0);
        const dimensions = Array.isArray(args.dimensions) ? args.dimensions.filter((d) => typeof d === 'string' && d.trim() !== '') : [];
        const rowLimit = Number.isInteger(args.rowLimit) ? Math.min(Math.max(args.rowLimit, 1), 1000) : 100;
        const startRow = Number.isInteger(args.startRow) ? Math.max(args.startRow, 0) : 0;
        const body = { startDate, endDate, dimensions: dimensions.length > 0 ? dimensions : ['query'], rowLimit };
        if (startRow > 0) body.startRow = startRow;
        const payload = await google.searchConsoleQuery(siteUrl, body, exec?.signal);
        const rows = (Array.isArray(payload.rows) ? payload.rows : []).map((row) => ({
          keys: Array.isArray(row.keys) ? row.keys.map((k) => String(k)) : [],
          clicks: Number.isFinite(row.clicks) ? row.clicks : 0,
          impressions: Number.isFinite(row.impressions) ? row.impressions : 0,
          ctr: Number.isFinite(row.ctr) ? row.ctr : 0,
          position: Number.isFinite(row.position) ? row.position : 0,
        }));
        return { siteUrl, startDate, endDate, dimensions: dimensions.length > 0 ? dimensions : ['query'], rowLimit, startRow, count: rows.length, rows };
      },
    },
  ];
}
