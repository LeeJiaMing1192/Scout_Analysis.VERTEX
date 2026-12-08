import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config, sub } from './helpers.js';
import {
  envelope, checkEnvelope, toBase45, fromBase45, toQrTexts, parseQrText, Collector, cleanSubmission, mergeAction, travelling,
} from '../js/transfer.js';

const ws = { id: 'ws-1', teamNumber: '50922S', name: 'Vertex' };
const me = { id: 'scout-a', name: 'Ana', role: 'scout' };

test('base45 round trip, every byte value', () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  const text = toBase45(bytes);
  assert.match(text, /^[0-9A-Z $%*+\-./:]*$/);
  assert.deepEqual(fromBase45(text), bytes);
});

test('matches cross over QR codes, scanned in any order, repeats ignored', async () => {
  const list = Array.from({ length: 30 }, (_, i) => travelling(sub({ team: `${1000 + i}A`, match: i + 1, values: { 'auto.allianceGoal': i % 4, 'pre.start': 'tr' } })));
  const env = envelope('matches', list, { ws, me });
  const codes = await toQrTexts(env, { chunk: 300 });
  assert.ok(codes.length > 1, 'needs several codes');
  for (const c of codes) assert.match(c, /^VX1[0-9A-Z]{8}/);
  const collector = new Collector();
  const order = [...codes].reverse();
  let last;
  for (const c of [order[0], ...order]) last = await collector.add(c);
  assert.equal(last.state, 'done');
  assert.deepEqual(last.env, env);
  assert.equal((await collector.add(codes[0])).state, 'repeat');
});

test('a code from another app is refused', async () => {
  assert.ok(parseQrText('https://example.com').error);
  assert.equal((await new Collector().add('hello')).state, 'error');
  assert.ok(checkEnvelope({ app: 'other' }).error);
  assert.ok(checkEnvelope({ app: 'vertex-scout', v: 99, kind: 'matches' }).error);
});

test('incoming matches are cleaned; strange ones are dropped', () => {
  const configs = { [config.id]: config };
  const good = sub({ team: '1234A', match: 3 });
  const clean = cleanSubmission({ ...good, values: { ...good.values, '<script>': 'x', 'auto.allianceGoal': 2 } }, configs);
  assert.equal(clean.values['auto.allianceGoal'], 2);
  assert.ok(!('<script>' in clean.values));
  assert.equal(cleanSubmission({ ...good, id: 'not-a-uuid' }, configs), null);
  assert.equal(cleanSubmission({ ...good, configId: 'unknown' }, configs), null);
});

test('the newer edit wins', () => {
  const a = sub({ team: '1A', match: 1 });
  const later = { ...a, updatedAt: new Date(Date.parse(a.updatedAt) + 1000).toISOString() };
  assert.equal(mergeAction(null, a), 'add');
  assert.equal(mergeAction(a, later), 'replace');
  assert.equal(mergeAction(later, a), 'have');
});
