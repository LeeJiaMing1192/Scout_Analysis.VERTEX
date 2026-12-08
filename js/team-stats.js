// Numbers about each team, worked out on the phone from the matches it has.
// Pure functions (tested). Nothing here decides anything: it counts and
// averages so the Lead can read the data and decide.

import { pointsBySection, estimatePoints, fieldKey } from './scoring.js';
import { compareTeams } from './submissions.js';
import { QUADRANTS } from './config.js';

// The matches that count for an event: saved, not deleted, this event.
export function forEvent(subs, { eventId }) {
  return subs.filter((s) => s.submittedAt && !s.deletedAt && s.eventId === eventId);
}

// Matches saved before the Lead picked an event (they can't be counted).
export const unlinked = (subs) => subs.filter((s) => s.submittedAt && !s.deletedAt && !s.eventId).length;

// The periods that score points (Auto, Driver, End for Override).
export const scoringSections = (config) => config.sections.filter((s) => s.fields.some((f) => f.points));

const isNoShow = (config, sub) => config.sections.some((s) => s.fields.some((f) =>
  f.role === 'noShow' && sub.values?.[fieldKey(s.id, f.id)] === true));

const average = (nums) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);

// A config's extra Teams-table column for one match: the sum of its fields
// ("Yellow pins" = Auto + Driver), or null when the scout typed none of them.
function columnValue(col, sub) {
  const typed = col.fields.map((k) => sub.values?.[k]).filter((v) => typeof v === 'number');
  return typed.length ? typed.reduce((a, b) => a + b, 0) : null;
}

// Matches grouped by which match they're for ("qual:18").
function byMatchKey(subs) {
  const groups = new Map();
  for (const s of subs) {
    const k = s.summary?.match ? `${s.summary?.level ?? 'qual'}:${s.summary.match}` : s.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  return [...groups.values()];
}

// One row per team: every team at the event (so unscouted ones show) plus
// any other team someone scouted.
//   scouted – different matches it was scouted in (two scouts on one = 1)
//   matches – of those, matches it played (not a no-show)
//   avg / bySection – estimated points per match
// Two scouts on one match: their numbers are averaged first, so each match
// counts once. No-shows are left out of averages and counted on their own.
export function teamRows(config, subs, teams = []) {
  const names = new Map(teams.map((t) => [t.number, t.name ?? null]));
  const numbers = new Set([...names.keys(), ...subs.map((s) => s.summary?.team).filter(Boolean)]);
  const sections = scoringSections(config);
  return [...numbers].map((team) => {
    const mine = subs.filter((s) => s.summary?.team === team);
    const played = mine.filter((s) => !isNoShow(config, s));
    const perMatch = byMatchKey(played).map((group) => {
      const parts = group.map((s) => pointsBySection(config, s.values ?? {}));
      return {
        total: average(group.map((s) => estimatePoints(config, s.values ?? {}))),
        bySection: Object.fromEntries(sections.map((sec) => [sec.id, average(parts.map((p) => p[sec.id]))])),
        extra: Object.fromEntries((config.teamColumns ?? []).map((col) => [col.key,
          average(group.map((s) => columnValue(col, s)).filter((v) => v != null))])),
      };
    });
    // Extra columns average only the matches where a scout typed them.
    const extraOf = (key) => perMatch.map((m) => m.extra[key]).filter((v) => v != null);
    return {
      team,
      name: names.get(team) ?? null,
      scouted: byMatchKey(mine).length,
      submissions: mine.length,
      matches: perMatch.length,
      noShows: mine.length - played.length,
      avg: average(perMatch.map((m) => m.total)),
      best: perMatch.length ? Math.max(...perMatch.map((m) => m.total)) : null,
      bySection: Object.fromEntries(sections.map((sec) => [sec.id, average(perMatch.map((m) => m.bySection[sec.id]))])),
      // { yellow: 1.5 } and how many matches that's from: { yellow: 2 }
      extra: Object.fromEntries((config.teamColumns ?? []).map((col) => [col.key, average(extraOf(col.key))])),
      extraMatches: Object.fromEntries((config.teamColumns ?? []).map((col) => [col.key, extraOf(col.key).length])),
    };
  });
}

// Sort the Teams table. key: 'avg' | 'team' | 'scouted' | 'rank' | a section id
// | a config team column ("yellow").
// Teams with nothing to sort by go last.
export function sortRows(rows, key = 'avg', dir = key === 'team' || key === 'rank' ? 'asc' : 'desc', ranks = new Map()) {
  const value = (r) => (key === 'team' ? r.team : key === 'scouted' ? r.scouted : key === 'avg' ? r.avg
    : key === 'rank' ? ranks.get(r.team)?.rank ?? null : key in (r.extra ?? {}) ? r.extra[key] : r.bySection[key]);
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (key === 'team') return compareTeams(va, vb) * sign;
    if (va == null && vb == null) return compareTeams(a.team, b.team);
    if (va == null) return 1;
    if (vb == null) return -1;
    return (va - vb) * sign || compareTeams(a.team, b.team);
  });
}

// 23.5 → "23.5", 23 → "23", null → "—"
export function formatAvg(n) {
  if (n == null) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

// Every field, summed up over one team's matches, in the config's order:
//   average – counters ("Cups placed: 2.3 a match")
//   yes     – Yes/No ("Midfield: 4 of 5")
//   choices – pick-one and ratings ("Driver skill: Good 3, Great 1")
//   texts   – notes, each with its match
// Fields that only describe the match (scout, match, team…) are skipped.
export function fieldSummary(config, all) {
  const out = [];
  const played = all.filter((s) => !isNoShow(config, s));
  for (const section of config.sections) {
    for (const field of section.fields) {
      if (field.role && field.role !== 'noShow') continue;
      const subs = field.role === 'noShow' ? all : played;
      const key = fieldKey(section.id, field.id);
      const answered = subs.filter((s) => s.values?.[key] !== undefined && s.values?.[key] !== null && s.values?.[key] !== '');
      const base = { section: section.label, label: field.label, answered: answered.length, of: subs.length };
      if (field.type === 'counter' || field.type === 'number') {
        out.push({ ...base, kind: 'average',
          value: average(byMatchKey(answered).map((g) => average(g.map((s) => Number(s.values[key]) || 0)))) });
      } else if (field.type === 'toggle') {
        // A Yes/No left alone means No, so it counts out of every match.
        out.push({ ...base, kind: 'yes', answered: subs.length, yes: answered.filter((s) => s.values[key] === true).length });
      } else if (field.type === 'choice' || field.type === 'rating' || field.type === 'quadrant') {
        const options = field.type === 'quadrant' ? QUADRANTS : field.type === 'rating'
          ? Array.from({ length: field.max - field.min + 1 }, (_, i) => ({ value: field.min + i, label: field.labels?.[i] ?? String(field.min + i) }))
          : field.options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
        out.push({ ...base, kind: 'choices',
          counts: options.map((o) => ({ label: o.label, count: answered.filter((s) => s.values[key] === o.value).length })).filter((c) => c.count) });
      } else if (field.type === 'notes' || field.type === 'text') {
        out.push({ ...base, kind: 'texts', texts: answered.map((s) => ({ text: String(s.values[key]), sub: s })) });
      }
    }
  }
  return out;
}
