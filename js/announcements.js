// Announcements and custom questions: written by the Lead on their phone,
// carried to Scouts in the group pack, kept on every phone for offline use.
//
//   announcements      – [{ id, body, author_id, author_name, created_at }] newest first
//   announcementsSeen  – when this phone last opened the list (for "unread")
//   questions          – [{ id, config_id, section, type, label, options, position, created_at, hidden_at }]
//
// The rules (unread, wording) are pure functions at the bottom.

import { getSetting, setSetting } from './db.js';
import { saveWorkspace } from './workspace.js';

// ---------- announcements ----------
export const cachedAnnouncements = async () => (await getSetting('announcements')) ?? [];
export const lastSeen = () => getSetting('announcementsSeen');
export const markSeen = (at) => setSetting('announcementsSeen', at);

export async function postAnnouncement(me, body) {
  const list = await cachedAnnouncements();
  const item = { id: crypto.randomUUID(), body: body.trim(), author_id: me.id, author_name: me.name, created_at: new Date().toISOString() };
  await setSetting('announcements', [item, ...list].slice(0, 50));
  await saveWorkspace({});
  return item;
}

export async function removeAnnouncement(id) {
  await setSetting('announcements', (await cachedAnnouncements()).filter((a) => a.id !== id));
  await saveWorkspace({});
}

export async function restoreAnnouncement(item) {
  const list = (await cachedAnnouncements()).filter((a) => a.id !== item.id);
  await setSetting('announcements', [item, ...list].sort((a, b) => b.created_at.localeCompare(a.created_at)));
  await saveWorkspace({});
}

// ---------- custom questions ----------
export const cachedQuestions = async () => (await getSetting('questions')) ?? [];

export async function addQuestion(configId, { section, type, label, options }) {
  const list = await cachedQuestions();
  const q = {
    id: crypto.randomUUID(), config_id: configId, section, type, label: label.trim(),
    options: type === 'choice' ? options : null,
    position: list.filter((x) => x.section === section).length,
    created_at: new Date().toISOString(), hidden_at: null,
  };
  await setSetting('questions', [...list, q]);
  await saveWorkspace({});
  return q;
}

export async function setQuestionHidden(id, hidden) {
  const list = await cachedQuestions();
  await setSetting('questions', list.map((q) => (q.id === id ? { ...q, hidden_at: hidden ? new Date().toISOString() : null } : q)));
  await saveWorkspace({});
}

// ---------- rules (pure) ----------
export const MAX_LENGTH = 280;

export function checkBody(text) {
  const body = String(text ?? '').trim();
  if (!body) return 'Write the announcement first.';
  if (body.length > MAX_LENGTH) return `Keep it to ${MAX_LENGTH} characters (it’s ${body.length}).`;
  return null;
}

// Not seen yet: newer than when this phone last looked, and not written by
// me. A phone that never opened the list only counts the last day.
export const NEW_FOR_NEWCOMERS_MS = 24 * 60 * 60 * 1000;
export function unread(list, lastSeenAt, myId, now = Date.now()) {
  const since = lastSeenAt ? Date.parse(lastSeenAt) : now - NEW_FOR_NEWCOMERS_MS;
  return list.filter((a) => a.author_id !== myId && Date.parse(a.created_at) > since);
}

// "10:42 AM" today, "Tue 10:42 AM" this week, "Oct 18" before that.
export function whenLabel(iso, now = new Date()) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return time;
  const days = (now - d) / 86400000;
  if (days < 6) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
