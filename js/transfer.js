// Moving data between phones with no signal at all. Pure (tested in tests/).
//
// What travels is an "envelope":
//   { app: 'vertex-scout', v: 1, kind, ws: { id, team, name }, from: { id, name, role }, at, data }
//   kind 'matches' – a Scout's saved matches (data: [submission])
//   kind 'pack'    – the Lead's group pack (data: { workspace, event, plan, questions, announcements })
//   kind 'backup'  – everything on a phone (data: { matches, pack })
//
// Two ways to carry it:
//   1. A file (JSON): AirDrop, Quick Share, a USB cable, email later…
//   2. QR codes: the envelope is compressed (deflate), written in base45 so
//      the codes use the QR "alphanumeric" mode (about 40% denser than plain
//      text), and split over as many codes as needed. Each code says which
//      transfer it belongs to and which piece it is, so the scanning phone
//      can collect them in any order while they cycle on the other screen.
//
// One QR code’s text: "VX1" + transfer id (4) + piece (2) + of (2) + data,
// the numbers in base 36 upper case. Fixed widths, so no separators are
// needed and every character is in the QR alphanumeric set.

export const APP = 'vertex-scout';
export const FORMAT = 1;
const PREFIX = 'VX1';
export const CHUNK_CHARS = 600; // base45 characters per code (≈ QR version 14 at M)

// ---------- envelopes ----------

export function envelope(kind, data, { ws, me }) {
  return {
    app: APP, v: FORMAT, kind,
    ws: ws ? { id: ws.id, team: ws.teamNumber ?? null, name: ws.name ?? null } : null,
    from: me ? { id: me.id, name: me.name, role: me.role } : null,
    at: new Date().toISOString(),
    data,
  };
}

// Checks something read from a file or QR codes. → { env } or { error }
export function checkEnvelope(env) {
  if (!env || typeof env !== 'object' || env.app !== APP) return { error: 'That isn’t a Vertex Scout file or code.' };
  if (env.v !== FORMAT) return { error: 'That comes from a newer version of Vertex Scout. Update this phone (open the app once with signal).' };
  if (!['matches', 'pack', 'backup'].includes(env.kind)) return { error: 'That kind of data isn’t known to this version.' };
  return { env };
}

// A match as it travels: what's derived is left out (it's recomputed).
export function travelling(sub) {
  const { summary, estimatedPoints, handedAt, receivedAt, ...rest } = sub;
  return rest;
}

// ---------- matches arriving from another phone ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = (t) => typeof t === 'string' && t.length <= 40 && !Number.isNaN(Date.parse(t));
const plainValue = (v) => typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 2000);
const KEY = /^[a-z][a-zA-Z0-9_]*\.(?:[a-zA-Z][a-zA-Z0-9_]*|custom-[0-9a-f-]{36})$/;

// One incoming match → a clean copy, or null if it can't be trusted.
// configs: { id: config } this phone has. The answers are keyed by field, so
// a slightly different config version still works: unknown answers are kept
// (a newer version's question) and unknown configs are refused.
export function cleanSubmission(raw, configs) {
  if (!raw || typeof raw !== 'object' || !UUID.test(raw.id ?? '')) return null;
  if (!Object.hasOwn(configs, raw.configId)) return null;
  if (![raw.createdAt, raw.updatedAt].every(ISO)) return null;
  if (![raw.submittedAt, raw.deletedAt].every((t) => t == null || ISO(t))) return null;
  const values = {};
  for (const [k, v] of Object.entries(raw.values && typeof raw.values === 'object' ? raw.values : {})) {
    if (KEY.test(k) && plainValue(v)) values[k] = v;
  }
  return {
    id: raw.id,
    workspaceId: typeof raw.workspaceId === 'string' ? raw.workspaceId.slice(0, 40) : null,
    scoutId: typeof raw.scoutId === 'string' ? raw.scoutId.slice(0, 40) : null,
    configId: raw.configId,
    configVersion: Number.isInteger(raw.configVersion) ? raw.configVersion : configs[raw.configId].version,
    event: String(raw.event ?? '').slice(0, 120),
    eventId: typeof raw.eventId === 'string' ? raw.eventId.slice(0, 80) : null,
    values,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    submittedAt: raw.submittedAt ?? null,
    deletedAt: raw.deletedAt ?? null,
    handedAt: null,
  };
}

// What to do with an incoming match, given this phone's copy:
//   'add' – new here · 'replace' – the incoming edit is newer · 'have' – nothing new
export function mergeAction(local, incoming) {
  if (!local) return incoming.deletedAt ? 'have' : 'add';
  return Date.parse(incoming.updatedAt) > Date.parse(local.updatedAt) ? 'replace' : 'have';
}

// ---------- base45 (RFC 9285): bytes ⇄ QR-alphanumeric text ----------
const B45 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

export function toBase45(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      let x = bytes[i] * 256 + bytes[i + 1];
      const c = x % 45; x = (x - c) / 45;
      const d = x % 45; const e = (x - d) / 45;
      out += B45[c] + B45[d] + B45[e];
    } else {
      const x = bytes[i];
      const c = x % 45; const d = (x - c) / 45;
      out += B45[c] + B45[d];
    }
  }
  return out;
}

export function fromBase45(text) {
  const vals = [...text].map((ch) => {
    const v = B45.indexOf(ch);
    if (v < 0) throw new Error('bad base45 character');
    return v;
  });
  const out = [];
  for (let i = 0; i < vals.length; i += 3) {
    if (i + 2 < vals.length) {
      const x = vals[i] + vals[i + 1] * 45 + vals[i + 2] * 2025;
      if (x > 0xffff) throw new Error('bad base45 group');
      out.push(x >> 8, x & 0xff);
    } else if (i + 1 < vals.length) {
      const x = vals[i] + vals[i + 1] * 45;
      if (x > 0xff) throw new Error('bad base45 group');
      out.push(x);
    } else {
      throw new Error('bad base45 length');
    }
  }
  return new Uint8Array(out);
}

// ---------- compression (built into browsers; none needed to read plain) ----------
const canCompress = () => typeof CompressionStream === 'function';

async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

// Object → bytes: a first byte saying how (1 = deflate, 0 = plain UTF-8).
export async function packBytes(obj) {
  const json = new TextEncoder().encode(JSON.stringify(obj));
  if (canCompress()) {
    try {
      const z = await pipe(json, new CompressionStream('deflate-raw'));
      if (z.length < json.length) return concat([1], z);
    } catch { /* fall back to plain */ }
  }
  return concat([0], json);
}

export async function unpackBytes(bytes) {
  const body = bytes.subarray(1);
  let json;
  if (bytes[0] === 1) {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser can’t unpack compressed codes. Update it.');
    json = await pipe(body, new DecompressionStream('deflate-raw'));
  } else if (bytes[0] === 0) {
    json = body;
  } else {
    throw new Error('Unknown packing');
  }
  return JSON.parse(new TextDecoder().decode(json));
}

function concat(head, tail) {
  const out = new Uint8Array(head.length + tail.length);
  out.set(head, 0);
  out.set(tail, head.length);
  return out;
}

// ---------- QR pieces ----------

const b36 = (n, width) => n.toString(36).toUpperCase().padStart(width, '0');
const newTransferId = () => b36(Math.floor(Math.random() * 36 ** 4), 4);

// An envelope → the texts of its QR codes.
export async function toQrTexts(env, { chunk = CHUNK_CHARS, id = newTransferId() } = {}) {
  const data = toBase45(await packBytes(env));
  const n = Math.max(1, Math.ceil(data.length / chunk));
  if (n > 36 * 36 - 1) throw new Error('Too much for QR codes. Share it as a file instead.');
  // Same-sized pieces, so no code is much denser (harder to scan) than the rest.
  const size = Math.ceil(data.length / n);
  return Array.from({ length: n }, (_, i) => `${PREFIX}${id}${b36(i + 1, 2)}${b36(n, 2)}${data.slice(i * size, (i + 1) * size)}`);
}

// One scanned text → { id, i, n, data } or { error }.
export function parseQrText(text) {
  if (typeof text !== 'string' || !text.startsWith(PREFIX) || text.length < 12) return { error: 'That isn’t a Vertex Scout code.' };
  const id = text.slice(3, 7);
  const i = parseInt(text.slice(7, 9), 36);
  const n = parseInt(text.slice(9, 11), 36);
  if (!/^[0-9A-Z]{4}$/.test(id) || !(i >= 1 && n >= 1 && i <= n)) return { error: 'That code didn’t read fully. Hold steady and try again.' };
  return { id, i, n, data: text.slice(11) };
}

// Collects pieces of transfers as they're scanned (several at once is fine).
//   add(text) → { state: 'error' | 'repeat' | 'piece' | 'done', id, have, n, env?, error? }
export class Collector {
  constructor() { this.transfers = new Map(); this.done = new Set(); }

  async add(text) {
    const p = parseQrText(text);
    if (p.error) return { state: 'error', error: p.error };
    if (this.done.has(p.id)) return { state: 'repeat', id: p.id, have: p.n, n: p.n };
    let t = this.transfers.get(p.id);
    if (!t || t.n !== p.n) { t = { n: p.n, parts: new Map() }; this.transfers.set(p.id, t); }
    if (t.parts.has(p.i)) return { state: 'repeat', id: p.id, have: t.parts.size, n: t.n };
    t.parts.set(p.i, p.data);
    if (t.parts.size < t.n) return { state: 'piece', id: p.id, have: t.parts.size, n: t.n };
    const data = Array.from({ length: t.n }, (_, k) => t.parts.get(k + 1)).join('');
    this.transfers.delete(p.id);
    try {
      const env = await unpackBytes(fromBase45(data));
      const checked = checkEnvelope(env);
      if (checked.error) return { state: 'error', id: p.id, error: checked.error };
      this.done.add(p.id);
      return { state: 'done', id: p.id, have: t.n, n: t.n, env };
    } catch {
      return { state: 'error', id: p.id, error: 'Those codes didn’t fit together. Scan them all again.' };
    }
  }

  // Pieces still missing for the transfers in progress.
  progress() {
    return [...this.transfers].map(([id, t]) => ({ id, have: t.parts.size, n: t.n }));
  }
}

// ---------- files ----------

export function fileName(env, me) {
  const who = String(me?.name ?? 'phone').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 24) || 'phone';
  const day = new Date().toISOString().slice(0, 10);
  return `vertex-scout-${env.kind}-${who}-${day}.json`;
}

export async function readFileEnvelope(file) {
  if (file.size > 20 * 1024 * 1024) return { error: 'That file is too big to be from Vertex Scout.' };
  let env;
  try { env = JSON.parse(await file.text()); } catch { return { error: 'That file isn’t readable JSON.' }; }
  return checkEnvelope(env);
}
