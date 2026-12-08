import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from './helpers.js';
import { validateConfig, QUADRANTS, FIELD_TYPES } from '../js/config.js';
import { estimatePoints, pointsBySection } from '../js/scoring.js';

test('the Override config is valid', () => {
  assert.deepEqual(validateConfig(config), []);
});

test('starting position is one of the four tape triangles of the field', () => {
  const start = config.sections.find((s) => s.id === 'pre').fields.find((f) => f.id === 'start');
  assert.equal(start.type, 'quadrant');
  assert.ok(FIELD_TYPES.includes('quadrant'));
  assert.deepEqual(QUADRANTS.map((q) => q.value), ['top', 'left', 'right', 'bottom']);
});

test('Auto has goal counters and pick-up counters; pin halves are gone', () => {
  const ids = (sid) => config.sections.find((s) => s.id === sid).fields.map((f) => f.id);
  for (const id of ['allianceGoal', 'neutralGoal', 'pickups', 'wallPickups']) assert.ok(ids('auto').includes(id), `Auto has ${id}`);
  assert.ok(ids('driver').includes('allianceStacks') && ids('driver').includes('neutralStacks'));
  for (const sid of ['auto', 'driver']) {
    assert.ok(!ids(sid).some((id) => /halves|cups/i.test(id)), `${sid} still has a halves/cups counter`);
  }
});

test('points come from the pin colours typed in; goals and stacks only count', () => {
  const values = {
    'auto.allianceGoal': 2, 'auto.neutralGoal': 1, 'auto.pickups': 5, 'auto.wallPickups': 2,
    'auto.colourPins': 2, 'auto.yellowPins': 1,
    'driver.allianceStacks': 3, 'driver.neutralStacks': 1, 'driver.colourPins': 4, 'driver.yellowPins': 0,
    'end.midfield': true,
  };
  const field = (sid, id) => config.sections.find((s) => s.id === sid).fields.find((f) => f.id === id);
  for (const [sid, id] of [['auto', 'pickups'], ['auto', 'allianceGoal'], ['auto', 'neutralGoal'], ['driver', 'allianceStacks'], ['driver', 'neutralStacks']]) {
    assert.equal(field(sid, id).points ?? 0, 0, `${sid}.${id} scores nothing by itself`);
  }
  const by = pointsBySection(config, values);
  assert.equal(by.auto, 2 * 5 + 1 * 10);
  assert.equal(by.driver, 4 * 5);
  assert.equal(by.end, 8);
  assert.equal(estimatePoints(config, values), 48);
  // Nothing typed: nothing counted, and taps on goals or stacks alone score 0.
  assert.equal(estimatePoints(config, { 'auto.allianceGoal': 3, 'driver.neutralStacks': 2 }), 0);
});

test('the pin colours sit together in one box in Auto and Driver', () => {
  for (const sid of ['auto', 'driver']) {
    const fields = config.sections.find((s) => s.id === sid).fields;
    const i = fields.findIndex((f) => f.id === 'colourPins');
    assert.equal(fields[i + 1].id, 'yellowPins', 'yellow right after colour, so they share the box');
    assert.equal(fields[i].group, fields[i + 1].group);
    assert.equal(fields[i].type, 'number');
    assert.deepEqual([fields[i].color, fields[i + 1].color], ['alliance', 'yellow']);
  }
});

test('a config with a broken team column or colour is refused', () => {
  const bad = structuredClone(config);
  bad.teamColumns = [{ key: 'auto', label: 'X', fields: ['auto.nope'] }];
  bad.sections[1].fields[0].color = 'green';
  const errors = validateConfig(bad).join(' | ');
  assert.match(errors, /needs its own "key"/);
  assert.match(errors, /"auto.nope", which isn't a field/);
  assert.match(errors, /"color" "green"/);
});

test('a no-show scores nothing whatever was tapped', () => {
  assert.equal(estimatePoints(config, { 'pre.noShow': true, 'auto.colourPins': 4 }), 0);
});
