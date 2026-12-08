// Assignments, worked out on the phone. Pure functions (tested).
//
// A Lead stores two kinds of instruction:
//   Position shift – "Red 1 for Q1–Q20"   { scout_id, position, from_match, to_match }
//   Team watch     – "follow 1234A"        { scout_id, team }
// With the schedule, each phone turns them into Assignments: "watch <team>
// in <match> at <position>". Nothing derived is stored, so Assignments work
// offline and follow schedule changes.

import { findMatch, teamAt, positionOf, byPlayOrder } from './schedule.js';

const key = (a) => `${a.level}:${a.number}:${a.team ?? a.position}`;

// One Scout's Assignments at the event, in play order.
export function assignmentsFor({ scoutId, shifts = [], watches = [], matches = [] }) {
  const out = new Map();
  const add = (a) => {
    const k = key(a);
    const existing = out.get(k);
    out.set(k, existing ? { ...existing, source: 'both' } : a);
  };
  for (const s of shifts.filter((x) => x.scout_id === scoutId)) {
    for (let n = s.from_match; n <= s.to_match; n++) {
      const m = findMatch(matches, 'qual', n);
      if (matches.length && !m) continue; // past the end of the schedule
      add({ level: 'qual', number: n, position: s.position, team: teamAt(m, s.position),
        scheduled_at: m?.scheduled_at ?? null, played: Boolean(m?.played), source: 'shift' });
    }
  }
  for (const w of watches.filter((x) => x.scout_id === scoutId)) {
    for (const m of matches) {
      const position = positionOf(m, w.team);
      if (!position) continue;
      add({ level: m.level, number: m.number, position, team: w.team,
        scheduled_at: m.scheduled_at ?? null, played: Boolean(m.played), source: 'watch' });
    }
  }
  return [...out.values()].sort(byPlayOrder);
}

// Has this Scout saved a match for this Assignment?
export function isDone(a, mySubmissions) {
  return mySubmissions.some((s) => !s.deletedAt && s.submittedAt
    && (s.summary?.level ?? 'qual') === a.level && s.summary?.match === a.number
    && (a.team ? s.summary?.team === a.team : s.summary?.position === a.position));
}

// Assignments grouped by match: [{ level, number, items: [a, a] }].
// Two items = two teams at once in that match.
export function byMatch(assignments) {
  const groups = [];
  for (const a of assignments) {
    const last = groups.at(-1);
    if (last && last.level === a.level && last.number === a.number) last.items.push(a);
    else groups.push({ level: a.level, number: a.number, items: [a] });
  }
  return groups;
}

function everyonesAssignments(plan, matches) {
  const scouts = new Set([...(plan.shifts ?? []), ...(plan.watches ?? [])].map((x) => x.scout_id));
  return [...scouts].flatMap((scoutId) =>
    assignmentsFor({ scoutId, shifts: plan.shifts, watches: plan.watches, matches }).map((a) => ({ ...a, scoutId })));
}

// Per qualification match: how many stations someone watches.
export function coverage(plan, matches) {
  const all = everyonesAssignments(plan, matches);
  return matches.filter((m) => m.level === 'qual').map((m) => ({
    number: m.number,
    played: Boolean(m.played),
    total: m.red.length + m.blue.length,
    covered: new Set(all.filter((a) => a.level === 'qual' && a.number === m.number).map((a) => a.position)).size,
  }));
}

// The Coverage grid: each qual still to play, who watches each station.
// → [{ number, scheduled_at, scouts: { red1: [id], red2: [], … }, doubled: [id] }]
// The Lead decides what to do about gaps; the app never fills them itself.
export function coverageGrid(plan, matches, positions) {
  const all = everyonesAssignments(plan, matches);
  return matches
    .filter((m) => m.level === 'qual' && !m.played)
    .sort((a, b) => a.number - b.number)
    .map((m) => {
      const scouts = Object.fromEntries(positions.map((p) => [p, [...new Set(all
        .filter((a) => a.level === 'qual' && a.number === m.number && a.position === p)
        .map((a) => a.scoutId))]]));
      const ids = Object.values(scouts).flat();
      const doubled = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
      return { number: m.number, scheduled_at: m.scheduled_at ?? null, red: m.red, blue: m.blue, scouts, doubled };
    });
}

// Short labels for grid cells: first names (6 letters max), with a last
// initial or a number when two people share one. members: [{ id, name }].
export function shortNames(members) {
  const words = members.map((m) => ((m.name ?? '').trim() || '?').split(/\s+/));
  const first = words.map((w) => w[0].slice(0, 6));
  const labels = new Map();
  members.forEach((m, i) => {
    const same = first.filter((f) => f.toLowerCase() === first[i].toLowerCase()).length > 1;
    labels.set(m.id, same && words[i][1] ? `${first[i].slice(0, 4)} ${words[i][1][0].toUpperCase()}` : first[i]);
  });
  const seen = new Map();
  for (const [id, label] of labels) {
    const count = (seen.get(label.toLowerCase()) ?? 0) + 1;
    seen.set(label.toLowerCase(), count);
    if (count > 1) labels.set(id, `${label} ${count}`);
  }
  return labels;
}

// Home's Lead line: "5 open positions in Q18–Q30 · first Q18".
export function planSummary(plan, matches) {
  const scouts = new Set([...(plan.shifts ?? []), ...(plan.watches ?? [])].map((x) => x.scout_id));
  if (!scouts.size) return null;
  const left = coverage(plan, matches).filter((c) => !c.played);
  if (!left.length) return `${scouts.size} ${scouts.size === 1 ? 'scout' : 'scouts'} assigned`;
  const range = left.length > 1 ? `Q${left[0].number}–Q${left.at(-1).number}` : `Q${left[0].number}`;
  const open = left.reduce((sum, c) => sum + (c.total - c.covered), 0);
  if (!open) return `Every position covered in ${range}`;
  const first = left.find((c) => c.covered < c.total);
  return `${open} open ${open === 1 ? 'position' : 'positions'} in ${range} · first Q${first.number}`;
}
