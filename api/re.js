// GET /api/re?path=/events/123/teams&page=1 → VEX Events API v2.
// GET /api/re?path=/events/search&q=riverside&program=1 → this season's
//   events whose name, city or code match (see "Event search" below).
//
// A Vercel serverless function. It adds the API token, so the token never
// ships inside the app. Set VEX_EVENTS_TOKEN in the Vercel project's
// Environment Variables (free at https://events.vex.com/api/v2: sign in,
// then Request Access). ROBOTEVENTS_TOKEN is still read, as a fallback.
// A phone may send its own token in the x-vex-events-token header instead
// (Settings → VEX Events), for a copy of the app with no token set.
//
// Only read-only paths the app uses are allowed through.

const BASE = 'https://events.vex.com/api/v2';
const ALLOWED = [
  /^\/seasons$/,
  /^\/events$/,
  /^\/events\/search$/,
  /^\/events\/\d+$/,
  /^\/events\/\d+\/teams$/,
  /^\/events\/\d+\/divisions\/\d+\/(matches|rankings)$/,
  /^\/teams$/,
  /^\/teams\/\d+\/events$/,
];
const PARAM = /^[a-z_]+(\[\])?$/;

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const path = url.searchParams.get('path') ?? '';
  const send = (status, body, cache = 'no-store') => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', cache);
    res.end(JSON.stringify(body));
  };

  if (req.method !== 'GET') return send(405, { error: 'method', message: 'Only GET.' });
  if (!ALLOWED.some((re) => re.test(path))) return send(400, { error: 'path', message: 'That VEX Events path isn’t allowed.' });

  const fromPhone = String(req.headers['x-vex-events-token'] ?? req.headers['x-robotevents-token'] ?? '').trim();
  const siteToken = process.env.VEX_EVENTS_TOKEN || process.env.ROBOTEVENTS_TOKEN || '';
  const token = siteToken || fromPhone;
  if (!token) return send(401, { error: 'no-token', message: 'No VEX Events token.' });
  // Schedules change during an event: cache briefly at the edge, only for
  // the site's own token (a phone's own token stays uncached).
  const shared = !fromPhone || Boolean(siteToken);

  if (path === '/events/search') {
    const q = (url.searchParams.get('q') ?? '').slice(0, 100);
    const program = Number(url.searchParams.get('program')) || 1;
    try {
      const { season, events } = await seasonEvents(program, token);
      const found = matchEvents(events, q);
      return send(200, { meta: { total: found.total, season: season?.name ?? null, searched: events.length }, data: found.data },
        shared ? 'public, s-maxage=300, stale-while-revalidate=1800' : 'no-store');
    } catch (err) {
      return send(err.status ?? 502, { error: 'upstream', message: err.message });
    }
  }

  const upstream = new URL(BASE + path);
  for (const [k, v] of url.searchParams) {
    if (k === 'path' || !PARAM.test(k) || v.length > 100) continue;
    upstream.searchParams.append(k, v);
  }

  let r;
  try {
    r = await fetch(upstream, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  } catch {
    return send(502, { error: 'upstream', message: 'Couldn’t reach VEX Events.' });
  }
  const text = await r.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { message: text.slice(0, 200) }; }
  return send(r.status, body, r.ok && shared ? 'public, s-maxage=60, stale-while-revalidate=300' : 'no-store');
}

// ---------- Event search ----------
// VEX Events' API can't look events up by name. So the first search fetches
// the whole season's event list (about ten pages of 250), keeps a slim copy
// in this server's memory for 30 minutes, and every search reads that.

const SEASON_TTL = 30 * 60 * 1000;
const seasonCache = new Map(); // program id → Promise<{ at, season, events }>

async function reJson(path, params, token) {
  const u = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.append(k, String(v));
  let r;
  try {
    r = await fetch(u, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  } catch {
    throw Object.assign(new Error('Couldn’t reach VEX Events.'), { status: 502 });
  }
  if (!r.ok) {
    const message = r.status === 429 ? 'VEX Events says too many requests. Wait a minute, then try again.'
      : r.status === 401 || r.status === 403 ? 'VEX Events didn’t accept the API token.' : `VEX Events error ${r.status}.`;
    throw Object.assign(new Error(message), { status: r.status });
  }
  return r.json();
}

function seasonEvents(program, token) {
  const hit = seasonCache.get(program);
  if (hit && hit.fresh()) return hit.promise;
  const at = Date.now();
  const promise = (async () => {
    const seasons = (await reJson('/seasons', { 'program[]': program, active: 'true' }, token)).data ?? [];
    const season = seasons.sort((a, b) => (b.years_start ?? 0) - (a.years_start ?? 0))[0] ?? null;
    if (!season) return { season: null, events: [] };
    const page = (n) => reJson('/events', { 'season[]': season.id, per_page: 250, page: n }, token);
    const first = await page(1);
    const events = [...(first.data ?? [])];
    const last = Math.min(first.meta?.last_page ?? 1, 40);
    // Four pages at a time: quick, without tripping VEX Events' rate limit.
    for (let n = 2; n <= last; n += 4) {
      const batch = await Promise.all([n, n + 1, n + 2, n + 3].filter((x) => x <= last).map(page));
      for (const b of batch) events.push(...(b.data ?? []));
    }
    return { season: { id: season.id, name: season.name }, events: events.map(slimEvent) };
  })();
  seasonCache.set(program, { promise, fresh: () => Date.now() - at < SEASON_TTL });
  promise.catch(() => seasonCache.delete(program)); // a failed fetch isn't kept
  return promise;
}

// Only what the app shows and needs to download the event.
export function slimEvent(e) {
  const loc = e.location ?? {};
  return {
    id: e.id, sku: e.sku, name: e.name, start: e.start ?? null, end: e.end ?? null, level: e.level ?? null,
    location: { venue: loc.venue ?? null, city: loc.city ?? null, region: loc.region ?? null, country: loc.country ?? null },
    divisions: (e.divisions ?? []).map((d) => ({ id: d.id, name: d.name })),
  };
}

// Lower case, accents off ("Đà Nẵng" → "da nang"), so typing without them works.
const fold = (s) => String(s ?? '').replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// The events with every word of q in their name, city, region, country,
// venue or code. On now and coming up first (soonest first), then past
// ones (newest first). → { total, data: the first `limit` }
export function matchEvents(events, q, now = Date.now(), limit = 30) {
  const words = fold(q).split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return { total: 0, data: [] };
  const hits = events.filter((e) => {
    const l = e.location ?? {};
    const hay = fold([e.name, e.sku, l.city, l.region, l.country, l.venue].join(' '));
    return words.every((w) => hay.includes(w));
  });
  const startOf = (e) => Date.parse(e.start ?? '') || 0;
  const endOf = (e) => Date.parse(e.end ?? e.start ?? '') || 0;
  const over = (e) => endOf(e) < now - 24 * 60 * 60 * 1000;
  const coming = hits.filter((e) => !over(e)).sort((a, b) => startOf(a) - startOf(b));
  const past = hits.filter(over).sort((a, b) => startOf(b) - startOf(a));
  return { total: hits.length, data: [...coming, ...past].slice(0, limit) };
}
