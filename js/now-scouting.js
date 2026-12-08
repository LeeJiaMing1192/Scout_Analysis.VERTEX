// "What am I scouting?" – Home's big block and the bar that follows you
// around while a match is unfinished.
//
//   draft    – a match in progress: resume it
//   assigned – your Lead gave you Assignments: the next one (1 or 2 teams)
//   all-done – every Assignment saved
//   next     – the last match was saved: the next one (match + 1) is ready
//   none     – nothing yet: start scouting

import { h, icon } from './ui.js';
import { getDraft, getSetting, listSubmissions } from './db.js';
import { matchCode, positionLabel, allianceOf } from './submissions.js';
import { currentEventData, cachedPlan } from './events.js';
import { getMe, getWorkspace } from './workspace.js';
import { findMatch, teamAt, timeOf, matchLabel } from './schedule.js';
import { assignmentsFor, byMatch, isDone } from './assignments.js';

// My Assignments at the Current event, grouped by match. Works offline: the
// plan and schedule are copies on this phone (from the Lead's pack).
export async function myPlan() {
  const [ws, me, eventData, all] = await Promise.all([getWorkspace(), getMe(), currentEventData(), listSubmissions()]);
  const ev = ws?.currentEvent;
  if (!ev || !me?.id) return { assigned: false, total: 0, groups: [], todo: [] };
  const plan = await cachedPlan(ev.key);
  const matches = eventData?.matches ?? [];
  const mine = assignmentsFor({ scoutId: me.id, shifts: plan.shifts, watches: plan.watches, matches });
  // Only this event's matches count (Q1 Red 1 at the last event isn't this one).
  const mySubs = all.filter((s) => (!s.scoutId || s.scoutId === me.id) && s.eventId === ev.key);
  const groups = byMatch(mine).map((g) => {
    const match = findMatch(matches, g.level, g.number);
    return {
      ...g,
      code: matchLabel(match, matchCode({ level: g.level, match: g.number })),
      match,
      time: timeOf(match),
      played: Boolean(match?.played),
      saved: g.items.every((a) => isDone(a, mySubs)),
    };
  });
  // Next: the first one not saved, matches still to play first.
  const todo = [...groups.filter((g) => !g.saved && !g.played), ...groups.filter((g) => !g.saved && g.played)];
  return { assigned: mine.length > 0, total: groups.length, groups, todo };
}

export async function whatsNext() {
  const draft = await getDraft();
  if (draft) {
    const s = draft.summary ?? {};
    return {
      kind: 'draft',
      code: s.match ? matchCode(s) : null, // null until the match number is in
      team: s.team,
      position: s.position,
      alliance: s.alliance,
      points: draft.estimatedPoints ?? 0,
      started: new Date(draft.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    };
  }
  // Assignments come first: the Lead planned these.
  const plan = await myPlan();
  if (plan.todo.length) {
    const [first, ...later] = plan.todo;
    return {
      kind: 'assigned',
      items: first.items,
      code: first.code,
      time: first.time,
      match: first.match,
      level: first.level,
      number: first.number,
      team: first.items.map((a) => a.team).filter(Boolean).join(' + ') || null,
      position: first.items[0].position,
      alliance: sharedAlliance(first.items),
      later,
    };
  }
  if (plan.assigned) return { kind: 'all-done', total: plan.total };

  const [carry, eventData] = await Promise.all([getSetting('nextCarry'), currentEventData()]);
  const withSchedule = (next, level, number) => {
    const m = findMatch(eventData?.matches, level, number);
    return { ...next, level, number, team: teamAt(m, next.position), time: timeOf(m), match: m, code: matchLabel(m, next.code) };
  };
  if (carry?.match) {
    return withSchedule({
      kind: 'next',
      code: matchCode({ level: carry.level, match: carry.match }),
      position: carry.position,
      alliance: allianceOf(carry.position),
    }, carry.level, carry.match);
  }
  // No carry-over (a new phone): continue from my last saved match.
  const [me, ws] = await Promise.all([getMe(), getWorkspace()]);
  const [last] = (await listSubmissions()).filter((s) => s.submittedAt && (!s.scoutId || s.scoutId === me?.id) && (!s.workspaceId || s.workspaceId === ws?.id));
  if (last?.summary?.match) {
    return withSchedule({
      kind: 'next',
      code: matchCode({ level: last.summary.level, match: last.summary.match + 1 }),
      position: last.summary.position,
      alliance: allianceOf(last.summary.position),
    }, last.summary.level ?? 'qual', last.summary.match + 1);
  }
  return { kind: 'none' };
}

// The alliance all these Assignments share, or null if they're mixed.
export function sharedAlliance(items) {
  const sides = new Set(items.map((a) => allianceOf(a.position)));
  return sides.size === 1 ? [...sides][0] : null;
}

// The thin bar at the bottom of other screens while a match is unfinished.
export async function nowScoutingBar() {
  const next = await whatsNext();
  if (next.kind !== 'draft') return null;
  const where = [next.code, next.team, next.position && positionLabel(next.position)].filter(Boolean).join(' · ');
  return h('a', { class: 'now-bar', href: '#match', 'data-alliance': next.alliance ?? 'none',
    'aria-label': `Resume your unfinished match${where ? `, ${where}` : ''}, started ${next.started}` },
    h('span', { class: 'now-bar-text' },
      h('span', { class: 'num now-bar-where' }, where || 'Unfinished match'),
      h('span', { class: 'now-bar-label' }, `Unfinished · started ${next.started}`)),
    h('span', { class: 'now-bar-go' }, 'Resume', icon('next', 18)));
}
