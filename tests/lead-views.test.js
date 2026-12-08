import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config, sub } from './helpers.js';
import { teamRows, sortRows, fieldSummary, forEvent, formatAvg } from '../js/team-stats.js';
import { assignmentsFor, coverage, coverageGrid, shortNames, isDone } from '../js/assignments.js';
import { dataChecks, disagreements, impossible, openChecks, checkKey } from '../js/data-checks.js';
import { alliancePositions } from '../js/submissions.js';

const matches = [
  { level: 'qual', number: 1, label: 'Q1', red: ['1A', '2B'], blue: ['3C', '4D'], red_score: 30, blue_score: 10, played: true },
  { level: 'qual', number: 2, label: 'Q2', red: ['3C', '1A'], blue: ['5E', '6F'], played: false },
  { level: 'qual', number: 3, label: 'Q3', red: ['5E', '6F'], blue: ['2B', '4D'], played: false },
];

test('team averages count a match once, even with two scouts', () => {
  const subs = [
    sub({ team: '1A', match: 1, values: { 'auto.colourPins': 2 } }),
    sub({ team: '1A', match: 1, scout: 'Ben', scoutId: 'scout-b', values: { 'auto.colourPins': 4 } }),
    sub({ team: '1A', match: 2, position: 'red2', values: { 'driver.colourPins': 2 } }),
    sub({ team: '2B', match: 1, position: 'red2', values: { 'pre.noShow': true } }),
  ];
  const rows = teamRows(config, subs, [{ number: '1A', name: 'One' }, { number: '9Z', name: null }]);
  const one = rows.find((r) => r.team === '1A');
  assert.equal(one.scouted, 2);
  assert.equal(one.avg, (15 + 10) / 2);
  assert.equal(rows.find((r) => r.team === '2B').noShows, 1);
  assert.equal(rows.find((r) => r.team === '9Z').scouted, 0);
  assert.deepEqual(sortRows(rows, 'avg').map((r) => r.team)[0], '1A');
  assert.deepEqual(sortRows(rows, 'team').map((r) => r.team), ['1A', '2B', '9Z']);
  const ranks = new Map([['9Z', { rank: 1 }], ['1A', { rank: 2 }]]);
  assert.deepEqual(sortRows(rows, 'rank', 'asc', ranks).map((r) => r.team), ['9Z', '1A', '2B']);
  assert.equal(formatAvg(12.5), '12.5');
  assert.equal(forEvent([...subs, { ...subs[0], id: 'x', eventId: 'other' }], { eventId: 're-1' }).length, 4);
});

test('the Yellow column: yellow pins a match, Auto and Driver added, untyped matches left out', () => {
  const subs = [
    sub({ team: '1A', match: 1, values: { 'auto.yellowPins': 1, 'driver.yellowPins': 2 } }),
    sub({ team: '1A', match: 1, scout: 'Ben', scoutId: 'scout-b', values: { 'driver.yellowPins': 1 } }),
    sub({ team: '1A', match: 2, position: 'red2', values: { 'driver.yellowPins': 0 } }),
    sub({ team: '1A', match: 3, values: { 'auto.colourPins': 3 } }),
    sub({ team: '2B', match: 1, position: 'red2', values: { 'driver.yellowPins': 4 } }),
  ];
  const rows = teamRows(config, subs, []);
  const one = rows.find((r) => r.team === '1A');
  // Match 1: scouts said 3 and 1 → 2. Match 2: 0. Match 3: not typed, left out.
  assert.equal(one.extra.yellow, (2 + 0) / 2);
  assert.equal(one.extraMatches.yellow, 2);
  assert.deepEqual(sortRows(rows, 'yellow').map((r) => r.team), ['2B', '1A']);
  const yellow = fieldSummary(config, subs).filter((x) => x.label === 'Yellow pins');
  assert.deepEqual(yellow.map((x) => x.section), ['Auto', 'Driver']);
});

test('starting triangles are summed up by name', () => {
  const subs = [sub({ team: '1A', match: 1, values: { 'pre.start': 'left' } }), sub({ team: '1A', match: 2, values: { 'pre.start': 'left' } }),
    sub({ team: '1A', match: 3, values: { 'pre.start': 'bottom' } })];
  const start = fieldSummary(config, subs).find((x) => x.label === 'Starting position');
  assert.deepEqual(start.counts, [{ label: 'Left', count: 2 }, { label: 'Bottom', count: 1 }]);
});

test('assignments follow the schedule', () => {
  const plan = { shifts: [{ id: 's1', scout_id: 'a', position: 'red1', from_match: 1, to_match: 3 }], watches: [{ id: 'w1', scout_id: 'b', team: '2B' }] };
  const a = assignmentsFor({ scoutId: 'a', ...plan, matches });
  assert.deepEqual(a.map((x) => x.team), ['1A', '3C', '5E']);
  const b = assignmentsFor({ scoutId: 'b', ...plan, matches });
  assert.deepEqual(b.map((x) => `${x.number}${x.position}`), ['1red2', '3blue1']);
  assert.ok(isDone(a[0], [sub({ team: '1A', match: 1 })]));
  assert.equal(coverage(plan, matches)[0].covered, 2);
  const grid = coverageGrid(plan, matches, alliancePositions(config));
  assert.deepEqual(grid.map((r) => r.number), [2, 3]);
  assert.deepEqual(grid[1].scouts.blue1, ['b']);
  const names = shortNames([{ id: '1', name: 'Sam Kim' }, { id: '2', name: 'Sam Lee' }, { id: '3', name: 'Ana' }]);
  assert.deepEqual([...names.values()], ['Sam K', 'Sam L', 'Ana']);
});

test('data checks flag disagreements and impossible entries', () => {
  const subs = [
    sub({ team: '1A', match: 1, values: { 'auto.colourPins': 0 } }),
    sub({ team: '1A', match: 1, scout: 'Ben', scoutId: 'b', values: { 'auto.colourPins': 6 } }),
    sub({ team: '7G', match: 2, position: 'blue1' }),
    sub({ team: '3C', match: 2, position: 'blue1' }),
  ];
  assert.equal(disagreements(config, subs).length, 1);
  const odd = impossible(config, subs, { teams: ['1A', '2B', '3C', '4D', '5E', '6F'].map((number) => ({ number })), matches });
  assert.ok(odd.some((c) => /7G isn’t at this event/.test(c.title)));
  assert.ok(odd.some((c) => /3C was Red 1, not Blue 1/.test(c.title)));
  const all = dataChecks(config, subs, { teams: [], matches });
  const byId = new Map(subs.map((s) => [s.id, s]));
  assert.equal(openChecks(all, [checkKey(all[0], byId)], byId).length, all.length - 1);
});
