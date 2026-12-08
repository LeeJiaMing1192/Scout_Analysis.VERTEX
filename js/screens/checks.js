// Data checks (#checks), for Leads: matches that look wrong at the event,
// each with what looks off and buttons to open the matches involved.
// Nothing here changes data; the Lead looks and decides.

import { backHref, redraw } from '../nav.js';
import { h, icon, topbar, emptyState } from '../ui.js';
import { matchCode } from '../submissions.js';
import { isLead, settingsOf } from '../workspace.js';
import { load } from './teams.js';
import { dataChecks, openChecks, checkKey } from '../data-checks.js';
import { getSetting, setSetting } from '../db.js';
import { nowScoutingBar } from '../now-scouting.js';

const KINDS = [
  ['disagree', 'Scouts disagree', 'Two scouts watched the same team in the same match and saw different things.'],
  ['score', 'Far from the real score', 'Every robot on the alliance was scouted, but the estimates don’t add up to the score.'],
  ['impossible', 'Can’t be right', 'A team or match that doesn’t fit the event’s schedule, or a count that’s too high.'],
];

export const SENSITIVITY_WORDS = [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['strict', 'Strict']];

// Buttons to open each match a check is about.
export function checkButtons(check, byId, extra = null) {
  const subs = check.subs.map((id) => byId.get(id)).filter(Boolean);
  const scouts = new Set(subs.map((s) => s.summary?.scout));
  return h('div', { class: 'check-actions' },
    h('div', { class: 'check-open' }, subs.map((s) => {
      const full = `Open ${s.summary?.scout ? `${s.summary.scout}’s` : 'the'} ${matchCode(s.summary)}, team ${s.summary?.team ?? 'not set'}`;
      const shown = scouts.size === subs.length && s.summary?.scout ? `${s.summary.scout}’s` : `${matchCode(s.summary)} · ${s.summary?.team ?? '?'}`;
      return h('a', { class: 'small-btn', href: `#match/${s.id}`, 'aria-label': full }, `Open ${shown}`);
    })),
    extra);
}

// What looks off. When scouts disagree it's a small table, one column per scout.
export function checkBody(c) {
  if (!c.rows?.length || !c.scouts?.length) return h('p', { class: 'check-text' }, c.text);
  return h('div', { class: 'table-wrap' }, h('table', { class: 'check-table' },
    h('caption', { class: 'visually-hidden' }, 'What each scout saw'),
    h('thead', {}, h('tr', {}, h('td'), c.scouts.map((name) => h('th', { scope: 'col' }, name)))),
    h('tbody', {}, c.rows.map((r) => h('tr', { class: r.total ? 'total' : '' },
      h('th', { scope: 'row' }, r.label),
      r.values.map((v) => h('td', { class: 'num' }, String(v))))))));
}

// Keys of the checks this phone marked "Looks right", per group.
export const okKeys = async (groupId) => (await getSetting(`checksOk:${groupId}`)) ?? [];

export function okButton(check, byId, groupId, ok, on = true) {
  return h('button', { class: 'check-ok', type: 'button', 'aria-label': `${on ? 'Looks right' : 'Look again'}: ${check.title}`,
    onclick: async () => {
      const key = checkKey(check, byId);
      await setSetting(`checksOk:${groupId}`, on ? [...ok, key] : ok.filter((k) => k !== key));
      redraw();
    } }, icon(on ? 'check' : 'undo', 18), on ? 'Looks right' : 'Look again');
}

export async function renderChecks({ me, ws }) {
  const { ev, config, data, subs } = await load(me, ws);
  const header = topbar('Data checks', backHref('#teams'));
  if (!isLead(me) || !ev) {
    return { el: h('div', { class: 'screen' }, header, h('main', { class: 'content' },
      !ev ? emptyState('No event yet', 'Data checks follow your event’s schedule.', isLead(me) ? h('a', { class: 'pill', href: '#event' }, 'Pick your event') : null)
        : emptyState('For Leads', 'Data checks are for your group’s Lead.'))) };
  }
  const sensitivity = settingsOf(ws).checkSensitivity;
  const all = dataChecks(config, subs, data ?? {}, sensitivity);
  const byId = new Map(subs.map((s) => [s.id, s]));
  const ok = await okKeys(ws.id);
  const checks = openChecks(all, ok, byId);
  const marked = all.filter((c) => !checks.includes(c));
  const bulk = await getSetting('checksUndo');
  if (bulk) await setSetting('checksUndo', null);
  const undoNote = bulk?.groupId === ws.id ? h('div', { class: 'form-message assign-note', 'data-kind': 'info', role: 'status' },
    h('span', {}, `Marked ${bulk.keys.length} as right.`),
    h('button', { class: 'small-btn', type: 'button', onclick: async () => {
      await setSetting(`checksOk:${ws.id}`, ok.filter((k) => !bulk.keys.includes(k)));
      redraw();
    } }, 'Undo')) : null;
  const item = (c, on) => h('li', { class: `check ${c.kind}` },
    h('h3', { class: 'check-title' }, c.title),
    checkBody(c),
    checkButtons(c, byId, okButton(c, byId, ws.id, ok, on)));

  const sections = KINDS.map(([kind, title, about]) => {
    const list = checks.filter((c) => c.kind === kind);
    if (!list.length) return null;
    return h('section', {},
      h('h2', { class: 'section-h' }, `${title} (${list.length})`),
      h('p', { class: 'plain checks-about' }, about),
      list.length > 1 ? h('button', { class: 'small-btn checks-all', type: 'button', onclick: async () => {
        const keys = list.map((c) => checkKey(c, byId));
        await setSetting(`checksOk:${ws.id}`, [...ok, ...keys]);
        await setSetting('checksUndo', { groupId: ws.id, keys });
        redraw();
      } }, icon('check', 18), `Looks right: all ${list.length}`) : null,
      h('ul', { class: 'checks' }, list.map((c) => item(c, true))));
  });

  const word = SENSITIVITY_WORDS.find(([k]) => k === sensitivity)?.[1] ?? 'Normal';
  const el = h('div', { class: 'screen' },
    header,
    h('main', { class: 'content' },
      undoNote,
      h('p', { class: 'group-lede' }, checks.length ? `${ev.name} · ${checks.length} to look at` : `${ev.name} · nothing looks off`),
      h('p', { class: 'plain teams-note' }, 'Sensitivity ', h('strong', {}, word), ' · ', h('a', { href: '#group/settings' }, 'change')),
      checks.length ? sections : emptyState('Nothing looks off', 'Checks never change your data.'),
      marked.length ? h('details', { class: 'team-list' },
        h('summary', {}, `Marked right on this phone (${marked.length})`, icon('next', 18)),
        h('ul', { class: 'checks' }, marked.map((c) => item(c, false)))) : null),
    await nowScoutingBar());
  return { el };
}
