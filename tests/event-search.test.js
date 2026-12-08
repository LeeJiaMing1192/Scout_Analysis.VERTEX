import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { matchEvents, slimEvent } from '../api/re.js';

const raw = (id, name, start, city = 'Springfield', country = 'United States') => ({
  id, sku: `RE-V5RC-26-${id}`, name, start, end: start, level: 'Other',
  location: { venue: 'Gym', city, region: 'IL', country, address_1: 'not needed' },
  divisions: [{ id: 1, name: 'Division 1', order: 1 }],
});

test('event search: every word must match, accents ignored, coming up first then newest past', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const events = [
    raw(1, 'Zürich Qualifier', '2026-11-01T09:00:00Z', 'Zürich', 'Switzerland'),
    raw(2, 'Zurich Winter Qualifier', '2027-01-10T09:00:00Z', 'Zürich', 'Switzerland'),
    raw(3, 'Đà Nẵng League Night', '2026-12-20T09:00:00Z', 'Đà Nẵng', 'Vietnam'),
    raw(4, 'Lakeview Scrimmage', '2026-12-08T09:00:00Z'),
    raw(5, 'Zurich Spring Qualifier', '2027-03-01T09:00:00Z', 'Zürich', 'Switzerland'),
    raw(6, 'Zurich Fall Qualifier', '2026-10-01T09:00:00Z', 'Zürich', 'Switzerland'),
  ].map(slimEvent);
  // Coming up (soonest first), then past (newest first).
  assert.deepEqual(matchEvents(events, 'zurich qualifier', now).data.map((e) => e.id), [2, 5, 1, 6]);
  assert.deepEqual(matchEvents(events, 'da nang', now).data.map((e) => e.id), [3]);
  // Happening today still counts as coming up.
  assert.deepEqual(matchEvents(events, 'springfield', now).data.map((e) => e.id), [4]);
  assert.deepEqual(matchEvents(events, 'switzerland', now, 2), { total: 4, data: matchEvents(events, 'switzerland', now).data.slice(0, 2) });
  assert.equal(matchEvents(events, ' - ', now).total, 0);
  assert.equal(slimEvent(raw(9, 'X', null)).location.address_1, undefined, 'only what the app needs travels');
});

function call(url, headers = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(body) { resolve({ status: this.statusCode, headers: this.headers, body: JSON.parse(body) }); } };
    handler({ url, method: 'GET', headers }, res);
  });
}

test('the search reads every page of the season once, then searches its own copy', async () => {
  const seen = [];
  const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, opts) => {
    const url = new URL(u);
    assert.equal(url.host, 'events.vex.com');
    seen.push(`${url.pathname} ${url.searchParams.get('page') ?? ''}`.trim());
    assert.equal(opts.headers.authorization, 'Bearer test-token');
    if (url.pathname.endsWith('/seasons')) {
      return json({ data: [{ id: 190, name: 'Push Back', years_start: 2025 }, { id: 197, name: 'Override', years_start: 2026 }] });
    }
    assert.equal(url.searchParams.get('season[]'), '197', 'the newest season');
    const page = Number(url.searchParams.get('page'));
    const data = [[raw(1, 'Riverside Qualifier', '2027-01-01')], [raw(2, 'Lakeview Signature', '2027-01-02')], [raw(3, 'Riverside Scrimmage', '2027-01-03')]][page - 1];
    return json({ meta: { current_page: page, last_page: 3 }, data });
  };
  process.env.VEX_EVENTS_TOKEN = 'test-token';
  try {
    const first = await call('/api/re?path=/events/search&q=riverside&program=41');
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.data.map((e) => e.id), [1, 3]);
    assert.deepEqual(first.body.meta, { total: 2, season: 'Override', searched: 3 });
    assert.deepEqual(seen.filter((s) => s.startsWith('/api/v2/events')).sort(), ['/api/v2/events 1', '/api/v2/events 2', '/api/v2/events 3']);
    const before = seen.length;
    const second = await call('/api/re?path=/events/search&q=lakeview&program=41');
    assert.deepEqual(second.body.data.map((e) => e.name), ['Lakeview Signature']);
    assert.equal(seen.length, before, 'the second search asks events.vex.com nothing');

    delete process.env.VEX_EVENTS_TOKEN;
    const noToken = await call('/api/re?path=/events/search&q=x&program=42');
    assert.equal(noToken.status, 401);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.VEX_EVENTS_TOKEN;
  }
});

test('a phone may send its own token, under the new or the old header name', async () => {
  const realFetch = globalThis.fetch;
  const used = [];
  globalThis.fetch = async (u, opts) => {
    assert.equal(new URL(u).host, 'events.vex.com');
    used.push(opts.headers.authorization);
    const body = { data: [{ id: 1, name: 'Override', years_start: 2026 }] };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  delete process.env.VEX_EVENTS_TOKEN;
  delete process.env.ROBOTEVENTS_TOKEN;
  try {
    const a = await call('/api/re?path=/seasons', { 'x-vex-events-token': 'phone-new' });
    const b = await call('/api/re?path=/seasons', { 'x-robotevents-token': 'phone-old' });
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.deepEqual(used, ['Bearer phone-new', 'Bearer phone-old']);
    assert.equal(a.headers['cache-control'], 'no-store', 'a phone’s own token is never cached at the edge');
  } finally {
    globalThis.fetch = realFetch;
  }
});
