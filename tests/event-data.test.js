import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTeams, parseMatchLine, parseSchedule, buildManualEvent } from '../js/manual-event.js';
import { mapMatches, mapRankings, buildEventData, eventSummary, skuFrom, ROUND } from '../js/robotevents.js';
import { findMatch, positionOf, teamAt, nextQual } from '../js/schedule.js';

test('teams typed in by hand', () => {
  assert.deepEqual(parseTeams('Team list\n1234A  Robo Knights\n5678b\n50922S Vertex').map((t) => t.number), ['1234A', '5678B', '50922S']);
  assert.equal(parseTeams('1234A  Robo Knights')[0].name, 'Robo Knights');
});

test('schedule lines in several shapes', () => {
  assert.deepEqual(parseMatchLine('Q1 1234A 5678B 9012C 3456D').teams, ['1234A', '5678B', '9012C', '3456D']);
  assert.equal(parseMatchLine('2, 1A, 2B, 3C, 4D').number, 2);
  assert.equal(parseMatchLine('Q3 10:42 AM 1A 2B vs 3C 4D').time, '10:42 AM');
  assert.equal(parseMatchLine('QF 1 1A 2B 3C 4D').label, 'QF 1');
  assert.equal(parseMatchLine('Match schedule'), null);
  const { matches, problems } = parseSchedule('Q2 1A 2B 3C 4D\nQ1 5E 6F 7G 8H\nSF 1 1A 2B 3C 4D\nQ4 1A 2B 3C');
  assert.deepEqual(matches.map((m) => m.label), ['Q1', 'Q2', 'SF 1']);
  assert.equal(problems.length, 1);
  const { data } = buildManualEvent({ name: 'Scrimmage', teamsText: '', scheduleText: 'Q1 1A 2B 3C 4D' });
  assert.equal(data.teams.length, 4);
});

test('event codes and links, old and new formats', () => {
  assert.equal(skuFrom('re-v5rc-26-1234'), 'RE-V5RC-26-1234');
  assert.equal(skuFrom('https://www.robotevents.com/robot-competitions/vex-robotics-competition/RE-V5RC-26-5555.html'), 'RE-V5RC-26-5555');
  assert.equal(skuFrom('https://events.vex.com/robot-competitions/vex-robotics-competition/RE-V5RC-26-4410.html'), 'RE-V5RC-26-4410');
  assert.equal(skuFrom('ve-v5-26-65839'), 'VE-V5-26-65839');
  assert.equal(skuFrom('hello'), null);
});

const reMatch = (round, instance, matchnum, red, blue, scores = null) => ({
  round, instance, matchnum, scheduled: '2026-12-12T15:00:00Z', field: 'Field 1', scored: Boolean(scores), started: scores ? '2026-12-12T15:01:00Z' : null,
  alliances: [
    { color: 'red', score: scores?.[0] ?? 0, teams: red.map((name) => ({ team: { name } })) },
    { color: 'blue', score: scores?.[1] ?? 0, teams: blue.map((name) => ({ team: { name } })) },
  ],
});

test('RobotEvents matches become the phone schedule', () => {
  const matches = mapMatches([
    reMatch(ROUND.qual, 1, 2, ['3C', '4D'], ['5E', '6F']),
    reMatch(ROUND.qual, 1, 1, ['1A', '2B'], ['3C', '4D'], [40, 22]),
    reMatch(ROUND.practice, 1, 1, ['1A', '2B'], ['3C', '4D']),
    reMatch(ROUND.final, 1, 1, ['1A', '2B'], ['3C', '4D']),
    reMatch(ROUND.qf, 2, 1, ['1A', '2B'], ['3C', '4D']),
  ]);
  assert.deepEqual(matches.map((m) => m.label), ['Q1', 'Q2', 'QF 2', 'F 1']);
  assert.deepEqual(matches.map((m) => m.number), [1, 2, 1, 2]);
  assert.equal(matches[0].red_score, 40);
  assert.equal(matches[0].played, true);
  assert.equal(nextQual(matches).number, 2);
  assert.equal(positionOf(findMatch(matches, 'qual', 2), '6F'), 'blue2');
  assert.equal(teamAt(findMatch(matches, 'qual', 1), 'red2'), '2B');
});

test('a whole event, with rankings', () => {
  const summary = eventSummary({ id: 55, sku: 'RE-V5RC-26-5555', name: 'Test', location: { city: 'Taipei', region: 'Taiwan' }, divisions: [{ id: 1, name: 'Div' }] });
  const data = buildEventData(summary, [{ number: '1a', team_name: 'One' }, { number: '9Z' }],
    [reMatch(ROUND.qual, 1, 1, ['1A', '2B'], ['3C', '4D'])], [{ rank: 1, team: { name: '1A' }, wins: 3, losses: 0, ties: 0, wp: 6 }], 1);
  assert.equal(data.event.key, 're-55');
  assert.equal(data.event.city, 'Taipei, Taiwan');
  assert.deepEqual(data.teams.map((t) => t.number), ['1A']); // 9Z isn't in this division's schedule
  assert.equal(mapRankings([{ team: { name: '1A' }, rank: 2 }])[0].rank, 2);
  assert.equal(data.rankings[0].team, '1A');
});
