// Service worker: the part that makes the app open with no signal at all.
//
// It sits between the app and the network. Every request for one of the
// app's own files is answered from a local cache, so after the first visit
// the app starts in airplane mode.
//
//   install  – on the first visit, download every app file into a cache
//   activate – delete caches left by older versions
//   fetch    – app files: cache first. /api/ (VEX Events): always network.
//
// Shipping an update: change files, bump VERSION. Phones fetch the new files
// the next time they're online and use them from the next launch.

const VERSION = 'v6';
const CACHE = `vertex-scout-${VERSION}`;
const DEV = ['localhost', '127.0.0.1'].includes(self.location.hostname);

// Every file the app needs. Paths are relative to this file. If you add a
// file to the app, add it here too (tests/app-files.test.js checks).
const APP_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/db.js',
  'js/ui.js',
  'js/nav.js',
  'js/config.js',
  'js/scoring.js',
  'js/submissions.js',
  'js/fields.js',
  'js/schedule.js',
  'js/workspace.js',
  'js/events.js',
  'js/robotevents.js',
  'js/manual-event.js',
  'js/assignments.js',
  'js/team-stats.js',
  'js/data-checks.js',
  'js/custom-rules.js',
  'js/announcements.js',
  'js/transfer.js',
  'js/exchange.js',
  'js/qr.js',
  'js/now-scouting.js',
  'js/install.js',
  'js/export.js',
  'js/screens/welcome.js',
  'js/screens/home.js',
  'js/screens/match.js',
  'js/screens/saved.js',
  'js/screens/teams.js',
  'js/screens/checks.js',
  'js/screens/assign.js',
  'js/screens/group.js',
  'js/screens/event.js',
  'js/screens/questions.js',
  'js/screens/announce.js',
  'js/screens/share.js',
  'js/screens/collect.js',
  'js/screens/settings.js',
  'vendor/qrcode-generator-2.0.4.mjs',
  'vendor/jsqr-1.4.0.js',
  'configs/index.json',
  'configs/v5rc-2026-override.json',
  'img/override-field.jpg',
  'img/logo.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-48.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's HTTP cache, so the stored files are fresh.
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(APP_FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith('vertex-scout-') && key !== CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Another site (none today): leave it to the browser.
  if (url.origin !== self.location.origin) return;

  // Event data from VEX Events: always the network. The app keeps its own
  // copy of the event on the phone, so this never needs the cache.
  if (url.pathname.includes('/api/')) return;

  // Opening the app (any page load) always gets the cached index.html, so it
  // starts even in airplane mode.
  if (request.mode === 'navigate') {
    if (DEV) {
      event.respondWith(fetch(request).catch(() => caches.match('index.html')));
      return;
    }
    event.respondWith(caches.match('index.html').then((cached) => cached || fetch(request)));
    return;
  }

  // On a developer's computer: network first, so edits show on reload
  // (the cache still answers when the dev server is stopped).
  if (DEV) {
    event.respondWith(fetch(request).catch(() => caches.match(request, { ignoreSearch: true })));
    return;
  }

  // Everything else: cache first, network as a fallback.
  event.respondWith(caches.match(request, { ignoreSearch: true }).then((cached) => cached || fetch(request)));
});
