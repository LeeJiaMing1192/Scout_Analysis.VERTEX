// Data checks: flags for the Lead when matches look wrong. Pure (tested).
// A check never changes data: it says what looks off and which matches to
// open, and the Lead decides.
//
//   disagree   – two scouts on the same team and match don't agree
//   score      – an alliance's scouted points are far from its real score
//   impossible – a value that can't be right (team not at the event, not
//                in that match, a match that isn't in the schedule…)

import { estimatePoints, pointsBySection, fieldKey } from './scoring.js';
import { positionOf, teamAt } from './schedule.js';
import { positionLabel, matchCode } from './submissions.js';

// How picky: a group setting (checkSensitivity).
//   points – how far apart two scouts' estimates may be for one robot
//   score  – how far an alliance total may be from the real score: the
//            larger of a number of points and a share of the score
export const SENSITIVITY = {
  relaxed: { points: 20, score: { points: 35, share: 0.5 } },
  normal: { points: 12, score: { points: 25, share: 0.35 } },
  strict: { points: 6, score: { points: 15, share: 0.2 } },
};

const keyOfRole = (config, role) => {
  for (const s of config.sections) for (const f of s.fields) if (f.role === role) return fieldKey(s.id, f.id);
  return null;
};
const levelOf = (s) => s.summary?.level ?? 'qual';
const scoutOf = (s) => s.summary?.scout ?? 'A scout';

export function dataChecks(config, subs, event = {}, sensitivity = 'normal') {
  const limits = SENSITIVITY[sensitivity] ?? SENSITIVITY.normal;
  const out = [...disagreements(config, subs, limits), ...scoreGaps(config, subs, event.matches ?? [], limits),
    ...impossible(config, subs, event)];
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'qual' ? -1 : 1) || (a.number ?? 0) - (b.number ?? 0));
}

export function disagreements(config, subs, limits = SENSITIVITY.normal) {
  const groups = new Map();
  for (const s of subs) {
    if (!s.summary?.team || !s.summary?.match) continue;
    const k = `${levelOf(s)}:${s.summary.match}:${s.summary.team}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const noShow = keyOfRole(config, 'noShow');
  const scoringToggles = config.sections.flatMap((sec) => sec.fields
    .filter((f) => f.type === 'toggle' && f.points).map((f) => ({ key: fieldKey(sec.id, f.id), label: f.label })));
  const out = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [first] = group;
    const reasons = [];
    const rows = []; // the same differences as a table: one column per scout
    const shows = group.map((s) => s.values?.[noShow] === true);
    if (noShow && shows.some(Boolean) && !shows.every(Boolean)) {
      reasons.push(`${group.filter((_, i) => shows[i]).map(scoutOf).join(' and ')} said it didn’t show up`);
      rows.push({ label: 'Showed up', values: shows.map((x) => (x ? 'no' : 'yes')) });
    } else {
      const pts = group.map((s) => estimatePoints(config, s.values ?? {}));
      if (Math.max(...pts) - Math.min(...pts) > limits.points) {
        reasons.push(`${group.map((s, i) => `${scoutOf(s)} ${pts[i]}`).join(', ')} est. pts`);
        rows.push({ label: 'est. pts', values: pts, total: true });
        const parts = group.map((s) => pointsBySection(config, s.values ?? {}));
        for (const sec of config.sections.filter((x) => x.fields.some((f) => f.points))) {
          const p = parts.map((x) => x[sec.id]);
          if (Math.max(...p) !== Math.min(...p)) {
            reasons.push(`${sec.label}: ${group.map((s, i) => `${scoutOf(s)} ${p[i]}`).join(', ')}`);
            rows.push({ label: sec.label, values: p });
          }
        }
      }
      for (const t of scoringToggles) {
        const answers = group.map((s) => s.values?.[t.key] === true);
        if (answers.some(Boolean) && !answers.every(Boolean)) {
          reasons.push(`${t.label}: ${group.map((s, i) => `${scoutOf(s)} ${answers[i] ? 'yes' : 'no'}`).join(', ')}`);
          rows.push({ label: t.label, values: answers.map((x) => (x ? 'yes' : 'no')) });
        }
      }
    }
    if (!reasons.length) continue;
    out.push({
      kind: 'disagree', level: levelOf(first), number: first.summary.match, team: first.summary.team,
      title: `${matchCode(first.summary)} · ${first.summary.team}: scouts disagree`,
      text: `${reasons.join('. ')}.`,
      scouts: group.map(scoutOf), rows, subs: group.map((s) => s.id),
    });
  }
  return out;
}

// When every robot of an alliance was scouted: do their estimates add up
// anywhere near the real score? (Alliance-wide points like the Autonomous
// Bonus and Midfield-owned yellow halves make some gap normal.)
export function scoreGaps(config, subs, matches, limits = SENSITIVITY.normal) {
  const out = [];
  for (const m of matches) {
    const seen = fieldScores(config, subs, m.level, m.number);
    for (const side of ['red', 'blue']) {
      const teams = m[side] ?? [];
      const here = subs.filter((s) => teams.includes(s.summary?.team) && levelOf(s) === m.level && s.summary?.match === m.number);
      let official = m.played ? m[`${side}_score`] ?? null : null;
      const fromField = official == null;
      if (fromField) official = seen?.[side] ?? null;
      if (official == null) continue;
      const perTeam = teams.map((team) => {
        const mine = here.filter((s) => s.summary?.team === team);
        return mine.length ? mine.reduce((sum, s) => sum + estimatePoints(config, s.values ?? {}), 0) / mine.length : null;
      });
      if (!teams.length || perTeam.some((p) => p == null)) continue;
      const scouted = Math.round(perTeam.reduce((a, b) => a + b, 0));
      const allowed = Math.max(limits.score.points, Math.round(official * limits.score.share));
      if (Math.abs(scouted - official) <= allowed) continue;
      const code = matchCode({ level: m.level, match: m.number });
      out.push({
        kind: 'score', level: m.level, number: m.number, alliance: side, teams,
        title: `${code} · ${side === 'red' ? 'Red' : 'Blue'}: ${scouted} scouted, ${official} ${fromField ? 'on the field screen' : 'official'}`,
        text: `Your scouts’ estimates for ${teams.join(' and ')} add up to ${scouted}; the ${fromField
          ? 'final score your scouts read off the field screen' : 'official score'} was ${official}. `
          + 'Alliance points (like the Autonomous Bonus) aren’t in a robot’s estimate, so some gap is normal. This one is big: a tap may be missing or extra.',
        subs: here.map((s) => s.id),
      });
    }
  }
  return out;
}

// The final scores scouts typed for a match: { red, blue } (the middle one
// if they differ), or null when nobody typed both.
export function fieldScores(config, subs, level, number) {
  const inMatch = subs.filter((s) => levelOf(s) === (level ?? 'qual') && s.summary?.match === number);
  const middle = (key) => {
    const seen = inMatch.map((s) => s.values?.[key]).filter((v) => typeof v === 'number').sort((a, b) => a - b);
    return seen.length ? seen[Math.floor((seen.length - 1) / 2)] : null;
  };
  const [red, blue] = ['redScore', 'blueScore'].map((r) => keyOfRole(config, r)).map((k) => (k ? middle(k) : null));
  return red == null || blue == null ? null : { red, blue };
}

export function impossible(config, subs, { teams = [], matches = [] } = {}) {
  const out = [];
  const atEvent = new Set(teams.map((t) => t.number));
  const lastQual = Math.max(0, ...matches.filter((m) => m.level === 'qual').map((m) => m.number));
  for (const s of subs) {
    const { team, match, position } = s.summary ?? {};
    const level = levelOf(s);
    const code = matchCode(s.summary ?? {});
    const flag = (title, text) => out.push({ kind: 'impossible', level, number: match, team, title, text, subs: [s.id] });
    if (team && atEvent.size && !atEvent.has(team)) {
      flag(`${code} · ${team} isn’t at this event`, `${scoutOf(s)} entered team ${team}, which isn’t on the event’s team list. Probably a typo.`);
      continue;
    }
    const m = match ? matches.find((x) => x.level === level && x.number === match) : null;
    if (level === 'qual' && match && lastQual && !m) {
      flag(`${code} isn’t in the schedule`, `Qualifications end at Q${lastQual}. Check the match number.`);
      continue;
    }
    if (m && team) {
      const actual = positionOf(m, team);
      const scheduled = position ? teamAt(m, position) : null;
      if (!actual) {
        flag(`${code} · ${team} isn’t in this match`,
          `${scoutOf(s)} entered ${team}${scheduled ? `, but the schedule has ${scheduled} at ${positionLabel(position)}` : ''}. Check the match or team.`);
        continue;
      }
      if (position && actual !== position) {
        flag(`${code} · ${team} was ${positionLabel(actual)}, not ${positionLabel(position)}`,
          `${scoutOf(s)} marked ${positionLabel(position)}. The team is right; the position is probably a mis-tap.`);
      }
    }
    for (const sec of config.sections) {
      for (const f of sec.fields) {
        const v = s.values?.[fieldKey(sec.id, f.id)];
        if (typeof v !== 'number' || f.role) continue;
        if ((f.max != null && v > f.max) || (f.min != null && v < f.min) || v < 0) {
          flag(`${code} · ${team ?? ''}: ${f.label} ${v}`, `${f.label} can’t be ${v} in ${sec.label}${f.max != null ? ` (the most is ${f.max})` : ''}.`);
        }
      }
    }
  }
  return out;
}

export const checksFor = (checks, team) => checks.filter((c) => c.team === team || (c.kind === 'score' && c.teams.includes(team)));

// "Looks right" is remembered by what a check is about AND when its matches
// last changed, so editing one brings the check back.
export function checkKey(check, byId) {
  const stamps = [...check.subs].sort().map((id) => `${id}@${byId.get(id)?.updatedAt ?? ''}`);
  return `${check.kind}|${check.alliance ?? ''}|${check.number ?? ''}|${stamps.join(',')}`;
}

export const openChecks = (checks, okKeys = [], byId = new Map()) => {
  const ok = new Set(okKeys);
  return checks.filter((c) => !ok.has(checkKey(c, byId)));
};
