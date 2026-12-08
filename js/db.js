// On-device storage with IndexedDB (no library).
//
// IndexedDB, not localStorage: it holds real objects, far more data, and it's
// what installed web apps are expected to use (and what the browser protects
// when we ask for persistent storage).
//
// Three object stores:
//   submissions – saved matches, keyed by submission.id
//   drafts      – the match being scouted right now, saved on every tap
//                 ('current', plus 'second' when watching two teams at once)
//   settings    – small key/value things: this device, the team workspace,
//                 event copies, the plan, theme…

const DB_NAME = 'vertex-scout';
const DB_VERSION = 1;

let dbPromise;

function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (event.oldVersion < 1) {
        db.createObjectStore('submissions', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
        db.createObjectStore('drafts');
        db.createObjectStore('settings');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => console.warn('Close other Vertex Scout tabs to finish updating.');
  });
  return dbPromise;
}

// One request inside a transaction; resolves once the data is really written
// (transaction "complete"), not just queued.
async function run(storeName, mode, makeRequest) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = makeRequest(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---------- saved matches ----------
// A deleted one is kept (with deletedAt) so the delete can travel to other
// phones in the next hand-over, but it's never shown.
export const putSubmission = (sub) => run('submissions', 'readwrite', (s) => s.put(sub));
export const getSubmission = (id) => run('submissions', 'readonly', (s) => s.get(id));
export const removeSubmission = (id) => run('submissions', 'readwrite', (s) => s.delete(id));

export async function listAllSubmissions() {
  const all = await run('submissions', 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)); // newest first
}
export async function listSubmissions() {
  return (await listAllSubmissions()).filter((s) => !s.deletedAt);
}
export const countSubmissions = async () => (await listSubmissions()).length;

export async function deleteSubmission(id) {
  const sub = await getSubmission(id);
  if (!sub) return;
  const now = new Date().toISOString();
  await putSubmission({ ...sub, deletedAt: now, updatedAt: now });
}

// Many at once (an import), in one transaction.
export async function putSubmissions(subs) {
  if (!subs.length) return;
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('submissions', 'readwrite');
    const store = tx.objectStore('submissions');
    for (const s of subs) store.put(s);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---------- drafts ----------
export const getDraft = (slot = 'current') => run('drafts', 'readonly', (s) => s.get(slot));
export const putDraft = (sub, slot = 'current') => run('drafts', 'readwrite', (s) => s.put(sub, slot));
export const clearDraft = (slot = 'current') => run('drafts', 'readwrite', (s) => s.delete(slot));

// Swap the two drafts (the two-team switch on the match screen).
export async function swapDrafts() {
  const [a, b] = await Promise.all([getDraft('current'), getDraft('second')]);
  if (!b) return;
  await putDraft(b, 'current');
  await putDraft(a, 'second');
}

// The current draft is done (saved or discarded): the waiting one moves up.
export async function finishDraft() {
  const second = await getDraft('second');
  await clearDraft('second');
  if (second) await putDraft(second, 'current');
  else await clearDraft('current');
  return second ?? null;
}

// ---------- settings ----------
export const getSetting = (key) => run('settings', 'readonly', (s) => s.get(key));
export const setSetting = (key, value) => run('settings', 'readwrite', (s) => s.put(value, key));
export const deleteSetting = (key) => run('settings', 'readwrite', (s) => s.delete(key));
export const settingKeys = () => run('settings', 'readonly', (s) => s.getAllKeys());

// Wipe everything on this phone (Settings → Reset).
export async function wipeEverything() {
  for (const store of ['submissions', 'drafts', 'settings']) {
    await run(store, 'readwrite', (s) => s.clear());
  }
}

// Ask the browser not to clear our data when the phone runs low on space.
// It may say no; the data is saved either way.
export async function requestPersistentStorage() {
  if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
    return navigator.storage.persist();
  }
  return navigator.storage?.persisted?.() ?? false;
}
