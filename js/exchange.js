// Building and importing what phones hand each other (see js/transfer.js
// for the format). Everything here works with no signal.
//
//   Scout → Lead : "matches"  (the Scout's saved matches)
//   Lead → Scouts: "pack"     (group, event + schedule, plan, questions, announcements)
//   any → any    : "backup"   (everything; also a safety copy)

import * as db from './db.js';
import { getMe, setMe, getWorkspace, saveWorkspace, ensureMembers, isLead } from './workspace.js';
import { cachedEvent, cachedPlan, saveEventData } from './events.js';
import { cachedAnnouncements, cachedQuestions } from './announcements.js';
import { allConfigs } from './config.js';
import { refresh, needsHandover } from './submissions.js';
import { envelope, travelling, cleanSubmission, mergeAction } from './transfer.js';

const mine = (me) => (s) => !s.scoutId || s.scoutId === me?.id;

// ---------- building ----------

// My matches to hand over: those the Lead hasn't got (or all of mine at the
// current event if everything was handed over already).
export async function myMatchesForHandover({ all = false } = {}) {
  const [me, ws, subs] = await Promise.all([getMe(), getWorkspace(), db.listAllSubmissions()]);
  const own = subs.filter((s) => s.submittedAt && mine(me)(s) && !s.receivedAt);
  const waiting = own.filter(needsHandover);
  if (!all && waiting.length) return { list: waiting, waiting: true };
  const atEvent = own.filter((s) => !s.deletedAt && (!ws?.currentEvent || s.eventId === ws.currentEvent.key));
  return { list: atEvent, waiting: false };
}

export async function matchesEnvelope(list) {
  const [me, ws] = await Promise.all([getMe(), getWorkspace()]);
  return envelope('matches', list.map((s) => travelling({ ...s, scoutId: s.scoutId ?? me?.id, workspaceId: s.workspaceId ?? ws?.id })), { ws, me });
}

export async function packData() {
  const ws = await getWorkspace();
  const key = ws?.currentEvent?.key;
  const [event, plan, questions, announcements] = await Promise.all([
    cachedEvent(key), cachedPlan(key), cachedQuestions(), cachedAnnouncements(),
  ]);
  const { solo, ...workspace } = ws ?? {};
  return { workspace, event, plan: key ? plan : null, questions, announcements };
}

export async function packEnvelope() {
  const [me, ws] = await Promise.all([getMe(), getWorkspace()]);
  return envelope('pack', await packData(), { ws, me });
}

export async function backupEnvelope() {
  const [me, ws, subs] = await Promise.all([getMe(), getWorkspace(), db.listAllSubmissions()]);
  return envelope('backup', {
    matches: subs.filter((s) => s.submittedAt).map(travelling),
    pack: await packData(),
  }, { ws, me });
}

// After a Scout shows their codes or shares the file.
export async function markHandedOver(list) {
  for (const s of list) {
    const now = await db.getSubmission(s.id);
    if (now && now.updatedAt === s.updatedAt) await db.putSubmission({ ...now, handedAt: now.updatedAt });
  }
  await db.setSetting('lastHandoverAt', new Date().toISOString());
}

// ---------- importing ----------

// Matches from another phone (or a backup). → { added, updated, same, skipped, scouts: Set(names) }
export async function importMatches(rawList, { from = null } = {}) {
  const [configs, me, ws] = await Promise.all([allConfigs(), getMe(), getWorkspace()]);
  const result = { added: 0, updated: 0, same: 0, skipped: 0, scouts: new Set() };
  const toSave = [];
  const people = [];
  for (const raw of Array.isArray(rawList) ? rawList : []) {
    const clean = cleanSubmission(raw, configs);
    if (!clean) { result.skipped += 1; continue; }
    const local = await db.getSubmission(clean.id);
    const action = mergeAction(local, clean);
    if (action === 'have') { result.same += 1; continue; }
    const own = clean.scoutId && clean.scoutId === me?.id;
    const sub = refresh(configs[clean.configId], { ...clean, workspaceId: ws?.id ?? clean.workspaceId }, new Date(clean.updatedAt));
    sub.updatedAt = clean.updatedAt; // keep the scout's time, not now
    // My own matches coming back (a restore): they stay mine.
    if (own) sub.handedAt = local?.handedAt ?? null;
    else sub.receivedAt = new Date().toISOString();
    toSave.push(sub);
    if (action === 'add') result.added += 1; else result.updated += 1;
    if (sub.summary?.scout) result.scouts.add(sub.summary.scout);
    if (sub.scoutId && !own) people.push({ id: sub.scoutId, name: sub.summary?.scout ?? from?.name });
  }
  await db.putSubmissions(toSave);
  // A Lead learns who their Scouts are from the matches they hand over.
  if (isLead(me) && people.length) await ensureMembers(people);
  return result;
}

// The Lead's pack on this phone. Keeps who this phone is (me).
export async function applyPack(pack) {
  const { workspace, event, plan, questions, announcements } = pack ?? {};
  if (!workspace?.id) throw new Error('That pack has no group in it.');
  if (event?.event?.key) await saveEventData(event);
  if (plan && workspace.currentEvent?.key) {
    await db.setSetting(`plan:${workspace.currentEvent.key}`, { shifts: plan.shifts ?? [], watches: plan.watches ?? [], updatedAt: plan.updatedAt ?? new Date().toISOString() });
  }
  if (Array.isArray(questions)) await db.setSetting('questions', questions);
  if (Array.isArray(announcements)) await db.setSetting('announcements', announcements);
  await db.setSetting('workspace', { ...workspace, solo: false, packReceivedAt: new Date().toISOString() });
  await db.setSetting('packFrom', workspace.updatedAt ?? null);
  // Matches made before joining belong to this group now.
  for (const s of await db.listAllSubmissions()) {
    if (s.workspaceId !== workspace.id) await db.putSubmission({ ...s, workspaceId: workspace.id });
  }
}

// Is this pack older than what the phone has? (A Scout scanning an old code.)
// (Compared with the last pack this phone took, not its own edits.)
export async function isOlderPack(pack) {
  const [ws, last] = await Promise.all([getWorkspace(), db.getSetting('packFrom')]);
  return Boolean(ws && pack?.workspace?.id === ws.id && last && pack.workspace.updatedAt
    && Date.parse(pack.workspace.updatedAt) < Date.parse(last));
}

export async function setRosterSelf(memberId, name) {
  const ws = await getWorkspace();
  const roster = ws.roster.some((m) => m.id === memberId) ? ws.roster : [...ws.roster, { id: memberId, name }];
  await saveWorkspace({ roster });
}

// A Scout who just took the group pack says who they are on the Lead's list
// (member) or joins as themselves (null). Their own matches and drafts move
// to that name, so assignments and hand-overs line up.
export async function becomeMember(member) {
  const me = await getMe();
  if (!member) {
    await setRosterSelf(me.id, me.name);
    await setMe({ role: 'scout' });
    return;
  }
  const oldId = me.id;
  await setMe({ id: member.id, name: member.name, role: 'scout' });
  if (oldId === member.id) return;
  const retag = (s) => (s && (!s.scoutId || s.scoutId === oldId) ? { ...s, scoutId: member.id } : null);
  const moved = (await db.listAllSubmissions()).map(retag).filter(Boolean);
  if (moved.length) await db.putSubmissions(moved);
  for (const slot of ['current', 'second']) {
    const d = retag(await db.getDraft(slot));
    if (d) await db.putDraft(d, slot);
  }
}
