// Installing the app from the website (free, no app store): its own
// home-screen icon, full screen, and it opens with no signal.
//
//   Android (Chrome): the browser offers an install window, kept here so our
//   own button can open it.
//   iPhone (Safari): no install window exists: Share → Add to Home Screen.
//   A computer: both sets of steps (scouting happens on phones).

import { h, icon } from './ui.js';
import { getSetting, setSetting } from './db.js';

let promptEvent = null;

export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptEvent = e;
    window.dispatchEvent(new Event('vx-installable'));
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    document.querySelectorAll('.install-tip').forEach((el) => el.remove());
  });
}

export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ua = () => navigator.userAgent;
const isIphone = () => /iphone|ipad|ipod/i.test(ua()) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(ua());

const step = (...words) => h('li', {}, h('span', {}, ...words));
const IPHONE = () => [
  step('Tap ', h('span', { class: 'install-glyph' }, icon('share', 18), 'Share'), ' in Safari'),
  step('Tap ', h('strong', {}, 'Add to Home Screen'), ', then ', h('strong', {}, 'Add')),
  step('Open ', h('strong', {}, 'Vertex Scout'), ' from your home screen'),
];
const ANDROID = () => [
  step('Tap ', h('span', { class: 'install-glyph' }, icon('more', 18), 'menu'), ' at the top right of Chrome'),
  step('Tap ', h('strong', {}, 'Install app'), ' (or ', h('strong', {}, 'Add to Home screen'), ')'),
  step('Open ', h('strong', {}, 'Vertex Scout'), ' from your home screen'),
];

// The tip, or null. first: the big one on the welcome screen.
// dismissible: shows "Not now", remembered on this phone.
export async function installTip({ first = false, dismissible = false } = {}) {
  if (isInstalled()) return null;
  if (dismissible && await getSetting('installTipHidden')) return null;
  const body = h('div', { class: 'install-body' });
  const tip = h('section', { class: `install-tip${first ? ' first' : ''}`, 'aria-labelledby': 'install-h' },
    h('h2', { id: 'install-h' }, icon('install', 22), first ? 'Put it on your home screen first' : 'Install Vertex Scout'),
    body);
  const lede = 'Free, no app store. It gets its own icon and opens with no signal at all.';
  const notNow = () => (dismissible ? h('button', { class: 'link-btn', type: 'button', onclick: async () => {
    await setSetting('installTipHidden', true);
    tip.remove();
  } }, 'Not now') : null);
  const steps = (list) => h('ol', { class: 'install-steps' }, list);
  const draw = () => {
    if (promptEvent) {
      const btn = h('button', { class: `pill${first ? ' big block' : ''}`, type: 'button' }, icon('install', 22), 'Install the app');
      btn.addEventListener('click', async () => {
        const event = promptEvent;
        promptEvent = null;
        event.prompt();
        const { outcome } = await event.userChoice;
        if (outcome === 'accepted') tip.remove(); else draw();
      });
      body.replaceChildren(h('p', { class: 'install-lede' }, lede), h('div', { class: 'install-actions' }, btn, notNow()));
    } else if (isIphone()) {
      body.replaceChildren(h('p', { class: 'install-lede' }, lede), steps(IPHONE()), h('div', { class: 'install-actions' }, notNow()));
    } else if (isAndroid()) {
      body.replaceChildren(h('p', { class: 'install-lede' }, lede), steps(ANDROID()), h('div', { class: 'install-actions' }, notNow()));
    } else {
      body.replaceChildren(
        h('p', { class: 'install-lede' }, `${lede} Open this page on your phone, then:`),
        h('div', { class: 'install-both' },
          h('div', {}, h('h3', {}, 'iPhone (Safari)'), steps(IPHONE())),
          h('div', {}, h('h3', {}, 'Android (Chrome)'), steps(ANDROID()))),
        h('div', { class: 'install-actions' }, notNow()));
    }
  };
  draw();
  window.addEventListener('vx-installable', draw, { once: true });
  return tip;
}
