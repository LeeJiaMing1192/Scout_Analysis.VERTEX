// The group's Current event (#event): its name, then its schedule, so anyone
// can check who's in a match. Leads pick the event here:
//   – from VEX Events (their team's events, or an event code / link), or
//   – typed in by hand (no token, or an event that isn't on VEX Events).
// The event then reaches Scouts in the group code (js/exchange.js).

import { backHref, redraw } from '../nav.js';
import { h, icon, formField, formMessage, busy, confirmDialog, bumper, fill, sheet, plural } from '../ui.js';
import { isLead } from '../workspace.js';
import { loadConfig } from '../config.js';
import { timeOf } from '../schedule.js';
import { cachedEvent, cachedPlan, setCurrentEvent, refreshCurrentEvent, clearCurrentEvent } from '../events.js';
import { teamEvents, eventBySku, searchEvents, downloadEvent, skuFrom } from '../robotevents.js';
import { buildManualEvent } from '../manual-event.js';
import { assignmentsFor } from '../assignments.js';
import { alliancePositions, positionLabel } from '../submissions.js';
import { getSetting, setSetting, deleteSetting, getDraft } from '../db.js';
import { startPlannedMatch } from './match.js';

export async function renderEvent({ me, ws }) {
  const lead = isLead(me);
  const config = await loadConfig(ws.configId);
  const ev = ws.currentEvent;
  const data = ev ? await cachedEvent(ev.key) : null;
  const message = formMessage();
  const note = await getSetting('eventNote');
  if (note) {
    message.show(note, 'info');
    await deleteSetting('eventNote');
  }

  const quals = data?.matches.filter((m) => m.level === 'qual') ?? [];
  const elims = data?.matches.filter((m) => m.level === 'elim') ?? [];

  // ---------- the cover ----------
  const cover = h('section', { class: 'now event-cover', 'data-alliance': 'none' },
    h('div', { class: 'now-top' },
      h('a', { class: 'icon-btn', href: backHref('#group'), 'aria-label': 'Back' }, icon('back')),
      h('span', { class: 'now-top-title', 'aria-hidden': 'true' }, 'Event'), h('span')),
    ev
      ? [
        h('h1', { class: 'now-hero event-title', tabindex: '-1' }, ev.name),
        h('p', { class: 'now-sub' }, [formatDates(ev.start, ev.end), ev.city, ev.sku, ev.division?.name].filter(Boolean).join(' · ')),
        h('p', { class: 'event-facts' }, data
          ? [plural(data.teams.length, 'team'), quals.length ? plural(quals.length, 'qualification match', 'qualification matches') : 'schedule not out yet',
            `${ev.source === 'manual' ? 'typed in' : 'updated'} ${timeAgo(data.savedAt)}`].join(' · ')
          : 'Not on this phone yet. Scan your Lead’s group code to get it.'),
      ]
      : [
        h('h1', { class: 'now-hero', tabindex: '-1' }, 'No event yet'),
        h('p', { class: 'now-sub' }, lead
          ? 'Pick your event. Its teams and schedule fill in each match’s team for you, and go to your scouts in the group code.'
          : 'Your Lead picks the event. Scan their group code to get its schedule.'),
      ]);

  // ---------- the schedule ----------
  const plan = ev ? await cachedPlan(ev.key) : { shifts: [], watches: [] };
  const mine = new Set(assignmentsFor({ scoutId: me.id, ...plan, matches: data?.matches ?? [] }).map((a) => `${a.level}:${a.number}:${a.position}`));
  const positions = alliancePositions(config);
  const all = [...quals, ...elims];
  const nextMatch = all.find((x) => !x.played);
  const SHOWN = 8;
  const from = Math.max(0, all.indexOf(nextMatch) - 1);
  const first = nextMatch ? all.slice(from, from + SHOWN) : all.slice(-SHOWN);
  const tbody = h('tbody', {}, first.map((m) => matchRow(m, m === nextMatch, positions, mine)));
  const showAll = all.length > first.length ? h('button', { class: 'pill secondary block', type: 'button', onclick: () => {
    fill(tbody, ...all.map((m) => matchRow(m, m === nextMatch, positions, mine)));
    showAll.remove();
  } }, `Show all ${all.length} matches`) : null;
  const schedule = data && all.length
    ? h('section', {},
      h('h2', { class: 'section-h' }, 'Schedule'),
      nextMatch ? h('p', { class: 'plain schedule-hint' }, 'Tap a team in a match still to play to scout it.') : null,
      h('div', { class: 'table-wrap' }, h('table', { class: 'schedule' },
        h('caption', { class: 'visually-hidden' }, 'Match schedule. Your matches are marked “you scout”.'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Match'),
          positions.map((p) => h('th', { scope: 'col', class: `st ${p.replace(/\d/, '')}` }, positionLabel(p))))),
        tbody)),
      showAll)
    : data ? h('p', { class: 'notice' }, 'The schedule isn’t out yet. Tap Update once the event posts it.') : null;

  const rankings = data?.rankings?.length ? h('details', { class: 'team-list' },
    h('summary', {}, `Rankings (${data.rankings.length})`, icon('next', 18)),
    h('ol', { class: 'rank-list' }, [...data.rankings].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).map((r) => h('li', {},
      h('a', { href: `#team/${encodeURIComponent(r.team)}` }, h('span', { class: 'num rank-no' }, r.rank ?? '—'), bumper(r.team),
        h('span', { class: 'sub' }, `${r.wins}-${r.losses}-${r.ties}${r.wp != null ? ` · ${r.wp} WP` : ''}`)))))) : null;

  const teams = data?.teams.length ? h('details', { class: 'team-list' },
    h('summary', {}, `All ${data.teams.length} teams`, icon('next', 18)),
    h('ul', { class: 'plain-list' }, data.teams.map((t) => h('li', {},
      h('a', { href: `#team/${encodeURIComponent(t.number)}` }, h('span', { class: 'num' }, t.number), t.name ? ` ${t.name}` : ''))))) : null;

  const refreshBtn = ev?.source === 'robotevents'
    ? h('button', { class: 'pill secondary block', type: 'button' }, icon('refresh', 20), 'Update schedule and scores') : null;
  refreshBtn?.addEventListener('click', () => busy(refreshBtn, 'Updating…', async () => {
    try {
      const fresh = await refreshCurrentEvent();
      if (!fresh) return message.show('This phone has no signal right now. The schedule on it still works.', 'error');
      await setSetting('eventNote', `Updated: ${plural(fresh.matches.filter((m) => m.played).length, 'match', 'matches')} with scores.${lead ? ' Share the group code again so scouts get it.' : ''}`);
      redraw();
    } catch (err) { message.show(err.message, 'error'); }
  }));

  const el = h('div', { class: 'screen' },
    cover,
    h('main', { class: 'content' }, message.el,
      lead && ev ? h('ul', { class: 'rows' },
        h('li', {}, h('a', { class: 'row', href: '#assign' },
          h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'Plan who watches what'),
            h('span', { class: 'sub' }, 'Position shifts and team watches')), icon('next', 20))),
        h('li', {}, h('a', { class: 'row', href: '#share/pack' },
          h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'Share the group code'),
            h('span', { class: 'sub' }, 'Scouts scan it to get this schedule and their assignments')), icon('next', 20)))) : null,
      !lead && !data ? h('a', { class: 'pill block', href: '#collect' }, icon('qr', 20), 'Scan the group code') : null,
      schedule, refreshBtn, rankings, teams,
      lead ? picker(config, ws, ev, message) : null));
  return { el };
}

// ---------- Leads: find the event on VEX Events and download it ----------
// Search by name, city or code; every event found has its own Download
// button. Used here and on the Plan screen before there's an event.
// onDone(text): after a download. By default: a note on this screen.
export function eventFinder({ config, ws, ev, message, onDone }) {
  const programId = config.robotevents?.programId ?? 1;
  const finish = onDone ?? (async (text) => { await setSetting('eventNote', text); redraw(); });
  const status = h('p', { class: 'plain event-found', 'aria-live': 'polite', hidden: true });
  const results = h('ul', { class: 'rows event-results', 'aria-label': 'Events found', hidden: true });

  const q = h('input', { class: 'input', type: 'search', enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false',
    placeholder: 'Name, city or code', 'aria-label': 'Event name, city or event code' });
  const go = h('button', { class: 'pill', type: 'submit' }, icon('search', 20), 'Search');
  const form = h('form', { class: 'event-search', role: 'search', novalidate: true }, q, go);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = q.value.trim();
    if (text.length < 2) {
      q.focus();
      return message.show('Type part of the event’s name, its city, or its code (RE-V5RC-…).', 'error');
    }
    message.show('');
    busy(go, 'Searching…', async () => {
      try {
        // An event code or an events.vex.com link finds that one event.
        const sku = skuFrom(text);
        if (sku) return show([await eventBySku(sku)], 1);
        const { events, total } = await searchEvents(text, programId);
        show(events, total, `No event this season matches “${text}”. Try one word of the name, the city, or the event code.`);
      } catch (err) { message.show(err.message, 'error'); }
    });
  });

  // The group's own team: the events it's signed up for.
  const team = ws.teamNumber;
  const ours = team ? h('button', { class: 'link-btn event-ours', type: 'button' }, `Or show ${team}’s events this season`) : null;
  ours?.addEventListener('click', () => busy(ours, 'Searching…', async () => {
    try {
      const found = await teamEvents(team, programId);
      show(found, found.length, `${team} isn’t signed up for any event this season yet.`, `${team} is signed up for ${plural(found.length, 'event')}.`);
    } catch (err) { message.show(err.message, 'error'); }
  }));

  function show(list, total, emptyText = 'Nothing found.', heading = null) {
    status.hidden = false;
    status.textContent = !list.length ? emptyText
      : heading ?? (total > list.length ? `${total} events match. The first ${list.length}, coming up first:`
        : `${plural(total, 'event')} found${list.length > 1 ? ', coming up first' : ''}:`);
    results.hidden = !list.length;
    results.replaceChildren(...list.map(resultRow));
  }

  function resultRow(r) {
    const isCurrent = ev?.id === r.id;
    const btn = h('button', { class: 'small-btn primary download-btn', type: 'button',
      'aria-label': `${isCurrent ? 'Download again' : 'Download'}: ${r.name}` }, icon('download', 18), isCurrent ? 'Update' : 'Download');
    btn.addEventListener('click', () => busy(btn, 'Downloading…', () => choose(r).catch((err) => message.show(err.message, 'error'))));
    return h('li', { class: 'event-result' },
      h('div', { class: 'row-main' },
        h('span', { class: 'title' }, r.name),
        h('span', { class: 'sub' }, [formatDates(r.start, r.end), r.city, r.sku].filter(Boolean).join(' · ')),
        isCurrent ? h('span', { class: 'event-current' }, 'Your event now') : null),
      btn);
  }

  async function choose(summary) {
    if (ev && ev.id !== summary.id) {
      const ok = await confirmDialog({
        title: `Switch to ${summary.name}?`,
        body: `Matches already scouted at ${ev.name} stay as they are. Scouts get the new event when they scan the group code again.`,
        confirmLabel: 'Switch event', danger: false,
      });
      if (!ok) return;
    }
    const division = summary.divisions?.length > 1 ? await pickDivision(summary) : summary.divisions?.[0]?.id ?? 1;
    if (division == null) return;
    message.show(`Downloading ${summary.name}…`, 'info');
    const data = await downloadEvent(summary, division);
    await setCurrentEvent(data);
    const quals = data.matches.filter((m) => m.level === 'qual').length;
    await finish(`Downloaded ${summary.name}: ${plural(data.teams.length, 'team')}, ${quals ? plural(quals, 'qualification match', 'qualification matches') : 'schedule not out yet'}. Share the group code so your scouts get it.`);
  }

  return h('div', { class: 'event-finder' }, form, ours, status, results);
}

// The Lead's event section: find it on VEX Events, or type it in.
function picker(config, ws, ev, message) {
  const finder = eventFinder({ config, ws, ev, message });

  // ---------- typed in by hand ----------
  const manualMsg = formMessage();
  const mName = formField('Event name', { type: 'text', maxlength: 120 });
  const mDate = formField('Date (optional)', { type: 'date' });
  const mTeams = formField('Teams (optional)', { tag: 'textarea', rows: 4, spellcheck: 'false', placeholder: '1234A Robo Knights\n5678B' }, 'One per line. Teams in the schedule are added anyway.');
  const mSched = formField('Schedule', { tag: 'textarea', rows: 6, spellcheck: 'false', placeholder: 'Q1 1234A 5678B 9012C 3456D\nQ2 10:42 1111A 2222B vs 3333C 4444D' },
    'One match per line: the match, then red, red, blue, blue. A time and “vs” are fine. Paste from a spreadsheet works too.');
  if (ev?.source === 'manual') mName.input.value = ev.name;
  const saveManual = h('button', { class: 'pill secondary block', type: 'submit' }, 'Use this event');
  const manualForm = h('form', { class: 'form', novalidate: true }, manualMsg.el, mName.el, mDate.el, mTeams.el, mSched.el, h('div', { class: 'actions' }, saveManual));
  manualForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!mName.input.value.trim()) return mName.setError('Give the event a name.');
    const key = ev?.source === 'manual' ? ev.key : undefined;
    const { data, problems } = buildManualEvent({ name: mName.input.value, date: mDate.input.value || null,
      teamsText: mTeams.input.value, scheduleText: mSched.input.value, robotsPerAlliance: config.alliance.robotsPerAlliance, ...(key ? { key } : {}) });
    if (problems.length) {
      const go = await confirmDialog({ title: `${plural(problems.length, 'line')} couldn’t be read`, body: `${problems.slice(0, 4).join(' ')} Use the rest anyway?`, confirmLabel: 'Use the rest', danger: false });
      if (!go) return;
    }
    await setCurrentEvent(data);
    await setSetting('eventNote', `Saved: ${plural(data.teams.length, 'team')}, ${plural(data.matches.length, 'match', 'matches')}. Share the group code so your scouts get it.`);
    redraw();
  });

  const stop = ev ? h('button', { class: 'text-btn danger', type: 'button', onclick: async () => {
    const ok = await confirmDialog({ title: 'Stop using this event?', body: 'Its schedule stays on this phone, and matches scouted there are kept. New matches won’t be linked to an event until you pick one.', confirmLabel: 'Stop using it' });
    if (!ok) return;
    await clearCurrentEvent();
    redraw();
  } }, 'Stop using this event') : null;

  return h('section', { class: 'event-picker' },
    h('h2', { class: 'section-h' }, ev ? 'Change event' : 'Find your event'),
    h('p', { class: 'plain' }, 'Search events.vex.com, VEX’s official events site, then tap Download next to your event. Its teams and match schedule come to this phone; after that it works with no signal.'),
    finder,
    h('details', { class: 'team-list', open: !navigator.onLine || undefined },
      h('summary', {}, 'No signal or not on VEX Events? Type it in', icon('next', 18)), manualForm),
    stop);
}

// A multi-division event: which division is the group in? → id, or null.
function pickDivision(summary) {
  return new Promise((resolve) => {
    let chosen = null;
    const { close } = sheet('Which division?', [
      h('p', { class: 'sheet-body' }, `${summary.name} has ${summary.divisions.length} divisions. Pick yours; its schedule downloads.`),
      h('div', { class: 'actions' }, summary.divisions.map((d) => h('button', { class: 'pill secondary block', type: 'button',
        onclick: () => { chosen = d.id; close(); } }, d.name))),
    ], { onClose: () => resolve(chosen) });
  });
}

// One schedule row: the match (time, or the score once played), then a plate per position.
function matchRow(m, isNext, positions, mine) {
  const code = m.label ?? `${m.level === 'elim' ? 'E' : 'Q'}${m.number}`;
  const score = m.played && m.red_score != null && m.blue_score != null
    ? h('span', { class: 'schedule-score', 'aria-label': `Red ${m.red_score}, Blue ${m.blue_score}` },
      h('span', { class: `red${m.red_score > m.blue_score ? ' won' : ''}` }, m.red_score), '–',
      h('span', { class: `blue${m.blue_score > m.red_score ? ' won' : ''}` }, m.blue_score))
    : null;
  return h('tr', { class: `${m.played ? 'played' : ''}${isNext ? ' next-up' : ''}` },
    h('th', { scope: 'row' }, h('span', { class: 'schedule-code num' }, code),
      h('span', { class: `schedule-time${isNext ? ' next' : ''}` }, m.played ? score ?? 'Played' : isNext ? `Next${timeOf(m) ? ` · ${timeOf(m)}` : ''}` : timeOf(m) ?? '')),
    positions.map((p) => {
      const color = p.replace(/\d/, '');
      const team = m[color]?.[Number(p.slice(color.length)) - 1] ?? null;
      const isMine = mine.has(`${m.level}:${m.number}:${p}`);
      const plate = bumper(team, color, { mine: isMine });
      if (m.played || !team) return h('td', {}, plate);
      return h('td', {}, h('button', { class: 'schedule-pick', type: 'button',
        'aria-label': `Scout ${team} in ${code}, ${positionLabel(p)}${isMine ? ', your assignment' : ''}`,
        onclick: () => scoutFromSchedule({ level: m.level, number: m.number, position: p, team }, code) }, plate));
    }));
}

async function scoutFromSchedule(item, code) {
  const drafts = await Promise.all([getDraft(), getDraft('second')]);
  if (drafts.some((d) => d && d.createdAt !== d.updatedAt)) {
    const ok = await confirmDialog({
      title: `Start ${code} · ${item.team} instead?`,
      body: 'Your unfinished match will be thrown away. Matches you already saved are not affected.',
      confirmLabel: `Scout ${item.team}`,
    });
    if (!ok) return;
  }
  await startPlannedMatch([item]);
}

// "Dec 13" or "Dec 13–14"
export function formatDates(start, end) {
  if (!start) return '';
  const d = (x) => new Date(String(x).length === 10 ? `${x}T12:00:00` : x);
  const a = d(start);
  if (Number.isNaN(a.getTime())) return '';
  const first = a.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const b = end ? d(end) : null;
  if (!b || Number.isNaN(b.getTime()) || b.toDateString() === a.toDateString()) return first;
  return `${first}–${b.toLocaleDateString([], b.getMonth() === a.getMonth() ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
}

// "just now", "5 min ago", "3 h ago", "Dec 4"
export function timeAgo(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

