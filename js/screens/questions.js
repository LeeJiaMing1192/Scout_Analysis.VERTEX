// Custom questions (#questions), Leads only: extra questions for this
// group's scouts, shown in a period of the match. They never add to points.
// Questions are hidden, never deleted, so answers already given keep their
// wording. Saved on this phone; scouts get them with the group code.

import { backHref, redraw } from '../nav.js';
import { h, icon, formField, formMessage, topbar, emptyState, segmented } from '../ui.js';
import { isLead, settingsOf, setGroupSetting } from '../workspace.js';
import { loadConfig } from '../config.js';
import { QUESTION_TYPES, checkQuestion, canHide, parseOptions } from '../custom-rules.js';
import { cachedQuestions, addQuestion, setQuestionHidden } from '../announcements.js';
import { getSetting, setSetting } from '../db.js';

const typeWord = (type) => QUESTION_TYPES.find(([t]) => t === type)?.[1] ?? type;
const AFTER = ' Show your group code again so scouts get it.';

export async function renderQuestions({ me, ws }) {
  if (!isLead(me)) {
    location.replace('#home');
    return { el: h('div') };
  }
  const [config, questions] = await Promise.all([loadConfig(ws.configId), cachedQuestions()]);
  const mineForGame = questions.filter((q) => !q.config_id || q.config_id === config.id);
  const message = formMessage();
  const note = await getSetting('questionsNote');
  if (note) { message.show(note, 'info'); await setSetting('questionsNote', null); }
  const reload = async (text) => { await setSetting('questionsNote', text); redraw(); };

  const row = (q) => h('li', { class: `row question-row${q.hidden_at ? ' hidden-q' : ''}` },
    h('span', { class: 'row-main' }, h('span', { class: 'title' }, q.label),
      h('span', { class: 'sub' }, `${typeWord(q.type)}${q.type === 'choice' ? ` · ${(q.options ?? []).join(', ')}` : ''}`)),
    h('button', { class: 'small-btn', type: 'button', 'aria-label': `${q.hidden_at ? 'Show' : 'Hide'} “${q.label}”`, onclick: async () => {
      await setQuestionHidden(q.id, !q.hidden_at);
      await reload((q.hidden_at ? `“${q.label}” is back in the match.` : `“${q.label}” is hidden. Answers already given stay.`) + AFTER);
    } }, q.hidden_at ? 'Show again' : 'Hide'));

  const visible = mineForGame.filter((q) => !q.hidden_at);
  const hidden = mineForGame.filter((q) => q.hidden_at);
  const sectionOf = (q) => config.sections.find((s) => s.id === q.section) ?? config.sections.at(-1);
  const lists = config.sections.map((s) => {
    const list = visible.filter((q) => sectionOf(q) === s);
    return list.length ? h('section', {}, h('h2', { class: 'section-h' }, s.label), h('ul', { class: 'rows' }, list.map(row))) : null;
  });

  // ---------- the game's own questions ----------
  const hiddenFields = settingsOf(ws).hiddenFields ?? [];
  const gameRow = (s, f) => {
    const key = `${s.id}.${f.id}`;
    const off = hiddenFields.includes(key);
    return h('li', { class: `row question-row${off ? ' hidden-q' : ''}` },
      h('span', { class: 'row-main' }, h('span', { class: 'title' }, f.label),
        h('span', { class: 'sub' }, [typeWord(f.type === 'notes' ? 'text' : f.type), f.points ? `${f.points} pts` : null, off ? 'hidden' : null].filter(Boolean).join(' · '))),
      h('button', { class: 'small-btn', type: 'button', 'aria-label': `${off ? 'Show' : 'Hide'} “${f.label}”`, onclick: async () => {
        await setGroupSetting('hiddenFields', off ? hiddenFields.filter((k) => k !== key) : [...hiddenFields, key]);
        await reload((off ? `“${f.label}” is back in the match.`
          : `“${f.label}” is hidden in new matches.${f.points ? ' Its points no longer count.' : ''} Answers already given stay.`) + AFTER);
      } }, off ? 'Show again' : 'Hide'));
  };
  const gameList = h('details', { class: 'team-list game-questions' },
    h('summary', {}, `Questions from the game${hiddenFields.length ? ` (${hiddenFields.length} hidden)` : ''}`, icon('next', 18)),
    h('p', { class: 'plain teams-note' }, 'Hide the ones your group doesn’t use. Match, team, alliance and scores always stay.'),
    config.sections.map((s) => {
      const fields = s.fields.filter(canHide);
      return fields.length ? [h('h3', { class: 'team-fields-h' }, s.label), h('ul', { class: 'rows' }, fields.map((f) => gameRow(s, f)))] : null;
    }));

  // ---------- add a question ----------
  let section = config.sections.find((s) => s.id === 'post')?.id ?? config.sections.at(-1).id;
  let type = 'toggle';
  const labelField = formField('Question', { type: 'text', maxlength: '80', autocomplete: 'off', placeholder: 'e.g. Got stuck on a goal' },
    'Short, so it reads at a glance in the stands.');
  const optionsField = formField('Answers to pick from', { type: 'text', autocomplete: 'off', placeholder: 'e.g. Left, Middle, Right' },
    '2 to 6, separated by commas.');
  optionsField.el.hidden = true;
  const pick = (label, items, current, onPick) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label),
    segmented(items, current, onPick, { label, wide: false }));
  const form = h('form', { class: 'form question-form', novalidate: true },
    h('h2', { class: 'section-h' }, 'Add a question'),
    pick('When in the match', config.sections.map((s) => [s.id, s.shortLabel ?? s.label]), section, (v) => { section = v; }),
    pick('Answer', QUESTION_TYPES, type, (v) => { type = v; optionsField.el.hidden = type !== 'choice'; }),
    labelField.el, optionsField.el,
    h('div', { class: 'actions' }, h('button', { class: 'pill block', type: 'submit' }, 'Add question')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = { section, type, label: labelField.input.value, options: optionsField.input.value };
    const errors = checkQuestion(values);
    labelField.setError(errors.label);
    optionsField.setError(errors.options);
    if (Object.keys(errors).length) return;
    await addQuestion(config.id, { ...values, options: parseOptions(values.options) });
    const where = config.sections.find((s) => s.id === section)?.label ?? section;
    await reload(`Added to ${where}.${AFTER}`);
  });

  const el = h('div', { class: 'screen' },
    topbar('Custom questions', backHref('#group')),
    h('main', { class: 'content' },
      h('p', { class: 'group-lede' }, 'Extra questions in the match. They never add to points.'),
      message.el,
      visible.length ? lists : emptyState('No questions yet', 'Add one below, or hide the game’s.'),
      hidden.length ? h('details', { class: 'team-list' },
        h('summary', {}, `Hidden (${hidden.length})`, icon('next', 18)),
        h('ul', { class: 'rows' }, hidden.map(row))) : null,
      gameList,
      form));
  return { el };
}
