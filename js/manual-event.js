// An event typed or pasted in by hand: for when there's no VEX Events
// token, or the event isn't on VEX Events. Pure functions (tested).
//
// Teams: one per line, number first, name after if you like:
//   1234A  Robo Knights
//   5678B
// Schedule: one match per line: the match, then red, red, blue, blue.
//   Q1 1234A 5678B 9012C 3456D
//   2, 1234A, 5678B, 9012C, 3456D        (a number alone means a qual)
//   Q3 10:42 1234A 5678B vs 9012C 3456D  (a time and "vs" are fine)
//   QF 1 1234A 5678B 9012C 3456D         (eliminations: R16, QF, SF, F)
// Headers and blank lines are skipped. A spreadsheet's columns pasted in
// (tabs or commas) work too.

import { normalizeTeam, compareTeams } from './submissions.js';

const TEAM = /^(?:[0-9]{1,5}[A-Z]{0,2}|[A-Z]{2,6}[0-9]{0,2})$/;
const ELIM_ORDER = ['R16', 'QF', 'SF', 'F'];

// A team number in a list: digits with up to two letters ("1234A"), or a
// VEX U name with a digit ("BLRS2"). A word alone on its line counts too.
const isTeam = (token, alone = false) => {
  const t = normalizeTeam(token);
  return Boolean(t && TEAM.test(t) && (/\d/.test(t) || alone));
};

export function parseTeams(text) {
  const out = new Map();
  const add = (number, name = null) => out.set(number, name || out.get(number) || null);
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const tokens = line.split(/[\s,;\t]+/).filter(Boolean);
    if (!isTeam(tokens[0], tokens.length === 1)) {
      // A header or a sentence: keep any team numbers in it.
      for (const tok of tokens) if (isTeam(tok)) add(normalizeTeam(tok));
      continue;
    }
    const rest = tokens.slice(1);
    if (rest.every((tok) => isTeam(tok))) {
      // "1234A 5678B 9012C": a row of numbers.
      for (const tok of tokens) add(normalizeTeam(tok));
    } else {
      // "1234A  Robo Knights": the number, then its name.
      add(normalizeTeam(tokens[0]), line.slice(tokens[0].length).replace(/^[\s,;\t-]+/, '').trim());
    }
  }
  return [...out].map(([number, name]) => ({ number, name, org: null })).sort((a, b) => compareTeams(a.number, b.number));
}

// One schedule line → { level, number?, elim?, label, time, teams[] } or null.
export function parseMatchLine(line) {
  let tokens = String(line ?? '').trim().split(/[\s,;\t|]+/).filter(Boolean)
    .filter((t) => !/^vs\.?$/i.test(t) && t !== '-');
  if (!tokens.length) return null;
  let head = tokens.shift().toUpperCase().replace(/[#.:]$/, '');
  // "QF 2" / "Q 12" / "Match 4": join the word with its number.
  if (/^(Q|QUAL|R16|QF|SF|F|MATCH|M)$/.test(head) && /^\d+(-\d+)?$/.test(tokens[0] ?? '')) head += tokens.shift();
  let level; let number = null; let label; let elim = null;
  let m;
  if ((m = head.match(/^(?:Q|QUAL|MATCH|M)?(\d{1,3})$/))) {
    level = 'qual'; number = Number(m[1]); label = `Q${number}`;
  } else if ((m = head.match(/^(R16|QF|SF|F)-?(\d{1,2})(?:-(\d{1,2}))?$/))) {
    level = 'elim';
    elim = { round: m[1], instance: Number(m[2]), game: Number(m[3] ?? 1) };
    label = m[3] ? `${m[1]} ${m[2]}-${m[3]}` : `${m[1]} ${m[2]}`;
  } else {
    return null; // a header or a note
  }
  // An optional time: "10:42", "10:42AM", "10:42 AM".
  let time = null;
  if (/^\d{1,2}:\d{2}(?:[AP]M)?$/i.test(tokens[0] ?? '')) {
    time = tokens.shift();
    if (/^[AP]M$/i.test(tokens[0] ?? '')) time += ` ${tokens.shift()}`;
  }
  // (Words like "Red" and "Blue" are skipped: a team number has a digit.)
  const teams = tokens.filter((t) => isTeam(t)).map(normalizeTeam);
  if (teams.length < 2) return null;
  return { level, number, elim, label, time, teams };
}

// The whole schedule. robotsPerAlliance: 2 for V5RC.
// → { matches, problems: ['Line 4: …'] }
export function parseSchedule(text, { robotsPerAlliance = 2, date = null } = {}) {
  const matches = [];
  const problems = [];
  const elims = [];
  String(text ?? '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const p = parseMatchLine(line);
    if (!p) {
      if (/\d/.test(line) && i > 0) problems.push(`Line ${i + 1}: couldn’t read “${line.trim().slice(0, 40)}”`);
      return;
    }
    const need = robotsPerAlliance * 2;
    if (p.teams.length !== need) {
      problems.push(`Line ${i + 1} (${p.label}): ${p.teams.length} teams, expected ${need}`);
      if (p.teams.length < need) return;
    }
    const red = p.teams.slice(0, robotsPerAlliance);
    const blue = p.teams.slice(robotsPerAlliance, need);
    const match = { level: p.level, number: p.number, label: p.label, scheduled_at: toIso(p.time, date),
      field: null, red, blue, red_score: null, blue_score: null, played: false };
    if (p.level === 'elim') elims.push({ ...match, elim: p.elim });
    else if (matches.some((x) => x.level === 'qual' && x.number === p.number)) problems.push(`Line ${i + 1}: Q${p.number} appears twice (kept the first)`);
    else matches.push(match);
  });
  matches.sort((a, b) => a.number - b.number);
  elims.sort((a, b) => ELIM_ORDER.indexOf(a.elim.round) - ELIM_ORDER.indexOf(b.elim.round)
    || a.elim.instance - b.elim.instance || a.elim.game - b.elim.game);
  elims.forEach((e, i) => { e.number = i + 1; delete e.elim; });
  return { matches: [...matches, ...elims], problems };
}

// "10:42 AM" on the event's day → an ISO time (the phone's time zone).
function toIso(time, date) {
  if (!time) return null;
  const m = time.match(/^(\d{1,2}):(\d{2})\s*([AP]M)?$/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const ampm = m[3]?.toUpperCase();
  if (ampm === 'PM' && hour < 12) hour += 12;
  if (ampm === 'AM' && hour === 12) hour = 0;
  const d = date ? new Date(`${date}T00:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(hour, Number(m[2]), 0, 0);
  return d.toISOString();
}

// Event data for the phone, from the form.
export function buildManualEvent({ name, date, teamsText, scheduleText, robotsPerAlliance = 2, key = `manual-${crypto.randomUUID()}` }) {
  const teams = parseTeams(teamsText);
  const { matches, problems } = parseSchedule(scheduleText, { robotsPerAlliance, date });
  // Teams in the schedule but not in the list: add them.
  const known = new Set(teams.map((t) => t.number));
  for (const m of matches) for (const t of [...m.red, ...m.blue]) if (!known.has(t)) { known.add(t); teams.push({ number: t, name: null, org: null }); }
  teams.sort((a, b) => compareTeams(a.number, b.number));
  return {
    data: {
      event: { key, id: null, sku: null, name: String(name ?? '').trim() || 'My event', start: date || null, end: date || null,
        city: null, divisions: [], source: 'manual' },
      teams, matches, rankings: [], savedAt: new Date().toISOString(),
    },
    problems,
  };
}
