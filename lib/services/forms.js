/**
 * Инструменты Google Forms: структура формы и ответы.
 *
 * @module dsh-google-workspace/tools/forms
 */
import { anyObject, objectSchema, text, stringArg, requiredString, fileIdOf, FILE_ID_DESCRIPTION } from '../helpers.js';

const FORMS = 'https://forms.googleapis.com/v1/forms';

/** Тип вопроса и варианты ответа в понятном виде. */
function questionView(item) {
  const question = item?.questionItem?.question;
  const view = {
    itemId: item?.itemId ?? '',
    title: typeof item?.title === 'string' ? item.title : '',
    description: typeof item?.description === 'string' ? item.description : '',
    type: 'content',
    required: false,
    options: [],
  };
  if (!question) return view;
  view.required = question.required === true;
  if (question.textQuestion) view.type = question.textQuestion.paragraph === true ? 'paragraph' : 'short_answer';
  else if (question.choiceQuestion) {
    const type = question.choiceQuestion.type;
    view.type = type === 'CHECKBOX' ? 'checkboxes' : type === 'DROP_DOWN' ? 'dropdown' : 'multiple_choice';
    view.options = (question.choiceQuestion.options ?? []).map((option) => option.value);
  } else if (question.scaleQuestion) {
    view.type = 'scale';
    view.scale = { low: question.scaleQuestion.low, high: question.scaleQuestion.high, lowLabel: question.scaleQuestion.lowLabel ?? '', highLabel: question.scaleQuestion.highLabel ?? '' };
  } else if (question.dateQuestion) view.type = 'date';
  else if (question.timeQuestion) view.type = 'time';
  else if (question.fileUploadQuestion) view.type = 'file_upload';
  else if (question.ratingQuestion) view.type = 'rating';
  else if (question.rowQuestion) view.type = 'grid_row';
  else view.type = 'unknown';
  return view;
}

/** Собирает определения инструментов Google Forms. */
export function buildFormsTools({ google }) {
  return [
    {
      name: 'gforms_get',
      description: 'Показывает структуру Google Forms: название, описание, ссылку для заполнения и список вопросов с типом, обязательностью и вариантами ответа. itemId и title помогают понять gforms_responses.',
      parameters: objectSchema({ formId: { type: 'string', description: 'Id формы или ссылка на неё.' } }, ['formId']),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          const lines = ['Форма «' + value.title + '» (id ' + value.formId + ')', value.description ? 'Описание: ' + value.description : '', value.responderUri ? 'Заполнить: ' + value.responderUri : '', 'Вопросов: ' + value.questions.length];
          for (const question of value.questions) {
            const extra = question.options?.length ? ' — варианты: ' + question.options.join(' / ') : question.scale ? ' — шкала ' + question.scale.low + '…' + question.scale.high : '';
            lines.push('- [' + question.type + (question.required ? ', обязательный' : '') + '] ' + question.title + extra);
          }
          return text(lines);
        },
      },
      async execute(args, exec) {
        const formId = fileIdOf(requiredString(args, 'formId', 'id или ссылка на форму Google Forms'));
        const form = await google.call(FORMS + '/' + encodeURIComponent(formId), { signal: exec?.signal, action: 'чтении формы' });
        const questions = (Array.isArray(form.items) ? form.items : []).map(questionView);
        return {
          formId: form.formId ?? formId,
          title: typeof form.info?.title === 'string' ? form.info.title : '',
          description: typeof form.info?.description === 'string' ? form.info.description : '',
          responderUri: typeof form.responderUri === 'string' ? form.responderUri : '',
          questions,
        };
      },
    },
    {
      name: 'gforms_responses',
      description: 'Показывает ответы Google Forms: дату отправки и ответы на вопросы с их названиями. Поддерживает продолжение по nextPageToken. Нужен доступ forms.responses.readonly.',
      parameters: objectSchema(
        {
          formId: { type: 'string', description: 'Id формы или ссылка на неё.' },
          limit: { type: 'integer', description: 'Сколько ответов вернуть, 1-500 (по умолчанию 100).' },
          pageToken: { type: 'string', description: 'Токен продолжения из previous nextPageToken.' },
        },
        ['formId'],
      ),
      isConcurrencySafe: () => true,
      output: {
        schema: anyObject,
        render: (_args, value) => {
          if (value.count === 0) return text(['Ответов пока нет.']);
          const lines = ['Ответы формы «' + value.title + '» (' + value.count + '):'];
          for (const response of value.responses) {
            lines.push('', '--- Ответ ' + response.responseId + ' от ' + (response.lastSubmittedTime || response.createTime));
            for (const answer of response.answers) lines.push('- ' + answer.question + ': ' + answer.answer);
          }
          if (value.nextPageToken) lines.push('', 'Продолжение: pageToken=' + value.nextPageToken);
          return text(lines);
        },
      },
      async execute(args, exec) {
        const formId = fileIdOf(requiredString(args, 'formId', 'id или ссылка на форму Google Forms'));
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), 500) : 100;
        const form = await google.call(FORMS + '/' + encodeURIComponent(formId) + '?fields=formId,info.title,items(itemId,title)', { signal: exec?.signal, action: 'чтении формы' });
        const titles = new Map((Array.isArray(form.items) ? form.items : []).map((item) => [item.itemId, typeof item.title === 'string' ? item.title : item.itemId]));
        const params = new URLSearchParams({ pageSize: String(limit) });
        const pageToken = stringArg(args, 'pageToken');
        if (pageToken !== undefined) params.set('pageToken', pageToken);
        const payload = await google.call(FORMS + '/' + encodeURIComponent(formId) + '/responses?' + params.toString(), { signal: exec?.signal, action: 'чтении ответов формы' });
        const responses = (Array.isArray(payload.responses) ? payload.responses : []).map((response) => ({
          responseId: response.responseId,
          createTime: response.createTime ?? '',
          lastSubmittedTime: response.lastSubmittedTime ?? '',
          answers: Object.entries(response.answers ?? {}).map(([questionId, answer]) => ({
            questionId,
            question: titles.get(questionId) ?? questionId,
            answer: (answer.textAnswers?.answers ?? []).map((item) => item.value).join(', '),
          })),
        }));
        const result = { formId, title: typeof form.info?.title === 'string' ? form.info.title : '', count: responses.length, responses };
        if (typeof payload.nextPageToken === 'string' && payload.nextPageToken !== '') result.nextPageToken = payload.nextPageToken;
        return result;
      },
    },
  ];
}
