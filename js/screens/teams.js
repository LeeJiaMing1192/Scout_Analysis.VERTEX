// Lead views, built from the matches on this phone (works offline):
//   #teams        – every team at the event: rank, how often it's been
//                   scouted, average estimated points (overall and per period)
//   #team/<num>   – one team: its averages, every question summed up, its
//                   matches and each saved match
// It shows data; it never ranks teams for a pick. The Lead decides.

import { backHref } from '../nav.js';
import { h, icon, bumper, station, topbar, fill, emptyState, plural } from '../ui.js';
import { isLead, canSeeAll, settingsOf } from '../workspace.js';
import { loadConfig } from '../config.js';
import { withCustom } from '../custom-rules.js';
import { cachedQuestions } from '../announcements.js';
import { listSubmissions, getSetting, setSetting } from '../db.js';
import { cachedEvent } from '../events.js';
import { positionOf, timeOf, matchLabel } from '../schedule.js';
import { positionLabel, matchCode, normalizeTeam } from '../submissions.js';
import { forEvent, teamRows, sortRows, formatAvg, fieldSummary, scoringSections, unlinked } from '../team-stats.js';
import { submissionRow } from './saved.js';
import { nowScoutingBar } from '../now-scouting.js';
import { dataChecks, checksFor, openChecks, fieldScores } from '../data-checks.js';
import { checkButtons, checkBody, okKeys, okButton } from './checks.js';
import { timeAgo } from './event.js';

// Everything the Lead views need (the Checks screen uses it too).
export async function load(me, ws) {
  const ev = ws?.currentEvent ?? null;
  const [base, data, all, questions] = await Promise.all([
    loadConfig(ws.configId), cachedEvent(ev?.key), listSubmissions(), cachedQuestions(),
  ]);
  // Custom questions are summed up on Team pages too, hidden ones included
  // (their answers are still worth reading).
  const config = withCustom(base, questions.map((q) => ({ ...q, hidden_at: null })));
  const subs = ev ? forEvent(all, { eventId: ev.key }) : [];
  return { ev, config, data, subs, seeAll: canSeeAll(me, ws), noEvent: unlinked(all) };
}

const bar = (title, fallback = '#home') => topbar(title, backHref(fallback));

function notice(title, heading, text, link) {
  return { el: h('div', { class: 'screen' }, bar(title), h('main', { class: 'content' }, emptyState(heading, text, link))) };
}

// ---------- All teams ----------

const COLUMNS = (config, hasRanks) => [
  { key: 'team', label: 'Team' },
  hasRanks ? { key: 'rank', label: 'Rank' } : null,
  { key: 'scouted', label: 'Seen' },
  { key: 'avg', label: 'Avg' },
  // A config can give a period a short heading ("End" for End of match).
  ...scoringSections(config).map((s) => ({ key: s.id, label: s.shortLabel ?? s.label })),
  // Extra counts from the config, like yellow pins a match.
  ...(config.teamColumns ?? []).map((c) => ({ key: c.key, label: c.label, extra: true })),
].filter(Boolean);

export async function renderTeams({ me, ws }) {
  const { ev, config, data, subs, seeAll, noEvent } = await load(me, ws);
  if (!seeAll) return notice('Teams', 'For Leads', 'Your Lead can let scouts see the Teams table in Group settings.');
  if (!ev) {
    return notice('Teams', 'No event yet', 'The Teams table follows your event.',
      isLead(me) ? h('a', { class: 'pill', href: '#event' }, 'Pick your event') : null);
  }

  const ranks = new Map((data?.rankings ?? []).map((r) => [r.team, r]));
  const rows = teamRows(config, subs, data?.teams ?? []);
  const columns = COLUMNS(config, ranks.size > 0);
  // Sort: what this phone last chose, else the group's default.
  const groupDefault = settingsOf(ws).teamsSort ?? 'avg';
  const saved = (await getSetting('teamsSort')) ?? {};
  const fresh = saved.groupDefault === groupDefault;
  let sort = { key: fresh ? saved.key : groupDefault, dir: fresh ? saved.dir : null };
  const exists = (key) => columns.some((c) => c.key === key);
  if (!exists(sort.key)) sort = { key: exists(groupDefault) ? groupDefault : 'avg', dir: null };
  const scouted = rows.filter((r) => r.scouted).length;

  const table = h('table', { class: 'teams-table' });
  let find = '';
  const findInput = h('input', { class: 'input find-input', type: 'search', autocomplete: 'off', autocapitalize: 'characters',
    placeholder: 'Find a team', 'aria-label': 'Find a team by number' });
  findInput.addEventListener('input', () => { find = findInput.value.toUpperCase().replace(/[^0-9A-Z]/g, ''); draw(); });
  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && rows.some((r) => r.team === find)) location.hash = `#team/${find}`;
  });
  const naturalDir = (key) => (key === 'team' || key === 'rank' ? 'asc' : 'desc');
  function draw() {
    const sorted = sortRows(rows, sort.key, sort.dir ?? naturalDir(sort.key), ranks).filter((r) => !find || r.team.includes(find));
    const dir = sort.dir ?? naturalDir(sort.key);
    fill(table,
      h('caption', { class: 'visually-hidden' }, `Teams at ${ev.name}. Seen: how many matches your group scouted. Tap a column heading to sort.`),
      h('thead', {}, h('tr', {}, columns.map((c) => {
        const active = c.key === sort.key;
        return h('th', { scope: 'col', 'aria-sort': active ? (dir === 'asc' ? 'ascending' : 'descending') : null },
          h('button', { type: 'button', class: `sort${active ? ' on' : ''}`, onclick: () => {
            sort = active ? { key: c.key, dir: dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: null };
            setSetting('teamsSort', { ...sort, groupDefault });
            draw();
            table.querySelector('th button.on')?.focus();
          } }, c.label, active ? icon(dir === 'asc' ? 'sortUp' : 'sortDown', 16) : null));
      }))),
      h('tbody', {}, sorted.length ? sorted.map((r) => h('tr', { class: r.scouted ? 'team-row' : 'team-row unscouted',
        onclick: (e) => { if (!e.target.closest('a')) location.hash = `#team/${r.team}`; } },
        h('th', { scope: 'row' }, h('a', { href: `#team/${r.team}`, class: 'team-link' },
          bumper(r.team), realName(r.team, r.name) ? h('span', { class: 'team-link-name' }, r.name) : null)),
        ranks.size ? h('td', { class: 'num' }, ranks.get(r.team)?.rank ?? avgCell(null, 'no rank')) : null,
        h('td', { class: 'num' }, r.scouted ? String(r.scouted) : avgCell(null, 'not scouted')),
        h('td', { class: 'num strong' }, avgCell(r.avg)),
        scoringSections(config).map((s) => h('td', { class: 'num' }, avgCell(r.bySection[s.id]))),
        (config.teamColumns ?? []).map((c) => h('td', { class: 'num extra-col' }, avgCell(r.extra[c.key], 'nobody typed it')))))
        : h('tr', {}, h('td', { colspan: String(columns.length), class: 'empty-row' }, `No team matches “${find}”.`))));
  }
  draw();
  const wrap = h('div', { class: 'teams-wrap', onscroll: (e) => e.currentTarget.classList.toggle('scrolled', e.currentTarget.scrollLeft > 0) }, table);

  let checksRow = null;
  if (isLead(me)) {
    const byId = new Map(subs.map((s) => [s.id, s]));
    const open = openChecks(dataChecks(config, subs, data ?? {}, settingsOf(ws).checkSensitivity), await okKeys(ws.id), byId);
    checksRow = h('ul', { class: 'rows' }, h('li', {}, h('a', { class: 'row', href: '#checks' },
      h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'Data checks'),
        h('span', { class: 'sub' }, open.length ? `First: ${open[0].title}` : 'Nothing looks off')),
      h('span', { class: 'row-end' }, open.length ? h('span', { class: 'num row-count', 'aria-label': `${open.length} to look at` }, open.length) : null, icon('next', 20)))));
  }

  const el = h('div', { class: 'screen' },
    bar('Teams'),
    h('main', { class: 'content' },
      h('p', { class: 'group-lede' }, `${ev.name} · ${scouted} of ${rows.length} teams scouted`),
      checksRow,
      h('p', { class: 'plain teams-note' }, `Avg = estimated points per match from your scouts’ taps, no-shows left out.${data?.savedAt ? ` Schedule and ranks from ${timeAgo(data.savedAt)}.` : ''}`),
      noEvent ? h('p', { class: 'plain teams-note' }, `${plural(noEvent, 'saved match isn’t', 'saved matches aren’t')} counted here: scouted before your event was picked.`) : null,
      findInput,
      wrap,
      h('details', { class: 'help-item teams-help' },
        h('summary', {}, h('span', {}, 'What the columns mean'), icon('next', 18)),
        h('dl', {},
          ranks.size ? [h('dt', {}, 'Rank'), h('dd', {}, 'The event’s official ranking, from VEX Events.')] : null,
          h('dt', {}, 'Seen'), h('dd', {}, 'How many matches your group scouted this team in (two scouts on one match count once).'),
          h('dt', {}, 'Avg'), h('dd', {}, 'Estimated points per match, from your scouts’ taps. Not the official score.'),
          scoringSections(config).map((s) => [h('dt', {}, s.shortLabel ?? s.label), h('dd', {}, `The same average for ${s.label} only.`)]),
          (config.teamColumns ?? []).map((c) => [h('dt', {}, c.label), h('dd', {}, c.hint ?? c.title ?? c.label)]),
          h('dt', {}, '—'), h('dd', {}, 'Not scouted yet.')))),
    await nowScoutingBar());
  return { el };
}

// ---------- One team ----------

export async function renderTeam({ param, me, ws }) {
  const team = normalizeTeam(param) ?? String(param ?? '');
  const { ev, config, data, subs, seeAll } = await load(me, ws);
  if (!seeAll) return notice(`Team ${team}`, 'For Leads', 'Your Lead can let scouts see team pages in Group settings.');
  const mine = subs.filter((s) => s.summary?.team === team);
  const listed = (data?.teams ?? []).find((t) => t.number === team);
  const [stats] = teamRows(config, mine, listed ? [listed] : []);
  const rank = (data?.rankings ?? []).find((r) => r.team === team);
  const sections = scoringSections(config);

  const matches = (data?.matches ?? []).filter((m) => positionOf(m, team));
  // Scouted for a match the schedule doesn't have this team in (a typo?).
  // They count in the averages, so show them too.
  const offSchedule = [];
  for (const s of mine) {
    const level = s.summary?.level ?? 'qual';
    if (matches.some((m) => m.level === level && m.number === s.summary?.match)) continue;
    if (!offSchedule.some((x) => x.level === level && x.number === s.summary?.match)) offSchedule.push({ level, number: s.summary?.match });
  }
  const inMatch = (m) => mine.filter((s) => (s.summary?.level ?? 'qual') === m.level && s.summary?.match === m.number);
  const perMatchPoints = (m) => { const here = inMatch(m); return here.length ? teamRows(config, here)[0]?.avg ?? null : null; };

  const facts = [
    rank ? `Rank ${rank.rank} · ${rank.wins}-${rank.losses}-${rank.ties}` : null,
    !stats?.scouted ? 'Not scouted yet' : `Scouted in ${plural(stats.scouted, 'match', 'matches')}`,
    stats?.noShows ? plural(stats.noShows, 'no-show') : null,
  ].filter(Boolean).join(' · ');
  const cover = h('section', { class: 'now team-cover', 'data-alliance': 'none' },
    h('div', { class: 'now-top' },
      h('a', { class: 'icon-btn', href: backHref('#teams'), 'aria-label': 'Back' }, icon('back')),
      h('span', { class: 'now-top-title', 'aria-hidden': 'true' }, 'Team')),
    h('h1', { class: 'now-hero num', tabindex: '-1' }, team),
    realName(team, listed?.name) ? h('p', { class: 'team-cover-name' }, listed.name, listed.org ? h('span', { class: 'team-cover-org' }, ` · ${listed.org}`) : null)
      : !listed && data?.teams?.length ? h('p', { class: 'team-cover-name' }, 'Not on this event’s team list') : null,
    h('p', { class: 'now-sub' }, facts));

  // Data checks about this team come first: read them before trusting the numbers.
  const byId = new Map(subs.map((s) => [s.id, s]));
  const ok = await okKeys(ws.id);
  const teamChecks = ev && isLead(me)
    ? openChecks(checksFor(dataChecks(config, subs, data ?? {}, settingsOf(ws).checkSensitivity), team), ok, byId) : [];
  const checksEl = teamChecks.length ? h('details', { class: 'team-list team-checks' },
    h('summary', {}, `${plural(teamChecks.length, 'data check')} about this team`, icon('next', 18)),
    h('ul', { class: 'checks' }, teamChecks.map((c) => h('li', { class: `check ${c.kind}` },
      h('h3', { class: 'check-title' }, c.title), checkBody(c), checkButtons(c, byId, okButton(c, byId, ws.id, ok))))),
    h('p', { class: 'plain teams-note' }, h('a', { href: '#checks' }, 'All data checks'))) : null;

  const averages = stats?.matches ? h('section', {},
    h('h2', { class: 'section-h' }, 'Average per match'),
    h('dl', { class: 'parts team-parts' },
      sections.map((s) => h('div', { class: 'part' },
        h('dt', { class: 'part-label' }, s.label), h('dd', { class: 'part-value num' }, formatAvg(stats.bySection[s.id])))),
      h('div', { class: 'part total' },
        h('dt', { class: 'part-label' }, `Estimated, over ${plural(stats.matches, 'match', 'matches')}`),
        h('dd', { class: 'part-value num' }, formatAvg(stats.avg)))),
    stats.best != null && stats.matches > 1 ? h('p', { class: 'plain teams-note' }, `Best match: ${formatAvg(stats.best)} estimated points.`) : null,
    // Counts, not points: "Yellow pins a match 1.5 (from 2 matches)".
    (config.teamColumns ?? []).length ? h('dl', { class: 'parts team-parts team-extra' },
      config.teamColumns.map((c) => h('div', { class: 'part' },
        h('dt', { class: 'part-label' }, c.title ?? c.label,
          stats.extraMatches[c.key] ? h('span', { class: 'part-sub' }, ` · from ${plural(stats.extraMatches[c.key], 'match', 'matches')}`) : h('span', { class: 'part-sub' }, ' · nobody typed it yet')),
        h('dd', { class: 'part-value num' }, formatAvg(stats.extra[c.key]))))) : null) : null;

  const summary = mine.length ? fieldSummary(config, mine) : [];
  const bySection = new Map();
  for (const item of summary) {
    if (!bySection.has(item.section)) bySection.set(item.section, []);
    bySection.get(item.section).push(item);
  }
  const details = summary.length ? h('section', {},
    h('h2', { class: 'section-h' }, 'What scouts saw'),
    [...bySection].map(([section, items]) => h('div', { class: 'team-fields' },
      h('h3', { class: 'team-fields-h' }, section),
      h('dl', {}, items.map(fieldRow))))) : null;

  const matchRows = [
    ...matches.map((m) => {
      const pos = positionOf(m, team);
      const n = inMatch(m).length;
      const pts = perMatchPoints(m);
      return { m, el: h('li', {},
        h('span', { class: 'num team-match-code' }, matchLabel(m, matchCode({ level: m.level, match: m.number }))),
        station(positionLabel(pos), pos.replace(/\d/, '')),
        h('span', { class: 'team-match-when' }, outcome(m, pos, fieldScores(config, subs, m.level, m.number))),
        h('span', { class: `team-match-scouted${n ? '' : ' none'}` },
          pts != null ? h('span', { class: 'num team-match-pts' }, `${formatAvg(pts)} pts`) : n ? 'No-show' : m.played ? 'Not scouted' : '')) };
    }),
    ...offSchedule.map((m) => {
      const pts = perMatchPoints(m);
      return { m, el: h('li', { class: 'off-schedule' },
        h('span', { class: 'num team-match-code' }, matchCode({ level: m.level, match: m.number })),
        station('?', null),
        h('span', { class: 'team-match-when off' }, `Not in ${team}’s schedule`),
        h('span', { class: 'team-match-scouted' }, pts != null ? h('span', { class: 'num team-match-pts' }, `${formatAvg(pts)} pts`) : 'No-show')) };
    }),
  ].sort((a, b) => (a.m.level === b.m.level ? (a.m.number ?? 0) - (b.m.number ?? 0) : a.m.level === 'qual' ? -1 : 1));
  const schedule = matchRows.length ? h('section', {},
    h('h2', { class: 'section-h' }, 'Matches here'),
    h('ul', { class: 'team-matches' }, matchRows.map((x) => x.el))) : null;

  const list = mine.length ? h('section', {},
    h('h2', { class: 'section-h' }, 'Saved matches'),
    h('ul', { class: 'submission-list' }, mine.map((s) => h('li', {}, submissionRow(s, mine, { showScout: true, lead: isLead(me) }))))) : null;

  const el = h('div', { class: 'screen' },
    cover,
    h('main', { class: 'content' },
      !ev ? h('p', { class: 'plain' }, 'Pick your event to see this team’s matches.') : null,
      !mine.length && ev ? emptyState('Not scouted yet', 'No one in your group has scouted this team here.') : null,
      averages, checksEl, schedule, details, list,
      isLead(me) ? h('a', { class: 'pill secondary block team-plan', href: `#assign/${team}` }, `Plan who watches ${team}`, icon('next', 20)) : null),
    await nowScoutingBar());
  return { el };
}

// Some events list a placeholder name ("Team 1234A"): skip it.
const realName = (team, name) => Boolean(name) && name !== `Team ${team}`;

function avgCell(n, words = 'no data') {
  return n == null ? [h('span', { 'aria-hidden': 'true' }, '—'), h('span', { class: 'visually-hidden' }, words)] : formatAvg(n);
}

// "Won 45–30" from this team's side: the official score when downloaded,
// else the one scouts typed (marked), else the time.
function outcome(m, pos, seen) {
  const official = m.played && m.red_score != null;
  if (!official && !seen) return m.played ? 'Played' : timeOf(m) ?? '';
  const red = official ? m.red_score : seen.red;
  const blue = official ? m.blue_score : seen.blue;
  const [ours, theirs] = pos.startsWith('red') ? [red, blue] : [blue, red];
  const words = `${ours > theirs ? 'Won' : ours < theirs ? 'Lost' : 'Tied'} ${ours}–${theirs}`;
  return official ? words : `${words} (scouts)`;
}

function fieldRow(item) {
  let value;
  if (item.kind === 'average') value = item.value == null ? '—' : `${formatAvg(item.value)} a match`;
  else if (item.kind === 'yes') value = `${item.yes} of ${item.answered}`;
  else if (item.kind === 'choices') value = item.counts.length ? item.counts.map((c) => `${c.label} ${c.count}`).join(' · ') : '—';
  else {
    return h('div', { class: 'team-field texts' },
      h('dt', {}, item.label),
      h('dd', {}, item.texts.length
        ? h('ul', { class: 'team-notes' }, item.texts.map((t) => h('li', {},
          h('span', { class: 'num' }, matchCode(t.sub.summary)), ` ${t.text}`,
          t.sub.summary?.scout ? h('span', { class: 'team-note-by' }, ` · ${t.sub.summary.scout}`) : null)))
        : '—'));
  }
  return h('div', { class: 'team-field' }, h('dt', {}, item.label), h('dd', { class: 'num' }, value));
}
