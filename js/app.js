// App start-up: theme, service worker, and a tiny router.
//
// Routing uses the part of the URL after "#":
//   #welcome  #home  #match  #match/<id>  #saved  #teams  #team/<number>
//   #checks  #assign  #group  #group/settings  #event  #questions
//   #announcements  #share  #collect  #settings
// Hash routing needs no server setup, so it works anywhere and offline.
//
// There are no accounts: who you are and your group live on this phone
// (js/workspace.js). Phones swap data by QR code or file (js/exchange.js).

import { getSetting, requestPersistentStorage } from './db.js';
import { setThemeColor, applyTheme, h, topbar, tabBar } from './ui.js';
import { getMe, getWorkspace, isLead, canSeeAll } from './workspace.js';
import { useToken } from './robotevents.js';
import { noteVisit, backHref, backLinksUseHistory, replaceWith } from './nav.js';
import { listenForInstall } from './install.js';

const root = document.getElementById('app');

// route → [file in js/screens/, exported function]. Loaded when first opened
// (all of them are cached by the service worker, so this works offline).
const ROUTES = {
  welcome: ['welcome', 'renderWelcome'],
  home: ['home', 'renderHome'],
  match: ['match', 'renderMatch'],
  saved: ['saved', 'renderSaved'],
  settings: ['settings', 'renderSettings'],
  teams: ['teams', 'renderTeams'],
  team: ['teams', 'renderTeam'],
  checks: ['checks', 'renderChecks'],
  assign: ['assign', 'renderAssign'],
  group: ['group', 'renderGroup'],
  event: ['event', 'renderEvent'],
  questions: ['questions', 'renderQuestions'],
  announcements: ['announce', 'renderAnnouncements'],
  share: ['share', 'renderShare'],
  collect: ['collect', 'renderCollect'],
};

// Screens that work before this phone has a group.
const NO_GROUP_NEEDED = ['welcome', 'collect', 'settings'];

let cleanup = null;

// quiet: a redraw of the same screen (new data arrived): keep the scroll
// position and focus where they are.
async function route(opts = {}) {
  const quiet = opts.quiet === true;
  const [name = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  const param = rest.length ? decodeURIComponent(rest.join('/')) : undefined;

  const [me, ws] = await Promise.all([getMe(), getWorkspace()]);
  const ready = Boolean(me && ws);
  if (!ready && !NO_GROUP_NEEDED.includes(name)) return replaceWith('#welcome');
  if (ready && name === 'welcome') return replaceWith('#home');

  const target = ROUTES[name || 'home'];
  cleanup?.();
  cleanup = null;
  setThemeColor(null);
  noteVisit(location.hash || '#home');
  const scrollY = window.scrollY;
  try {
    let render = notFound;
    if (target) {
      const mod = await import(`./screens/${target[0]}.js`);
      render = mod[target[1]];
    }
    const view = await render({ param, me, ws });
    if (ready) addTabBar(view.el, name || 'home', me, ws, param);
    const swap = () => root.replaceChildren(view.el);
    if (!quiet && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await document.startViewTransition(swap).updateCallbackDone;
    } else swap();
    cleanup = view.cleanup ?? null;
    if (quiet) window.scrollTo(0, scrollY);
    else {
      window.scrollTo(0, 0);
      root.querySelector('h1')?.focus({ preventScroll: true });
    }
  } catch (err) {
    console.error(err);
    // Never a dead end: say what happened and offer a way out.
    root.replaceChildren(h('div', { class: 'screen' },
      topbar('Something went wrong', backHref('#home')),
      h('main', { class: 'content' },
        h('p', { class: 'plain' }, 'Your saved matches are safe on this phone. Go back, go home, or reload the app.'),
        h('details', { class: 'plain crash-detail' }, h('summary', {}, 'Details for whoever fixes the app'), h('p', {}, err.message)),
        h('div', { class: 'actions crash-actions' },
          h('a', { class: 'pill block', href: '#home' }, 'Back to home'),
          h('button', { class: 'pill secondary block', type: 'button', onclick: () => location.reload() }, 'Reload')))));
    root.querySelector('h1')?.focus();
  }
}

function notFound() {
  return { el: h('div', { class: 'screen' },
    topbar('Page not found', backHref('#home')),
    h('main', { class: 'content' },
      h('p', { class: 'plain' }, 'That link doesn’t go anywhere in Vertex Scout. Your matches are safe on this phone.'),
      h('div', { class: 'actions crash-actions' }, h('a', { class: 'pill block', href: '#home' }, 'Back to home')))) };
}

// Which tab each screen belongs to. Screens not listed (a match being
// scouted, the welcome) have no tab bar.
const TAB_OF = {
  home: 'home', settings: 'home', announcements: 'home',
  saved: 'matches', share: 'matches', collect: 'matches',
  teams: 'teams', team: 'teams', checks: 'teams',
  assign: 'plan',
  group: 'group', event: 'group', questions: 'group',
};
const ROOTS = ['#home', '#saved', '#teams', '#assign', '#group'];

// The tab bar goes in a dock at the bottom, under the screen's own footer
// (save status, "Resume your match"), so both stay in reach.
function addTabBar(screen, name, me, ws, param) {
  // The group code is the Group tab's, even though it shares the share screen.
  const tab = name === 'share' && param === 'pack' ? 'group' : TAB_OF[name];
  if (!tab || !screen.classList.contains('screen')) return;
  const dock = h('div', { class: 'dock' });
  for (const el of [...screen.children]) if (el.matches('.bottombar, .now-bar')) dock.append(el);
  dock.append(tabBar(tab, { lead: isLead(me), teams: canSeeAll(me, ws) }));
  screen.append(dock);
  // A tab's own screen has nothing to go back to: the tab bar is the way around.
  if (ROOTS.includes(location.hash || '#home')) screen.querySelector('.topbar > a.icon-btn[aria-label="Back"]')?.remove();
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    // "./sw.js" (not "/sw.js") so it also works in a sub-folder.
    await navigator.serviceWorker.register('./sw.js');
  } catch (err) {
    console.warn('Service worker not registered:', err);
  }
}

applyTheme((await getSetting('theme')) ?? 'system');
useToken(() => getSetting('reToken'));
listenForInstall();
window.addEventListener('hashchange', () => route());
document.addEventListener('click', backLinksUseHistory);
route();
registerServiceWorker();
requestPersistentStorage();

// Signal came back: screens that offer a download can say so.
window.addEventListener('online', () => {
  const name = location.hash.replace(/^#\/?/, '').split('/')[0] || 'home';
  if (['home', 'event', 'group'].includes(name)) route({ quiet: true });
});
window.addEventListener('vx-redraw', () => route({ quiet: true }));
