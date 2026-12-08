// One input widget per field in the game config. No scouting field is
// written in HTML: the config says { "type": "counter", "label": "Cups
// placed" } and this file turns it into a big −/+ row.
//
// renderField(field, value, onChange, config) → an element.
// onChange(newValue) runs on every tap so the match screen can save at once.

import { h, icon, buzz } from './ui.js';
import { alliancePositions, allianceOf, positionLabel, normalizeTeam } from './submissions.js';
import { QUADRANTS } from './config.js';

// The four tape triangles of the field picture, in a 100 × 100 square.
const TRIANGLES = { top: '0,0 100,0 50,50', left: '0,0 50,50 0,100', right: '100,0 100,100 50,50', bottom: '0,100 50,50 100,100' };

let uid = 0;
const nextId = () => `f${++uid}`;

export function renderField(field, value, onChange, config) {
  const render = RENDERERS[field.type];
  if (!render) throw new Error(`No widget for field type "${field.type}"`);
  const el = render(field, value, onChange, config);
  el.dataset.fieldId = field.id;
  if (field.width === 'half') el.classList.add('half');
  if (field.color) el.dataset.color = field.color; // a swatch: alliance colour or yellow
  return el;
}

function pointsHint(field) {
  if (!field.points) return field.hint ?? null;
  const unit = field.points === 1 ? 'pt' : 'pts';
  const pts = field.type === 'counter' || field.type === 'number' ? `${field.points} ${unit} each` : `+${field.points} ${unit}`;
  return field.hint ? `${pts} · ${field.hint}` : pts;
}

function labelBlock(field, labelId) {
  const hint = pointsHint(field);
  return h('div', {},
    h('div', { class: 'field-label', id: labelId }, field.label),
    hint && h('div', { class: 'field-hint' }, hint));
}

const RENDERERS = {
  // Big − / number / + row. Minus is the undo.
  counter(field, value, onChange) {
    let count = Number(value) || 0;
    const labelId = nextId();
    const valueEl = h('output', { class: 'value num', 'aria-live': 'polite' }, count);
    const minus = h('button', { class: 'round', type: 'button', 'aria-label': `Remove one: ${field.label}` }, icon('minus', 28));
    const plus = h('button', { class: 'round add', type: 'button', 'aria-label': `Add one: ${field.label}` }, icon('plus', 28));
    const hint = pointsHint(field);
    const row = h('div', { class: 'field counter', role: 'group', 'aria-labelledby': labelId },
      h('div', { class: 'field-label', id: labelId }, field.label), minus, valueEl, plus,
      hint && h('div', { class: 'field-hint' }, hint));
    const top = Number.isFinite(field.max) ? field.max : Infinity;
    function set(next, flash) {
      count = Math.min(top, Math.max(0, next));
      valueEl.textContent = count;
      minus.disabled = count === 0;
      plus.disabled = count >= top;
      if (flash) { row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
      buzz();
      onChange(count);
    }
    minus.disabled = count === 0;
    plus.disabled = count >= top;
    minus.addEventListener('click', () => set(count - 1, false));
    plus.addEventListener('click', () => set(count + 1, true));
    return row;
  },

  // A tap tile: the whole row is one button. Tap again to undo.
  toggle(field, value, onChange) {
    let on = value === true;
    const hint = pointsHint(field);
    const tile = h('button', { class: 'field tile', type: 'button', 'aria-pressed': String(on) },
      h('span', { class: 'tile-text' }, h('span', { class: 'field-label' }, field.label), hint && h('span', { class: 'field-hint' }, hint)),
      h('span', { class: 'tile-check', 'aria-hidden': 'true' }, icon('check', 24)));
    tile.addEventListener('click', () => {
      on = !on;
      tile.setAttribute('aria-pressed', String(on));
      buzz();
      onChange(on);
    });
    return tile;
  },

  choice(field, value, onChange) {
    return answerable(field, value, onChange, field.options);
  },

  // Alliance position: one row per alliance. With a field picture in the
  // config, the field sits above the buttons with a marker per robot; the
  // one picked lights up, and tapping a marker picks it too.
  position(field, value, onChange, config) {
    const labelId = nextId();
    let current = value;
    const buttons = [];
    const rowsEl = config.alliance.colors.map((color) => {
      const r = h('div', { class: 'segmented' });
      for (const pos of alliancePositions(config).filter((p) => allianceOf(p) === color)) {
        const btn = h('button', { type: 'button', 'data-color': color, 'data-value': pos, 'aria-pressed': String(pos === current) }, positionLabel(pos));
        btn.addEventListener('click', () => {
          current = pos;
          buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === current)));
          buzz();
          onChange(current);
        });
        buttons.push(btn);
        r.append(btn);
      }
      return r;
    });
    const map = config.alliance.fieldMap;
    let drawing = null;
    if (map?.image && map?.spots) {
      const marks = alliancePositions(config).filter((pos) => map.spots[pos]).map((pos) => {
        const [x, y] = map.spots[pos];
        return h('span', { class: 'map-bot', 'data-color': allianceOf(pos), 'data-value': pos, style: `left:${x}%;top:${y}%` }, positionLabel(pos));
      });
      const side = (color) => color && h('span', { class: 'map-side', 'data-color': color }, `${color[0].toUpperCase()}${color.slice(1)} side`);
      drawing = h('div', { class: 'field-map', 'aria-hidden': 'true' },
        side(map.left),
        h('div', { class: 'map-field' }, h('img', { src: map.image, alt: '', width: '600', height: '600', loading: 'lazy' }), ...marks),
        side(map.right));
      const show = () => drawing.querySelectorAll('.map-bot').forEach((g) => g.classList.toggle('picked', g.dataset.value === current));
      drawing.addEventListener('click', (e) => {
        const bot = e.target.closest('.map-bot');
        if (bot) buttons.find((b) => b.dataset.value === bot.dataset.value)?.click();
      });
      buttons.forEach((b) => b.addEventListener('click', show));
      show();
    }
    return h('div', { class: 'field' }, labelBlock(field, labelId), drawing,
      h('div', { class: 'position-grid', role: 'group', 'aria-labelledby': labelId }, rowsEl));
  },

  // Starting position: the field picture split along its white tape (two
  // lines, corner to corner) into four triangles, each a big button. The one
  // picked wears the robot's alliance colour. Tap it again to clear.
  quadrant(field, value, onChange, config) {
    const labelId = nextId();
    let current = value ?? null;
    const image = config.alliance.fieldMap?.image;
    const buttons = QUADRANTS.map((q) => {
      const btn = h('button', { type: 'button', class: `quad quad-${q.value}`, 'data-value': q.value, 'aria-pressed': String(q.value === current) },
        h('span', { class: 'quad-label' }, q.label));
      btn.addEventListener('click', () => {
        current = current === q.value ? null : q.value;
        buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === current)));
        for (const tri of lines.querySelectorAll('polygon')) tri.classList.toggle('on', tri.dataset.value === current);
        state.dataset.answered = String(current !== null);
        buzz();
        onChange(current);
      });
      return btn;
    });
    // The tape lines and the picked triangle's outline, drawn over the buttons.
    const holder = document.createElement('span');
    holder.innerHTML = `<svg class="quad-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">${
      Object.entries(TRIANGLES).map(([v, pts]) => `<polygon data-value="${v}" points="${pts}"${v === current ? ' class="on"' : ''}/>`).join('')
    }<line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/></svg>`;
    const lines = holder.firstElementChild;
    const state = h('span', { class: 'answer-state', 'data-answered': String(current !== null) }, 'Not answered yet');
    const label = labelBlock(field, labelId);
    label.append(state);
    return h('div', { class: 'field' }, label,
      h('div', { class: 'quad-map', role: 'group', 'aria-labelledby': labelId },
        image ? h('img', { src: image, alt: '', width: '600', height: '600', loading: 'lazy' }) : null,
        h('div', { class: 'quad-grid' }, buttons), lines));
  },

  rating(field, value, onChange) {
    const options = [];
    for (let n = field.min; n <= field.max; n++) options.push({ value: n, label: field.labels?.[n - field.min] ?? String(n) });
    return answerable(field, value, onChange, options);
  },

  // Numbers open the number pad, not the keyboard.
  number(field, value, onChange) {
    return textInput(field, value, onChange, {
      inputmode: 'numeric', pattern: '[0-9]*', class: 'input num-input', enterkeyhint: 'next', autocomplete: 'off',
    }, (v) => (v === '' ? null : Number(v)), (v) => v.replace(/\D/g, '').slice(0, 4));
  },

  // VEX team numbers: digits and a letter (1234A), upper case.
  team(field, value, onChange) {
    return textInput(field, value, onChange, {
      class: 'input num-input team-input', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off',
      spellcheck: 'false', enterkeyhint: 'next', maxlength: 8, placeholder: '1234A',
    }, (v) => normalizeTeam(v), (v) => v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8));
  },

  text(field, value, onChange) {
    return textInput(field, value, onChange, { class: 'input', autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'next' }, (v) => v.trim(), (v) => v);
  },

  notes(field, value, onChange) {
    const id = nextId();
    const area = h('textarea', { id, class: 'input', rows: 3, placeholder: field.hint ?? 'Anything the numbers miss' });
    area.value = value ?? '';
    area.addEventListener('input', () => onChange(area.value));
    return h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, field.label), area);
  },
};

// A choice or scale, with "Not answered yet" until something is picked.
function answerable(field, value, onChange, options) {
  const labelId = nextId();
  const state = h('span', { class: 'answer-state', 'data-answered': String(value !== undefined && value !== null) }, 'Not answered yet');
  const group = h('div', { class: 'segmented wide', role: 'group', 'aria-labelledby': labelId });
  let current = value;
  const buttons = options.map((opt) => {
    const btn = h('button', { type: 'button', 'aria-pressed': String(opt.value === current), 'data-color': opt.color }, opt.label);
    btn.addEventListener('click', () => {
      current = current === opt.value ? null : opt.value; // tap again to clear
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i].value === current)));
      state.dataset.answered = String(current !== null && current !== undefined);
      buzz();
      onChange(current);
    });
    return btn;
  });
  group.append(...buttons);
  const label = labelBlock(field, labelId);
  label.append(state);
  return h('div', { class: 'field' }, label, group);
}

function textInput(field, value, onChange, attrs, parse, clean) {
  const id = nextId();
  const input = h('input', { id, type: 'text', ...attrs });
  input.value = value ?? '';
  input.addEventListener('input', () => {
    const cleaned = clean(input.value);
    if (cleaned !== input.value) input.value = cleaned;
    onChange(parse(input.value));
  });
  const half = (attrs.inputmode === 'numeric') && field.width !== 'full';
  const hint = field.type === 'number' ? pointsHint(field) : field.type === 'team' ? field.hint : null;
  return h('div', { class: `field${half ? ' half' : ''}` },
    h('label', { class: 'field-label', for: id }, field.label),
    hint ? h('div', { class: 'field-hint' }, hint) : null,
    input);
}
