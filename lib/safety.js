/**
 * Классификация Google-инструментов для read-only режима, подтверждений и журнала.
 * Чистые функции — используются в tools/pre-execute и проверяются отдельно.
 */
const READ_ONLY = new Set([
  'calendar_events', 'calendar_freebusy', 'calendar_list',
  'contacts_groups', 'contacts_list', 'contacts_search',
  'ga4_properties', 'ga4_report',
  'gchat_messages', 'gchat_spaces', 'gdoc_read',
  'gdrive_list', 'gdrive_search', 'drive_download',
  'gforms_get', 'gforms_responses',
  'gmail_attachment', 'gmail_read', 'gmail_search', 'gmail_thread',
  'gmeet_records', 'gsc_query', 'gsc_sites', 'gsheet_read', 'gslides_read',
  'tasks_list', 'google_integrations_status', 'google_integrations_registry', 'google_integrations_skill',
  'gemini_models', 'gemini_count_tokens',
]);
const ALWAYS_ALLOWED = new Set(['gws_auth', 'gemini_auth']);
// Эти вызовы не меняют данные Google, но расходуют квоту/деньги: для них отдельное подтверждение confirmGemini.
const BILLABLE = new Set(['gemini_generate', 'gemini_embed']);
const ACTION_READ_ONLY = {
  gmail_labels: new Set(['list']),
  tasks_lists: new Set(['list']),
  gdrive_comments: new Set(['list']),
  gmail_draft: new Set(['list']),
};
const WORKSPACE_TOOLS = new Set([
  ...READ_ONLY, ...ALWAYS_ALLOWED, ...Object.keys(ACTION_READ_ONLY),
  'calendar_create_event', 'calendar_delete', 'calendar_update',
  'contacts_save', 'drive_download', 'drive_upload', 'gchat_send',
  'gdoc_append', 'gdoc_create', 'gdoc_insert', 'gdoc_replace',
  'gdrive_comments', 'gdrive_copy', 'gdrive_create_folder', 'gdrive_move', 'gdrive_share', 'gdrive_trash',
  'gforms_get', 'gforms_responses', 'gmail_draft', 'gmail_forward', 'gmail_labels', 'gmail_modify', 'gmail_reply', 'gmail_send',
  'gmeet_create_space', 'gsheet_append', 'gsheet_create', 'gsheet_format', 'gsheet_rows', 'gsheet_sheets', 'gsheet_write',
  'gslides_add_slide', 'gslides_create', 'gslides_replace_text',
  'tasks_add', 'tasks_clear', 'tasks_complete', 'tasks_delete', 'tasks_lists', 'tasks_move', 'tasks_update',
  ...BILLABLE,
]);
const MCP_READ_ONLY = /(?:^|_)(?:get|list|search|read|run|query|fetch|describe|lookup|analy[sz]e|suggest|validate|check|inspect|count|summary|status|ping|help|load_tools)(?:_|$)/i;

export function isGoogleTool(name) {
  return WORKSPACE_TOOLS.has(name) || /^mcp__google[-_]/i.test(String(name)) || String(name).startsWith('google_integrations_');
}

export function classifyGoogleTool(name, args) {
  if (!isGoogleTool(name)) return { google: false, mutating: false };
  if (ALWAYS_ALLOWED.has(name) || READ_ONLY.has(name) || String(name).startsWith('google_integrations_')) return { google: true, mutating: false };
  if (Object.prototype.hasOwnProperty.call(ACTION_READ_ONLY, name)) {
    const action = typeof args?.action === 'string' ? args.action : '';
    return { google: true, mutating: !ACTION_READ_ONLY[name].has(action) };
  }
  if (BILLABLE.has(name)) return { google: true, mutating: false, billable: true };
  if (WORKSPACE_TOOLS.has(name)) return { google: true, mutating: true };
  // Для MCP-инструментов Google действует принцип fail-closed: неизвестное имя требует подтверждения.
  return { google: true, mutating: !MCP_READ_ONLY.test(String(name)) };
}

const SENSITIVE = /(?:token|secret|password|passwd|authorization|cookie|key|otp|code_verifier)/i;
export function sanitizeArgs(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 240 ? value.slice(0, 240) + '…' : value;
  if (typeof value !== 'object') return value;
  if (depth > 3) return '[вложенно]';
  if (Array.isArray(value)) return value.slice(0, 12).map((item) => sanitizeArgs(item, depth + 1));
  const out = {};
  let count = 0;
  for (const [key, item] of Object.entries(value)) {
    if (++count > 30) { out['…'] = 'сокращено'; break; }
    out[key] = SENSITIVE.test(key) ? '[скрыто]' : sanitizeArgs(item, depth + 1);
  }
  return out;
}
