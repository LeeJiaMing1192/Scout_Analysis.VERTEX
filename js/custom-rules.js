// Custom questions: extra questions a Lead adds for their group, shown in a
// period of the match next to the game's own. Pure (tested).
//
// Answers live in the match's values under "<section>.custom-<id>". Scoring
// only reads the game config, so a custom question never adds points.

export const QUESTION_TYPES = [
  ['toggle', 'Yes / No'],
  ['counter', 'Count'],
  ['choice', 'Pick one'],
  ['rating', 'Rating 1–5'],
  ['number', 'Number'],
  ['text', 'Short note'],
];

export const customKey = (q) => `${q.section}.custom-${q.id}`;

export function checkQuestion({ label, type, options }) {
  const errors = {};
  if (!label?.trim()) errors.label = 'Write the question.';
  else if (label.trim().length > 80) errors.label = 'Keep it under 80 characters.';
  if (!QUESTION_TYPES.some(([t]) => t === type)) errors.type = 'Pick what kind of answer it takes.';
  if (type === 'choice') {
    const list = parseOptions(options);
    if (list.length < 2 || list.length > 6) errors.options = 'Give 2 to 6 answers, separated by commas.';
  }
  return errors;
}

export const parseOptions = (text) => [...new Set(String(text ?? '').split(',').map((s) => s.trim()).filter(Boolean))];

// A custom question as a game-config field. Never any "points".
export function toField(q) {
  const field = { id: `custom-${q.id}`, type: q.type, label: q.label, custom: true, hint: 'Your group’s question' };
  if (q.type === 'choice') field.options = (q.options ?? []).map((o) => ({ value: o, label: o }));
  if (q.type === 'rating') Object.assign(field, { min: 1, max: 5 });
  if (q.type === 'number') field.min = 0;
  return field;
}

// The config with the group's questions added. Only questions made for this
// game count. Hidden ones are left out unless this match already answered one.
export function withCustom(config, questions = [], values = {}) {
  const sections = config.sections.map((s) => ({ ...s, fields: [...s.fields] }));
  const sorted = [...questions].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  for (const q of sorted) {
    if (q.config_id && q.config_id !== config.id) continue;
    const section = sections.find((s) => s.id === q.section);
    if (!section) continue;
    const answer = values[customKey(q)];
    const answered = answer !== undefined && answer !== null && answer !== '';
    if (q.hidden_at && !answered) continue;
    section.fields.push(toField(q));
  }
  return { ...config, sections };
}

// Game questions a Lead hid (setting hiddenFields, e.g. ["driver.defense"]).
// Fields the app needs (a role) or that are required never hide. A match
// that already has an answer keeps showing it.
export const canHide = (field) => !field.role && !field.required && !field.custom;
const hasAnswer = (v) => v !== undefined && v !== null && v !== '' && v !== 0 && v !== false;
export function withoutHidden(config, hidden = [], values = {}) {
  if (!hidden?.length) return config;
  const sections = config.sections.map((s) => ({
    ...s,
    fields: s.fields.filter((f) => {
      const key = `${s.id}.${f.id}`;
      return !hidden.includes(key) || !canHide(f) || hasAnswer(values[key]);
    }),
  })).filter((s) => s.fields.length);
  return { ...config, sections };
}
