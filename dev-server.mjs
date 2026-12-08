// Local development server: the app's files plus /api/re.
//
//   node dev-server.mjs            → http://localhost:5178 (real events.vex.com; needs a token:
//                                    VEX_EVENTS_TOKEN, or paste one in the app's Settings)
//   node dev-server.mjs --mock     → a made-up event, so everything works with no token
//   --port 5179                    → another port, to run both at once
//
// Vercel serves the same files in production (see vercel.json); this file
// is only for trying the app on a computer.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import handler, { matchEvents } from './api/re.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const portArg = process.argv.indexOf('--port');
const PORT = Number(portArg > 0 ? process.argv[portArg + 1] : process.env.PORT) || 5178;
const MOCK = process.argv.includes('--mock');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
};
const PRIVATE = /^\/(node_modules|tests|dev|\.|dev-server|package)/;

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/api/re') return MOCK ? mock(url, res) : handler(req, res);
  let path = normalize(decodeURIComponent(url.pathname)).replace(/\\/g, '/');
  if (path.endsWith('/')) path += 'index.html';
  if (PRIVATE.test(path) || path.includes('..')) return notFound(res);
  const file = join(ROOT, path);
  try {
    if (!(await stat(file)).isFile()) return notFound(res);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(await readFile(file));
  } catch { notFound(res); }
}).listen(PORT, () => console.log(`Vertex Scout on http://localhost:${PORT}${MOCK ? ' (practice data, no events.vex.com)' : ' (live events.vex.com)'}`));

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
}

// ---------- a made-up event for trying things with no token ----------
const TEAMS = ['1234A', '1234B', '2011C', '3388X', '4610Z', '5225A', '6627R', '7700K', '8059S', '9181V', '10012B', '11101E', '229V', '315R', '400X', '515F'];
const EVENT = {
  id: 55555, sku: 'RE-V5RC-26-5555', name: 'Vertex Invitational (practice data)', start: new Date().toISOString(),
  end: new Date(Date.now() + 86400000).toISOString(), level: 'Signature',
  location: { venue: 'Main Gym', city: 'Springfield', region: 'IL' }, divisions: [{ id: 1, name: 'Division 1' }],
};
// More made-up events, so searching has something to find.
const day = (n) => new Date(Date.now() + n * 86400000).toISOString();
const MORE = [
  ['Riverside Qualifier', 'Riverside', 'CA', 3], ['Riverside Winter Scrimmage', 'Riverside', 'CA', -20],
  ['Lakeview Signature Event', 'Lakeview', 'OH', 12], ['Harbor City League Night', 'Harbor City', 'WA', 5],
  ['Mountain State Championship', 'Boulder', 'CO', 60], ['Springfield Holiday Classic', 'Springfield', 'IL', 18],
  ['Springfield Fall Kickoff', 'Springfield', 'IL', -45], ['Northside Middle and High School Qualifier', 'Northside', 'TX', 9],
].map(([name, city, region, d], i) => ({
  id: 60000 + i, sku: `RE-V5RC-26-${6000 + i}`, name: `${name} (practice data)`, start: day(d), end: day(d + 1), level: 'Other',
  location: { venue: 'Gym', city, region, country: 'United States' }, divisions: [{ id: 1, name: 'Division 1' }],
}));
const ALL_EVENTS = [EVENT, ...MORE];

function mockMatches() {
  const out = [];
  const start = new Date();
  start.setMinutes(0, 0, 0);
  for (let n = 1; n <= 24; n++) {
    const pick = (k) => TEAMS[(n * 5 + k * 7) % TEAMS.length];
    const red = [pick(0), pick(1)];
    const blue = [pick(2), pick(3)].map((t, i) => (red.includes(t) ? TEAMS[(n + 9 + i) % TEAMS.length] : t));
    const played = n <= 6;
    out.push({
      id: 9000 + n, round: 2, instance: 1, matchnum: n, field: n % 2 ? 'Field 1' : 'Field 2', scored: played,
      scheduled: new Date(start.getTime() + n * 6 * 60000).toISOString(),
      alliances: [
        { color: 'red', score: played ? 40 + ((n * 13) % 50) : 0, teams: red.map((t) => ({ team: { name: t } })) },
        { color: 'blue', score: played ? 35 + ((n * 17) % 55) : 0, teams: blue.map((t) => ({ team: { name: t } })) },
      ],
    });
  }
  return out;
}
function mock(url, res) {
  const path = url.searchParams.get('path') ?? '';
  const page = (data) => ({ meta: { current_page: 1, last_page: 1, total: data.length }, data });
  let body;
  if (path === '/events/search') {
    const found = matchEvents(ALL_EVENTS, url.searchParams.get('q') ?? '');
    body = { meta: { total: found.total, season: 'Override (practice data)', searched: ALL_EVENTS.length }, data: found.data };
  } else if (path === '/seasons') body = page([{ id: 197, name: 'VEX V5 Robotics Competition 2026-2027: Override', years_start: 2026 }]);
  else if (path === '/teams') body = page([{ id: 777, number: url.searchParams.get('number[]') ?? '1234A', team_name: 'Mock Team' }]);
  else if (/^\/teams\/\d+\/events$/.test(path)) body = page([EVENT]);
  else if (path === '/events') body = page(ALL_EVENTS.filter((e) => e.sku === url.searchParams.get('sku[]')).slice(0, 1));
  else if (/^\/events\/\d+\/teams$/.test(path)) body = page(TEAMS.map((t, i) => ({ id: i + 1, number: t, team_name: `Team ${t}`, organization: 'Mock School' })));
  else if (/matches$/.test(path)) body = page(mockMatches());
  else if (/rankings$/.test(path)) body = page(TEAMS.map((t, i) => ({ rank: i + 1, team: { name: t }, wins: 3 - (i % 4), losses: i % 4, ties: 0, wp: 6 - (i % 4), ap: 2, sp: 100 - i })));
  else body = { message: 'Not in the mock.' };
  res.writeHead(body.data ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
