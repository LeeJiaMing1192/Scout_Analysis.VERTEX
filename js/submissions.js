// A Submission: one Scout's record of what one team did in one match.
// Pure functions only (no DOM, no storage), so they're easy to test.
//
// {
//   id, workspaceId, scoutId, configId, configVersion, event, eventId,
//   values: { "auto.allianceHalves": 3, ... },
//   summary: { scout, level, match, team, position, alliance, noShow? },
//   estimatedPoints, createdAt, updatedAt,
//   submittedAt  – set when the Scout taps Save (null = still a Draft)
//   deletedAt    – deleted (kept so the delete can travel to other phones)
//   handedAt     – the updatedAt that was last handed to the Lead
//   receivedAt   – when this phone got it from another phone (QR/file)
// }

import { estimatePoints } from './scoring.js';
import { findRole } from './config.js';

// VEX team numbers: digits and a letter ("1234A"), or letters for VEX U
// ("BLRS"). Upper case, no spaces.
export function normalizeTeam(value) {
  const t = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
  return t || null;
}

// "99A" before "1234A" before "1234B" (numbers compared as numbers).
export const compareTeams = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

// A new, empty Submission. carry: what we already know (scout, event, and
// for "next match": level, match number, position, team).
export function newSubmission(config, carry = {}, now = new Date(), id = crypto.randomUUID()) {
  const { scout, event, level = 'qual', match, position, team } = carry;
  const values = {};
  const set = (role, value) => {
    const found = findRole(config, role);
    if (found && value !== undefined && value !== null && value !== '') values[found.key] = value;
  };
  set('scoutName', scout);
  set('matchLevel', level);
  set('matchNumber', match);
  set('alliancePosition', position);
  set('teamNumber', normalizeTeam(team));
  const submission = {
    // Made on the phone, so matches made offline on different phones can
    // never get the same id when they meet.
    id,
    configId: config.id,
    configVersion: config.version,
    event: event ?? '',
    values,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    submittedAt: null,
    handedAt: null,
  };
  return refresh(config, submission, now);
}

// Recompute what is derived from the values: estimated points and a summary
// (so lists don't need the config).
export function refresh(config, submission, now = new Date()) {
  const get = (role) => {
    const found = findRole(config, role);
    return found ? submission.values[found.key] ?? null : null;
  };
  const position = get('alliancePosition');
  submission.summary = {
    scout: get('scoutName'),
    level: get('matchLevel'),
    match: get('matchNumber'),
    team: normalizeTeam(get('teamNumber')),
    position,
    alliance: allianceOf(position),
    ...(get('noShow') === true ? { noShow: true } : {}),
  };
  submission.estimatedPoints = estimatePoints(config, submission.values);
  submission.updatedAt = now.toISOString();
  return submission;
}

// Has this phone got a version the Lead hasn't been handed yet?
// (Drafts never travel.)
export function needsHandover(sub) {
  if (!sub.submittedAt) return false;
  return !sub.handedAt || sub.updatedAt > sub.handedAt;
}

// Fields marked "required" that are still empty: [{ section, field }].
export function missingRequired(config, submission) {
  const missing = [];
  for (const section of config.sections) {
    for (const field of section.fields) {
      const value = submission.values[`${section.id}.${field.id}`];
      if (field.required && (value === undefined || value === null || value === '')) missing.push({ section, field });
    }
  }
  return missing;
}

// Next match: same scout, event, level and position; match number + 1.
export function nextMatchCarry(submission) {
  const { scout, level, match, position } = submission.summary;
  return {
    scout,
    event: submission.event,
    level: level ?? 'qual',
    position,
    match: Number.isFinite(match) ? match + 1 : undefined,
  };
}

// ---------- alliance positions: "red1" means Red 1 ----------

export function alliancePositions(config) {
  const { colors, robotsPerAlliance } = config.alliance;
  return colors.flatMap((color) => Array.from({ length: robotsPerAlliance }, (_, i) => `${color}${i + 1}`));
}

export const allianceOf = (position) => (position ? String(position).replace(/\d+$/, '') : null);

export function positionLabel(position) {
  if (!position) return '';
  const color = allianceOf(position);
  const number = position.slice(color.length);
  return `${color[0].toUpperCase()}${color.slice(1)}${number ? ` ${number}` : ''}`;
}

// ---------- how a Submission is described ----------

// "Q18", "E3" (elimination 3), "Q—" when not filled in yet.
export function matchCode(summary) {
  const prefix = summary?.level === 'elim' ? 'E' : 'Q';
  return `${prefix}${summary?.match ?? '—'}`;
}

// Where this match's data is.
export function handStatus(sub, { lead = false } = {}) {
  if (!sub.submittedAt) return { state: 'draft', text: 'Not saved yet' };
  if (sub.receivedAt) return { state: 'sent', text: 'Received from another phone' };
  if (lead) return { state: 'sent', text: 'On the Lead’s phone' };
  if (needsHandover(sub)) return { state: 'local', text: 'On this phone · not handed over yet' };
  return { state: 'sent', text: 'Handed to your Lead' };
}
