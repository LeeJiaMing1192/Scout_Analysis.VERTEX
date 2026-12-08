// The group's Current event on this phone: its teams, schedule and scores,
// and the Lead's plan for it. All kept in IndexedDB, so it works offline.
//
//   event:<key> = { event, teams, matches, rankings, savedAt }
//   plan:<key>  = { shifts: [...], watches: [...], updatedAt }
// <key> is "re-<id>" for a VEX Events event (plus "-d<division>"), or
// "manual-<uuid>" for one typed in.

import { getSetting, setSetting } from './db.js';
import { getWorkspace, saveWorkspace } from './workspace.js';
import { downloadEvent } from './robotevents.js';

export const cachedEvent = async (key) => (key ? (await getSetting(`event:${key}`)) ?? null : null);

export async function saveEventData(data) {
  await setSetting(`event:${data.event.key}`, data);
  return data;
}

export async function currentEventData() {
  const ws = await getWorkspace();
  return ws?.currentEvent ? cachedEvent(ws.currentEvent.key) : null;
}

// A Lead picks the event: it becomes the group's Current event.
export async function setCurrentEvent(data) {
  await saveEventData(data);
  const { key, id, sku, name, start, end, city, source, division } = data.event;
  await saveWorkspace({ currentEvent: { key, id, sku, name, start, end, city, source, division: division ?? null } });
}

export async function clearCurrentEvent() {
  await saveWorkspace({ currentEvent: null });
}

// Fresh schedule and scores from VEX Events (anyone, with signal).
export async function refreshCurrentEvent() {
  const ws = await getWorkspace();
  const ev = ws?.currentEvent;
  if (!ev || ev.source !== 'robotevents' || !navigator.onLine) return null;
  const old = await cachedEvent(ev.key);
  const data = await downloadEvent(old?.event ?? ev, ev.division?.id ?? null);
  // Keep the same key (a division's key is set from the summary).
  data.event.key = ev.key;
  return saveEventData(data);
}

// ---------- the plan (Leads write it; it travels in the group pack) ----------

export async function cachedPlan(key) {
  return (key && (await getSetting(`plan:${key}`))) || { shifts: [], watches: [] };
}

export async function savePlan(key, plan) {
  const saved = { shifts: plan.shifts ?? [], watches: plan.watches ?? [], updatedAt: new Date().toISOString() };
  await setSetting(`plan:${key}`, saved);
  await saveWorkspace({}); // the group changed: its pack is newer
  return saved;
}

export async function addShift(key, { scoutId, position, from, to }) {
  const plan = await cachedPlan(key);
  const row = { id: crypto.randomUUID(), scout_id: scoutId, position, from_match: from, to_match: to };
  await savePlan(key, { ...plan, shifts: [...plan.shifts, row] });
  return row;
}

export async function addWatch(key, { scoutId, team }) {
  const plan = await cachedPlan(key);
  const row = { id: crypto.randomUUID(), scout_id: scoutId, team };
  await savePlan(key, { ...plan, watches: [...plan.watches, row] });
  return row;
}

export async function removeAssignment(key, kind, id) {
  const plan = await cachedPlan(key);
  const list = kind === 'shift' ? 'shifts' : 'watches';
  const row = plan[list].find((x) => x.id === id);
  await savePlan(key, { ...plan, [list]: plan[list].filter((x) => x.id !== id) });
  return row;
}

export async function restoreAssignment(key, kind, row) {
  const plan = await cachedPlan(key);
  const list = kind === 'shift' ? 'shifts' : 'watches';
  await savePlan(key, { ...plan, [list]: [...plan[list], row] });
}
