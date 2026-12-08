// VEX Events (the official VEX events site) through this app's own server
// function, api/re.js, which adds the API token. The token is set once on
// Vercel (VEX_EVENTS_TOKEN). A Lead can also paste their own token in
// Settings; it stays on their phone and is sent only to api/re.js.
//
// Only needed to download an event. Scouting never waits for it.
//
// The mapping functions at the bottom are pure (tested in tests/).

import { normalizeTeam } from './submissions.js';

// Round numbers in VEX Events match data.
export const ROUND = { practice: 1, qual: 2, qf: 3, sf: 4, final: 5, r16: 6 };
const ELIM_ORDER = [ROUND.r16, ROUND.qf, ROUND.sf, ROUND.final];
const ELIM_NAME = { [ROUND.r16]: 'R16', [ROUND.qf]: 'QF', [ROUND.sf]: 'SF', [ROUND.final]: 'F' };

let tokenGetter = async () => null;
export const useToken = (fn) => { tokenGetter = fn; };

export class ReError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

// GET one VEX Events path through api/re.js. Follows every page.
export async function reGet(path, params = {}, { all = true } = {}) {
  if (!navigator.onLine) throw new ReError('This phone has no signal right now. The event downloads once it has some.', 'offline');
  const out = [];
  let page = 1;
  for (;;) {
    const qs = new URLSearchParams({ path });
    for (const [k, v] of Object.entries(params)) {
      for (const one of [].concat(v)) if (one !== undefined && one !== null && one !== '') qs.append(k, one);
    }
    if (all) { qs.set('per_page', '250'); qs.set('page', String(page)); }
    const token = await tokenGetter();
    let res;
    try {
      res = await fetch(`api/re?${qs}`, { headers: token ? { 'x-vex-events-token': token } : {} });
    } catch {
      throw new ReError('Couldn’t reach VEX Events. Check the signal and try again.', 'network');
    }
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) {
      if (body?.error === 'no-token') throw new ReError('VEX Events needs an API token. Add one in Settings (or ask whoever runs this app to set VEX_EVENTS_TOKEN on Vercel). You can also enter the event yourself.', 'no-token');
      if (res.status === 401 || res.status === 403) throw new ReError('VEX Events didn’t accept the API token. Check it in Settings.', 'token');
      if (res.status === 404 && !body) throw new ReError('This copy of the app has no VEX Events connection (api/re). Enter the event yourself instead.', 'no-proxy');
      if (res.status === 429) throw new ReError('VEX Events says too many requests. Wait a minute, then try again.', 'rate');
      throw new ReError(body?.message ?? `VEX Events error ${res.status}.`, 'http');
    }
    if (!all) return body;
    out.push(...(body?.data ?? []));
    const meta = body?.meta;
    if (!meta || meta.current_page >= meta.last_page || page >= 20) break;
    page += 1;
  }
  return out;
}

// "RE-V5RC-26-1234" or "VE-V5-26-65839" from an event code or an
// events.vex.com link.
export function skuFrom(text) {
  const m = String(text ?? '').toUpperCase().match(/(?:RE|VE)-[A-Z0-9]+-\d{2}-\d{3,7}/);
  return m ? m[0] : null;
}

// ---------- finding events ----------

// The current season for a program (the newest active one).
export async function currentSeason(programId) {
  const seasons = await reGet('/seasons', { 'program[]': programId, active: 'true' });
  return seasons.sort((a, b) => (b.years_start ?? 0) - (a.years_start ?? 0))[0] ?? null;
}

// A team's events this season (newest first).
export async function teamEvents(teamNumber, programId) {
  const teams = await reGet('/teams', { 'number[]': teamNumber, 'program[]': programId });
  const team = teams.find((t) => normalizeTeam(t.number) === normalizeTeam(teamNumber)) ?? teams[0];
  if (!team) throw new ReError(`VEX Events has no ${teamNumber} in this program.`, 'not-found');
  const season = await currentSeason(programId);
  const events = await reGet(`/teams/${team.id}/events`, season ? { 'season[]': season.id } : {});
  return events.map(eventSummary).sort((a, b) => String(b.start).localeCompare(String(a.start)));
}

// Events this season whose name, city or code match the words typed:
// coming up first, then past ones. → { events, total }
// (VEX Events can't search by name; api/re.js does it, see there.)
export async function searchEvents(q, programId) {
  const body = await reGet('/events/search', { q, program: programId }, { all: false });
  return { events: (body?.data ?? []).map(eventSummary), total: body?.meta?.total ?? 0 };
}

export async function eventBySku(sku) {
  const events = await reGet('/events', { 'sku[]': sku });
  if (!events.length) throw new ReError(`VEX Events has no event ${sku}.`, 'not-found');
  return eventSummary(events[0]);
}

// Everything the phone keeps about one event (one division).
export async function downloadEvent(summary, divisionId = null) {
  const division = divisionId ?? summary.divisions?.[0]?.id ?? 1;
  const [teams, matches, rankings] = await Promise.all([
    reGet(`/events/${summary.id}/teams`),
    reGet(`/events/${summary.id}/divisions/${division}/matches`),
    reGet(`/events/${summary.id}/divisions/${division}/rankings`).catch(() => []),
  ]);
  return buildEventData(summary, teams, matches, rankings, division);
}

// ---------- mapping VEX Events JSON to the phone's shapes (pure) ----------

export function eventSummary(e) {
  const loc = e.location ?? {};
  return {
    key: `re-${e.id}`,
    id: e.id,
    sku: e.sku,
    name: e.name,
    start: e.start ?? null,
    end: e.end ?? null,
    city: [loc.city, loc.region].filter(Boolean).join(', ') || null,
    venue: loc.venue ?? null,
    divisions: (e.divisions ?? []).map((d) => ({ id: d.id, name: d.name })),
    level: e.level ?? null,
    source: 'robotevents',
  };
}

export function buildEventData(summary, reTeams, reMatches, reRankings = [], divisionId = null) {
  const matches = mapMatches(reMatches);
  // A multi-division event: only this division's teams (when the schedule says).
  const inMatches = new Set(matches.flatMap((m) => [...m.red, ...m.blue]));
  const teams = reTeams.map((t) => ({
    number: normalizeTeam(t.number),
    name: t.team_name ?? null,
    org: t.organization ?? null,
  })).filter((t) => t.number && (!inMatches.size || inMatches.has(t.number)));
  const division = summary.divisions?.find((d) => d.id === divisionId) ?? null;
  return {
    event: { ...summary, key: division && summary.divisions.length > 1 ? `${summary.key}-d${division.id}` : summary.key, division },
    teams,
    matches,
    rankings: mapRankings(reRankings),
    savedAt: new Date().toISOString(),
  };
}

export function mapMatches(reMatches) {
  const quals = [];
  const elims = [];
  for (const m of reMatches ?? []) {
    if (m.round === ROUND.practice) continue;
    const side = (color) => m.alliances?.find((a) => a.color === color);
    const teamsOf = (color) => (side(color)?.teams ?? []).map((t) => normalizeTeam(t.team?.name ?? t.team?.code)).filter(Boolean);
    const scored = Boolean(m.scored) || ((side('red')?.score ?? 0) + (side('blue')?.score ?? 0) > 0 && Boolean(m.started));
    const base = {
      round: m.round, instance: m.instance, matchnum: m.matchnum,
      scheduled_at: m.scheduled ?? m.started ?? null,
      field: m.field ?? null,
      red: teamsOf('red'),
      blue: teamsOf('blue'),
      red_score: scored ? side('red')?.score ?? null : null,
      blue_score: scored ? side('blue')?.score ?? null : null,
      played: scored,
    };
    if (m.round === ROUND.qual) quals.push({ ...base, level: 'qual', number: m.matchnum, label: `Q${m.matchnum}` });
    else elims.push(base);
  }
  quals.sort((a, b) => a.number - b.number);
  // Eliminations in play order: R16, QF, SF, F; then bracket position; then game.
  const order = (r) => { const i = ELIM_ORDER.indexOf(r); return i < 0 ? 99 : i; };
  elims.sort((a, b) => order(a.round) - order(b.round) || a.instance - b.instance || a.matchnum - b.matchnum);
  const games = (e) => elims.filter((x) => x.round === e.round && x.instance === e.instance).length;
  elims.forEach((e, i) => {
    const name = ELIM_NAME[e.round] ?? `R${e.round}`;
    e.level = 'elim';
    e.number = i + 1;
    e.label = games(e) > 1 ? `${name} ${e.instance}-${e.matchnum}` : `${name} ${e.instance}`;
  });
  return [...quals, ...elims];
}

export function mapRankings(reRankings) {
  return (reRankings ?? []).map((r) => ({
    team: normalizeTeam(r.team?.name),
    rank: r.rank ?? null,
    wins: r.wins ?? 0, losses: r.losses ?? 0, ties: r.ties ?? 0,
    wp: r.wp ?? null, ap: r.ap ?? null, sp: r.sp ?? null,
    avgPoints: r.average_points ?? null, highScore: r.high_score ?? null,
  })).filter((r) => r.team);
}
