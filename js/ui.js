// Small helpers every screen shares: building elements, icons, the common
// pieces (top bar, list rows, dialogs, tab bar) and form fields.

// h('button', { class: 'pill', onclick: fn }, 'Save') → <button class="pill">Save</button>
// Attributes starting with "on" become listeners; null/false/undefined are
// skipped (for attributes and children). Children can be nested arrays.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on') && typeof value === 'function') el.addEventListener(name.slice(2), value);
    else if (name === 'html') el.innerHTML = value; // only ever our own icon SVGs
    else el.setAttribute(name, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

// Replace an element's children, skipping null/false like h() does.
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

// ---------- icons ----------
// Inline SVG on one 24px grid with the same round 2.5px stroke, so they read
// as one set (no icon font, nothing to download: works offline).
const PATHS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  home: '<path d="M4 10.5L12 4l8 6.5"/><path d="M6.5 9v11h11V9"/>',
  matches: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  teams: '<path d="M5 20v-8M12 20V5M19 20v-5"/>',
  plan: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10.5h16M9 3.5v4M15 3.5v4"/>',
  group: '<circle cx="9" cy="8.5" r="3.5"/><path d="M3 20c.8-3.3 3.1-5.3 6-5.3s5.2 2 6 5.3"/><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6M17.5 14.9c1.6.8 2.8 2.5 3.4 5.1"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  device: '<rect x="6.5" y="3" width="11" height="18" rx="2.5"/><path d="M10.5 17.5h3"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
  sortUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  sortDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  announce: '<path d="M4 10v4h3l6 4V6l-6 4H4z"/><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  camera: '<path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.4-3.6 4.2-5.5 7.5-5.5s6.1 1.9 7.5 5.5"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M20 14v.01M18 18h2v2M14 20h2"/>',
  file: '<path d="M7 3.5h7l4 4V20.5H7z"/><path d="M14 3.5v4h4"/>',
  share: '<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6.5 11H6v9.5h12V11h-.5"/>',
  download: '<path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 20h14"/>',
  install: '<path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M5 20h14"/>',
  more: '<path d="M12 5h.01M12 12h.01M12 19h.01"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  inbox: '<path d="M4 13l2.5-7.5h11L20 13v6H4z"/><path d="M4 13h4.5l1 2h5l1-2H20"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 5.8A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.5M6.5 7.3A16.6 16.6 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.3-1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
};

// One size scale so icons line up across screens.
const SIZES = [16, 18, 20, 22, 24, 28];
const snap = (size) => SIZES.reduce((best, s) => (Math.abs(s - size) < Math.abs(best - size) ? s : best));

export function icon(name, size = 24) {
  size = snap(size);
  const span = document.createElement('span');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name] ?? ''}</svg>`;
  return span.firstElementChild;
}

const hidden = (text) => h('span', { class: 'visually-hidden' }, text);
const cap = (word) => `${word[0].toUpperCase()}${word.slice(1)}`;

// A team number the way it's printed on a robot's license plate: bold
// white characters on the alliance colour. mine = this phone scouts it (a
// ring plus words for screen readers, never colour alone).
export function bumper(team, alliance = null, { mine = false, size = '' } = {}) {
  return h('span', { class: ['bumper', alliance, mine && 'mine', size].filter(Boolean).join(' ') },
    alliance && team ? hidden(`${cap(alliance)} `) : null,
    team ?? '—',
    mine ? hidden(', you scout') : null);
}

// The match line-up the way the field screen reads it: red teams, "vs",
// blue teams. onPick makes every team a big button (pick your team on Setup).
export function lineup(match, watched = [], onPick = null) {
  if (!match) return null;
  const isMine = (t) => watched.includes(t);
  const plate = (color, t, i) => {
    const cls = `lineup-team num ${color}${isMine(t) ? ' mine' : ''}`;
    if (!onPick) return h('span', { class: cls }, t, isMine(t) ? hidden(' (you scout)') : null);
    return h('button', { type: 'button', class: `${cls} pick`, onclick: () => onPick(t, `${color}${i + 1}`),
      'aria-pressed': String(isMine(t)), 'aria-label': `Scout ${t}, ${cap(color)} ${i + 1}` }, t);
  };
  const side = (color) => h('span', { class: 'lineup-side' }, onPick ? null : hidden(`${cap(color)}: `),
    (match[color] ?? []).map((t, i) => plate(color, t, i)));
  return onPick
    ? h('div', { class: 'lineup pick', role: 'group', 'aria-label': 'Match line-up' }, side('red'), h('span', { class: 'lineup-vs', 'aria-hidden': 'true' }, 'vs'), side('blue'))
    : h('p', { class: 'lineup' }, side('red'), h('span', { class: 'lineup-vs' }, 'vs'), side('blue'));
}

// ---------- shared screen pieces ----------

// Title bar: Back (to where you came from) and the screen's name.
export function topbar(title, backTo, end = null) {
  return h('header', { class: 'topbar' },
    backTo ? h('a', { class: 'icon-btn', href: backTo, 'aria-label': 'Back' }, icon('back')) : null,
    h('h1', { tabindex: '-1' }, title),
    end);
}

// A list row: lead column, title + sub, and an end (number, word or chevron).
export function row({ lead = null, leadKind = null, title, sub = null, end = null, href = null, onclick = null, cls = '', attrs = {} } = {}) {
  const inner = [
    lead != null ? h('span', { class: `row-lead${leadKind ? ` row-lead-${leadKind}` : ''}` }, lead) : null,
    h('span', { class: 'row-main' }, h('span', { class: 'title' }, title), sub ? h('span', { class: 'sub' }, sub) : null),
    (href || onclick) && end == null ? icon('next', 20) : end != null ? h('span', { class: 'row-end' }, end) : null,
  ];
  const classes = `row${cls ? ` ${cls}` : ''}`;
  if (href) return h('a', { class: classes, href, ...attrs }, ...inner);
  if (onclick) return h('button', { class: classes, type: 'button', onclick, ...attrs }, ...inner);
  return h('div', { class: classes, ...attrs }, ...inner);
}

export const rows = (...items) => h('ul', { class: 'rows' }, items.flat().filter(Boolean).map((r) => h('li', {}, r)));

export function emptyState(title, text = null, action = null) {
  return h('div', { class: 'empty-state' }, h('h2', {}, title), text ? h('p', {}, text) : null, action);
}

// An alliance station sign: "Red 1" on the alliance colour.
export function station(label, alliance) {
  return h('span', { class: `station ${alliance ?? ''}` }, label);
}

// The "Saved on this phone" line. It never says the app needs the internet,
// because it doesn't.
export function savedStatus(text = 'Saved on this phone') {
  const words = text === 'Saved on this phone'
    ? h('span', { class: 'status-two' }, h('strong', {}, 'Saved'), h('span', {}, ' on this phone'))
    : h('span', {}, text);
  return h('p', { class: 'status', role: 'status' }, icon('device', 18), words);
}

export function offlineNote(text) {
  return h('p', { class: 'offline-note', role: 'note' }, icon('device', 18), h('span', {}, text));
}

// A short buzz on Android when a button is tapped. iPhones ignore it.
export function buzz(pattern = 8) {
  try { navigator.vibrate?.(pattern); } catch { /* not allowed: fine */ }
}

// Keep the screen on (showing or scanning QR codes). Returns release().
export function keepScreenOn() {
  let lock = null;
  const ask = () => navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
  const again = () => { if (document.visibilityState === 'visible') ask(); };
  ask();
  document.addEventListener('visibilitychange', again);
  return () => {
    document.removeEventListener('visibilitychange', again);
    lock?.release().catch(() => {});
  };
}

// The app's name with the team logo, at the top of Home and Welcome.
export function wordmark() {
  return h('span', { class: 'wordmark' }, h('img', { src: 'img/logo.png', alt: '', width: '32', height: '32' }), 'Vertex Scout');
}

// ---------- dialogs ----------

// A sheet from the bottom with any content. Returns { dialog, close }.
// onClose runs once, however it closes (button, Escape, back gesture).
export function sheet(title, content, { onClose = null } = {}) {
  const dialog = h('dialog', { class: 'sheet', 'aria-labelledby': 'sheet-title' },
    h('h2', { id: 'sheet-title' }, title), content);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    onClose?.();
  };
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); }); // tap outside
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
}

// Yes/no question. Resolves true if confirmed.
export function confirmDialog({ title, body, confirmLabel, danger = true }) {
  return new Promise((resolve) => {
    let result = false;
    const { close } = sheet(title, [
      h('p', { class: 'sheet-body' }, body),
      h('div', { class: 'actions' },
        h('button', { class: `pill block${danger ? ' danger' : ''}`, type: 'button', onclick: () => { result = true; close(); } }, confirmLabel),
        h('button', { class: 'pill secondary block', type: 'button', autofocus: true, onclick: () => close() }, 'Cancel')),
    ], { onClose: () => resolve(result) });
  });
}

// A short explanation with one button to close it.
export function infoDialog({ title, body }) {
  const { close } = sheet(title, [
    h('p', { class: 'sheet-body' }, body),
    h('div', { class: 'actions' }, h('button', { class: 'pill secondary block', type: 'button', autofocus: true, onclick: () => close() }, 'Got it')),
  ]);
}

// A quick message at the bottom that goes away by itself.
export function toast(text, { action = null, ms = 4000 } = {}) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, h('span', {}, text), action);
  document.body.append(el);
  setTimeout(() => el.remove(), ms);
  return el;
}

// ---------- the tab bar ----------
// Along the bottom of every screen except a match being scouted. Teams shows
// to Leads (and Scouts when the group allows); Plan to Leads only.
export function tabBar(active, { lead = false, teams = false } = {}) {
  const tabs = [
    ['home', '#home', 'Home'],
    ['matches', '#saved', 'Matches'],
    teams ? ['teams', '#teams', 'Teams'] : null,
    lead ? ['plan', '#assign', 'Plan'] : null,
    ['group', '#group', 'Group'],
  ].filter(Boolean);
  return h('nav', { class: 'tabbar', 'aria-label': 'Main' }, tabs.map(([id, href, label]) =>
    h('a', { class: 'tab', href, ...(id === active ? { 'aria-current': 'page' } : {}) },
      h('span', { class: 'tab-mark' }, icon(id, 24)), h('span', { class: 'tab-label' }, label))));
}

export const scrollBehavior = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

// The phone's status-bar colour (Android, installed iPhone app). null = page background.
export function setThemeColor(color) {
  const meta = document.querySelector('meta[name="theme-color"]');
  const fallback = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  meta?.setAttribute('content', color || fallback || '#0d0f12');
}

// "system" follows the phone; "light"/"dark" force one.
export function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  setThemeColor(null);
}

// ---------- forms ----------
let formUid = 0;

// A labelled input with room for an error. Returns { el, input, setError }.
export function formField(label, attrs = {}, hint = null) {
  const id = `ff${++formUid}`;
  const errorId = `${id}-err`;
  const tag = attrs.tag === 'textarea' ? 'textarea' : attrs.tag === 'select' ? 'select' : 'input';
  const { tag: _ignored, options, ...rest } = attrs;
  const input = h(tag, { id, class: 'input', 'aria-describedby': errorId, ...rest },
    tag === 'select' ? (options ?? []).map(([value, text]) => h('option', { value }, text)) : null);
  const error = h('p', { id: errorId, class: 'error-text', hidden: true });
  const el = h('div', { class: 'field' },
    h('label', { class: 'field-label', for: id }, label),
    hint && h('p', { class: 'field-hint' }, hint),
    input, error);
  function setError(message) {
    if (message && !document.querySelector('.field.invalid')) queueMicrotask(() => input.focus());
    el.classList.toggle('invalid', Boolean(message));
    input.setAttribute('aria-invalid', String(Boolean(message)));
    error.textContent = message ?? '';
    error.hidden = !message;
  }
  input.addEventListener('input', () => setError(null));
  return { el, input, setError };
}

// A message line for a whole form. kind: 'error' | 'info'.
export function formMessage() {
  const el = h('p', { class: 'form-message', role: 'status', 'aria-live': 'polite', hidden: true });
  function show(text, kind = 'info') {
    el.textContent = text ?? '';
    el.hidden = !text;
    el.dataset.kind = kind;
    el.setAttribute('aria-live', kind === 'error' ? 'assertive' : 'polite');
  }
  return { el, show };
}

// Disable a button and swap its text while something runs.
export async function busy(button, text, task) {
  const before = [...button.childNodes];
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = text;
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.replaceChildren(...before);
  }
}

// Listen for a window event; returns a function that stops listening.
export function listenFor(name, handler) {
  window.addEventListener(name, handler);
  return () => window.removeEventListener(name, handler);
}

// A segmented control (one choice of several). options: [[value, label]].
export function segmented(options, value, onChange, { label = null, wide = true } = {}) {
  const group = h('div', { class: `segmented${wide ? ' wide' : ''}`, role: 'group', ...(label ? { 'aria-label': label } : {}) });
  let current = value;
  const buttons = options.map(([v, text]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(v === current) }, text);
    b.addEventListener('click', () => {
      current = v;
      buttons.forEach((x, i) => x.setAttribute('aria-pressed', String(options[i][0] === current)));
      onChange(v);
    });
    return b;
  });
  group.append(...buttons);
  return group;
}

// "2 matches", "1 match"
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
