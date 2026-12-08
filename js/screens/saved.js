// Matches: the matches on this phone, newest first, grouped by event.
//   #saved           – my matches
//   #saved/everyone  – everyone's (Leads, or Scouts if the group allows it)
// Tap one to view or edit it (delete is inside).

import { backHref } from '../nav.js';
import { h, icon, bumper, topbar, plural } from '../ui.js';
import { listSubmissions } from '../db.js';
import { positionLabel, matchCode, handStatus, needsHandover } from '../submissions.js';
import { nowScoutingBar } from '../now-scouting.js';
import { isLead, canSeeAll } from '../workspace.js';

export async function renderSaved({ param, me, ws }) {
  const [all, bar] = await Promise.all([listSubmissions(), nowScoutingBar()]);
  const lead = isLead(me);
  const seeAll = canSeeAll(me, ws);
  const everyone = seeAll && param === 'everyone';
  const mine = (s) => !s.scoutId || s.scoutId === me.id;
  const submissions = all.filter((s) => s.submittedAt && (everyone || mine(s)));
  const waiting = all.filter((s) => mine(s) && needsHandover(s)).length;

  const byEvent = new Map();
  for (const s of submissions) {
    const key = s.event || 'No event';
    if (!byEvent.has(key)) byEvent.set(key, []);
    byEvent.get(key).push(s);
  }

  const switcher = seeAll ? h('div', { class: 'segmented wide list-switch', role: 'group', 'aria-label': 'Whose matches' },
    h('a', { class: 'seg-link', href: '#saved', 'aria-current': everyone ? null : 'page' }, 'Mine'),
    h('a', { class: 'seg-link', href: '#saved/everyone', 'aria-current': everyone ? 'page' : null }, 'Everyone')) : null;

  const body = submissions.length
    ? [...byEvent].map(([event, subs]) => h('section', {},
      h('h2', { class: 'section-h' }, `${event} · ${subs.length}`),
      h('ul', { class: 'submission-list' }, subs.map((s) => h('li', {}, submissionRow(s, submissions, { showScout: everyone, lead }))))))
    : h('div', { class: 'empty-state' },
      h('h2', {}, everyone ? 'No matches from your group yet' : 'No matches yet'),
      h('p', {}, everyone
        ? 'Matches show up here once you collect them from your scouts’ phones (QR codes or files).'
        : 'Matches you save show up here, even with no signal.'),
      everyone ? h('a', { class: 'pill', href: '#collect' }, 'Collect matches') : h('a', { class: 'pill', href: '#match' }, 'Start scouting'));

  // Footer: where my matches are, and the way to move them.
  const statusText = lead
    ? `${plural(all.filter((s) => s.submittedAt).length, 'match', 'matches')} on this phone`
    : waiting ? `${plural(waiting, 'match', 'matches')} not handed to your Lead yet` : 'Your Lead has all your matches';
  const statusEl = h('p', { class: `status ${!lead && waiting ? 'local' : 'sent'}`, role: 'status' },
    icon(!lead && !waiting ? 'check' : 'device', 18), h('span', {}, statusText));
  const action = lead
    ? h('a', { class: 'pill', href: '#collect' }, icon('qr', 20), 'Collect')
    : waiting && !ws.solo ? h('a', { class: 'pill', href: '#share' }, icon('qr', 20), 'Hand over') : null;

  const el = h('div', { class: 'screen' },
    topbar('Matches', backHref('#home')),
    h('main', { class: 'content' }, switcher, body),
    bar,
    h('footer', { class: 'bottombar' }, statusEl, action));
  return { el };
}

// One row: the team as its license plate, the match and position, the
// points, and where the data is (only when rows differ).
export function submissionRow(sub, all = [sub], { showScout = false, lead = false } = {}) {
  const states = new Set(all.map((x) => handStatus(x, { lead }).state));
  const mixed = states.size > 1;
  const { team, position, alliance, scout } = sub.summary ?? {};
  const code = matchCode(sub.summary);
  const where = position ? positionLabel(position) : '';
  const time = new Date(sub.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const status = handStatus(sub, { lead });
  return h('a', { class: 'submission-row', href: `#match/${sub.id}`,
    'aria-label': `${code}, team ${team ?? 'not set'}, ${where || 'no position'}, by ${scout ?? 'unknown'}, ${sub.estimatedPoints} estimated points, ${status.text}` },
    h('span', { class: 'submission-team', 'aria-hidden': 'true' }, bumper(team, alliance)),
    h('span', { class: 'submission-main' },
      h('span', { class: 'submission-title num' }, code),
      h('span', { class: 'sub' }, [where, sub.summary?.noShow ? 'no-show' : null, showScout && scout, `saved ${time}`].filter(Boolean).join(' · '))),
    h('span', { class: 'pts' },
      h('span', { class: 'value num' }, sub.estimatedPoints),
      h('span', { class: 'pts-unit', 'aria-hidden': 'true' }, 'est. pts'),
      mixed ? h('span', { class: `sync-chip ${status.state}` }, status.state === 'sent' ? 'Handed over' : 'Not yet') : null));
}
