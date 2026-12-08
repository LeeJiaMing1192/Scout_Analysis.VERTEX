// Announcements (#announcements): short messages from the Lead, newest first.
// Everyone reads them, offline too (each phone keeps a copy; they travel in
// the group code). The Lead writes new ones and can remove any. Opening this
// screen marks them read.

import { backHref, redraw } from '../nav.js';
import { h, icon, topbar, emptyState, toast } from '../ui.js';
import { isLead } from '../workspace.js';
import {
  cachedAnnouncements, lastSeen, markSeen, postAnnouncement, removeAnnouncement, restoreAnnouncement,
  checkBody, unread, whenLabel, MAX_LENGTH,
} from '../announcements.js';
import { nowScoutingBar } from '../now-scouting.js';

let justPosted = false;

export async function renderAnnouncements({ me, ws }) {
  const lead = isLead(me);
  const [list, seenAt] = await Promise.all([cachedAnnouncements(), lastSeen()]);
  const fresh = new Set(unread(list, seenAt, me.id).map((a) => a.id));
  if (list[0]) await markSeen(list[0].created_at);
  window.dispatchEvent(new Event('vx-badges'));

  let compose = null;
  if (lead) {
    const id = 'announce-body';
    const counter = h('p', { class: 'field-hint announce-count', id: `${id}-count` });
    const error = h('p', { class: 'error-text', id: `${id}-err`, role: 'alert', hidden: true });
    const box = h('textarea', { id, class: 'input announce-input', rows: '3', maxlength: String(MAX_LENGTH + 20),
      placeholder: 'e.g. Switch to Red 2 after lunch', 'aria-describedby': `${id}-hint ${id}-count ${id}-err` });
    box.addEventListener('input', () => {
      const left = MAX_LENGTH - box.value.trim().length;
      counter.textContent = left > 40 ? '' : left >= 0 ? `${left} left` : `${-left} too many`;
      counter.classList.toggle('over', left < 0);
      error.hidden = true;
    });
    compose = h('form', { class: 'form announce-form', novalidate: true },
      h('label', { class: 'field-label', for: id }, 'New announcement'),
      h('p', { class: 'field-hint', id: `${id}-hint` }, ws.solo ? 'Saved on this phone.' : 'Scouts see it on Home after they scan your group code.'),
      box, counter, error,
      h('div', { class: 'actions' }, h('button', { class: 'pill block', type: 'submit' }, 'Post')));
    compose.addEventListener('submit', async (e) => {
      e.preventDefault();
      const problem = checkBody(box.value);
      if (problem) {
        error.textContent = problem;
        error.hidden = false;
        box.focus();
        return;
      }
      await postAnnouncement(me, box.value);
      justPosted = true;
      redraw();
    });
  }

  const item = (a, i) => {
    const remove = lead ? h('button', { class: 'small-btn plain-remove', type: 'button',
      'aria-label': `Remove the announcement “${a.body.slice(0, 40)}”`, onclick: async () => {
        await removeAnnouncement(a.id);
        redraw();
        toast('Removed.', { action: h('button', { class: 'small-btn', type: 'button', onclick: async (e) => {
          e.currentTarget.closest('.toast')?.remove();
          await restoreAnnouncement(a);
          redraw();
        } }, 'Undo'), ms: 6000 });
      } }, icon('trash', 18), 'Remove') : null;
    const posted = justPosted && i === 0;
    return h('li', { class: 'announce-item', tabindex: '-1' },
      h('p', { class: 'announce-meta' },
        posted ? h('span', { class: 'announce-new' }, 'Posted') : fresh.has(a.id) ? h('span', { class: 'announce-new' }, 'New') : null,
        `${a.author_name || 'Your Lead'} · ${whenLabel(a.created_at)}`),
      h('p', { class: 'announce-body' }, a.body),
      remove);
  };

  const el = h('div', { class: 'screen' },
    topbar('Announcements', backHref('#home')),
    h('main', { class: 'content' },
      compose,
      lead && list.length && !ws.solo ? h('a', { class: 'notice notice-link', href: '#share/pack' }, icon('qr', 20),
        h('span', {}, 'Show your group code so scouts get the latest.'), icon('next', 20)) : null,
      list.length
        ? h('ul', { class: 'announce-list', 'aria-label': 'Announcements, newest first' }, list.map(item))
        : emptyState('Nothing posted yet', lead ? 'What you post shows on everyone’s Home.' : 'Your Lead’s messages show here and on Home.')),
    await nowScoutingBar());
  if (justPosted) {
    justPosted = false;
    setTimeout(() => el.querySelector('.announce-item')?.focus(), 60);
  }
  return { el };
}
