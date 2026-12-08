// Your scouting group, kept entirely on this phone (no accounts, no server).
//
// Copies in IndexedDB settings (js/db.js):
//   me        – this phone's person: { id, name, role: 'lead' | 'scout' }
//   workspace – the group: { id, teamNumber, program, name, configId,
//               settings, roster: [{ id, name }], currentEvent, updatedAt }
//
// The Lead's phone is where the plan lives. It reaches Scouts' phones as a
// "group pack" (QR codes or a file, js/exchange.js); Scouts' matches reach
// the Lead the same way. So everything works with no signal at all.

import { getSetting, setSetting } from './db.js';
import { normalizeTeam } from './submissions.js';

export const PROGRAMS = ['V5RC'];
export const DEFAULT_CONFIG = { V5RC: 'v5rc-2026-override' };

// How a group scouts. Leads change these; they travel in the group pack.
export const DEFAULT_SETTINGS = {
  scoutsSeeAll: false,       // Scouts see the Teams table and everyone's matches
  leadsCanEdit: true,        // a Lead may edit a Scout's match on the Lead's phone
  twoTeams: true,            // a Scout may be assigned two teams in one match
  teamsSort: 'avg',          // the Teams table's starting sort
  checkSensitivity: 'normal',
  hiddenFields: [],          // game questions this group doesn't use
};

// ---------- this phone's person ----------
export const getMe = async () => (await getSetting('me')) ?? null;
export async function setMe(patch) {
  const me = { ...(await getMe()), ...patch };
  await setSetting('me', me);
  return me;
}

export const isLead = (me) => me?.role === 'lead';

// ---------- the group ----------
export const getWorkspace = async () => (await getSetting('workspace')) ?? null;

export async function saveWorkspace(patch) {
  const ws = { ...(await getWorkspace()), ...patch, updatedAt: new Date().toISOString() };
  await setSetting('workspace', ws);
  return ws;
}

export const settingsOf = (ws) => ({ ...DEFAULT_SETTINGS, ...(ws?.settings ?? {}) });
export const canSeeAll = (me, ws) => isLead(me) || settingsOf(ws).scoutsSeeAll === true;

// "V5RC 1234A"
export const groupLabel = (ws) => (ws ? `${ws.program} ${ws.teamNumber}` : '');

export async function setGroupSetting(key, value) {
  const ws = await getWorkspace();
  return saveWorkspace({ settings: { ...settingsOf(ws), [key]: value } });
}

// Checks the "set up your group" form: { field: message } for each problem.
export function checkNewGroup({ teamNumber, name, myName }) {
  const errors = {};
  const team = normalizeTeam(teamNumber);
  if (!team || !/^[0-9]{1,5}[A-Z]{0,2}$|^[A-Z]{2,6}[0-9]{0,2}$/.test(team)) errors.teamNumber = 'Enter your team number, like 1234A.';
  if (String(name ?? '').trim().length > 60) errors.name = 'Keep the name under 60 characters.';
  const me = String(myName ?? '').trim();
  if (!me) errors.myName = 'Enter your name, as your team knows you.';
  else if (me.length > 40) errors.myName = 'Keep your name under 40 characters.';
  return errors;
}

// A Lead starts a group on this phone.
export async function createGroup({ teamNumber, name, myName, program = 'V5RC' }) {
  const myId = crypto.randomUUID();
  const team = normalizeTeam(teamNumber);
  const ws = {
    id: crypto.randomUUID(),
    teamNumber: team,
    program,
    name: String(name ?? '').trim() || `Team ${team}`,
    configId: DEFAULT_CONFIG[program],
    settings: { ...DEFAULT_SETTINGS },
    roster: [{ id: myId, name: myName.trim(), lead: true }],
    currentEvent: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await setSetting('workspace', ws);
  await setSetting('me', { id: myId, name: myName.trim(), role: 'lead' });
  return ws;
}

// A Scout before they have their Lead's pack: just themselves.
export async function startSolo({ myName, teamNumber }) {
  const myId = crypto.randomUUID();
  const team = normalizeTeam(teamNumber) ?? '';
  await setSetting('workspace', {
    id: crypto.randomUUID(), teamNumber: team, program: 'V5RC', name: team ? `Team ${team}` : 'My scouting',
    configId: DEFAULT_CONFIG.V5RC, settings: { ...DEFAULT_SETTINGS }, roster: [{ id: myId, name: myName.trim() }],
    currentEvent: null, solo: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  await setSetting('me', { id: myId, name: myName.trim(), role: 'scout' });
}

// ---------- the roster (the Lead's list of Scouts) ----------

export async function addMember(name) {
  const ws = await getWorkspace();
  const member = { id: crypto.randomUUID(), name: name.trim() };
  await saveWorkspace({ roster: [...(ws.roster ?? []), member] });
  return member;
}

export async function renameMember(id, name) {
  const ws = await getWorkspace();
  await saveWorkspace({ roster: ws.roster.map((m) => (m.id === id ? { ...m, name: name.trim() } : m)) });
  const me = await getMe();
  if (me?.id === id) await setMe({ name: name.trim() });
}

export async function removeMember(id) {
  const ws = await getWorkspace();
  await saveWorkspace({ roster: ws.roster.filter((m) => m.id !== id) });
}

// Someone whose matches just arrived but who isn't on the list yet: add them,
// so their name shows and the Lead can assign them.
export async function ensureMembers(people) {
  const ws = await getWorkspace();
  if (!ws) return;
  const roster = [...(ws.roster ?? [])];
  let changed = false;
  for (const { id, name } of people) {
    if (!id || roster.some((m) => m.id === id)) continue;
    roster.push({ id, name: (name || 'Scout').slice(0, 40) });
    changed = true;
  }
  if (changed) await saveWorkspace({ roster });
}

export const memberName = (ws, id) => ws?.roster?.find((m) => m.id === id)?.name ?? null;

// Members sorted for display: the Lead(s) first, then by name.
export const sortMembers = (members) => [...members].sort((a, b) =>
  (Boolean(b.lead) - Boolean(a.lead)) || String(a.name).localeCompare(String(b.name)));
