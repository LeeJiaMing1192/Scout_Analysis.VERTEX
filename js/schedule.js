// Reading an event's schedule. Pure functions (tested in tests/).
//
// A match on the phone looks like:
//   { level: 'qual' | 'elim', number, label: 'Q12' | 'QF 2' | 'F 1-2',
//     scheduled_at, field, red: ['1234A', '5678B'], blue: [...],
//     red_score, blue_score, played }
// Elimination matches are numbered in play order (E1, E2…) so they can be
// typed like quals; label is the name on the field screen ("QF 2").

import { allianceOf } from './submissions.js';

// The match with this level and number.
export function findMatch(matches, level, number) {
  const n = Number(number);
  return (matches ?? []).find((m) => m.level === (level ?? 'qual') && m.number === n) ?? null;
}

// "red2" → the team in Red 2 for this match, or null.
export function teamAt(match, position) {
  if (!match || !position) return null;
  const side = allianceOf(position);
  const index = Number(position.slice(side.length)) - 1;
  return match[side]?.[index] ?? null;
}

// Where a team plays in a match: "blue1", or null.
export function positionOf(match, team) {
  for (const side of ['red', 'blue']) {
    const i = (match?.[side] ?? []).indexOf(team);
    if (i >= 0) return `${side}${i + 1}`;
  }
  return null;
}

// "10:42 AM", in the phone's own time zone (the event's, when you're at it).
export function timeOf(match) {
  if (!match?.scheduled_at) return null;
  const d = new Date(match.scheduled_at);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
}

// Is this team on the event's team list? (Unknown list: don't complain.)
export function isAtEvent(teams, team) {
  if (!teams?.length || !team) return true;
  return teams.some((t) => t.number === team);
}

// What the field screen calls it: "Q12", or "QF 2" for an elimination.
export function matchLabel(match, fallback) {
  return match?.label ?? fallback;
}

// The next qualification match not played yet.
export const nextQual = (matches) => (matches ?? []).filter((m) => m.level === 'qual').find((m) => !m.played) ?? null;

// Sorted the way they're played: quals, then eliminations.
export const byPlayOrder = (a, b) => (a.level === b.level ? 0 : a.level === 'qual' ? -1 : 1) || a.number - b.number;
