// Handing data to another phone with no signal: a few QR codes that cycle
// by themselves, or a file (AirDrop, Quick Share, a cable).
//   #share        – a Scout's matches the Lead doesn't have yet
//   #share/all    – all of their matches at this event
//   #share/pack   – the Lead's group code (event, schedule, plan, questions)

import { backHref, returnTo } from '../nav.js';
import { h, icon, keepScreenOn, topbar, emptyState, toast, plural } from '../ui.js';
import { isLead } from '../workspace.js';
import { myMatchesForHandover, matchesEnvelope, packEnvelope, markHandedOver } from '../exchange.js';
import { toQrTexts, fileName } from '../transfer.js';
import { qrSvg } from '../qr.js';
import { shareOrSave } from '../export.js';
import { matchCode } from '../submissions.js';
import { setSetting } from '../db.js';

const ADVANCE_MS = 1100;

export async function renderShare({ param, me, ws }) {
  if (param === 'pack') return sharePack(me, ws);
  const { list, waiting } = await myMatchesForHandover({ all: param === 'all' });
  if (!list.length) {
    return { el: h('div', { class: 'screen' }, topbar('Hand over', backHref('#saved')), h('main', { class: 'content' },
      emptyState('No matches to hand over', 'Matches you save show up here, ready for your Lead.',
        h('a', { class: 'pill', href: '#match' }, 'Scout a match')))) };
  }
  const env = await matchesEnvelope(list);
  const codes = await toQrTexts(env);
  const codes6 = list.slice(0, 6).map((s) => `${matchCode(s.summary)} ${s.summary?.team ?? ''}`.trim()).join(', ');

  const done = h('button', { class: 'pill block', type: 'button' }, icon('check', 20), 'My Lead got them');
  done.addEventListener('click', async () => {
    await markHandedOver(list);
    toast(`${plural(list.length, 'match', 'matches')} marked as handed over`);
    returnTo('#saved');
  });
  const fileBtn = h('button', { class: 'pill secondary block', type: 'button' }, icon('share', 20), 'Send as a file instead');
  fileBtn.addEventListener('click', async () => {
    const r = await shareOrSave(fileName(env, me), JSON.stringify(env));
    if (r !== 'cancelled') toast(r === 'shared' ? 'Sent. Tap “My Lead got them” once they have it.' : 'File saved. Send it to your Lead.');
  });
  const { el: player, cleanup } = qrPlayer(codes);
  const el = h('div', { class: 'screen' },
    topbar('Hand over matches', backHref('#saved')),
    h('main', { class: 'content qr-show' },
      h('p', { class: 'qr-lede' }, waiting
        ? `${plural(list.length, 'match', 'matches')} your Lead doesn’t have yet`
        : `All ${plural(list.length, 'match', 'matches')} you saved at this event`),
      h('p', { class: 'plain qr-what' }, `${codes6}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`),
      player,
      h('p', { class: 'plain qr-help' }, 'Turn your brightness up. Your Lead scans these from Matches → Collect. Keep the codes showing until they’ve got every one.'),
      h('div', { class: 'actions' }, done, fileBtn,
        waiting ? h('a', { class: 'link-btn', href: '#share/all' }, 'Show all my matches at this event instead') : null)));
  return { el, cleanup };
}

async function sharePack(me, ws) {
  if (!isLead(me)) {
    return { el: h('div', { class: 'screen' }, topbar('Group code', backHref('#group')), h('main', { class: 'content' },
      emptyState('Only your Lead has the group code', 'Scan theirs from Collect to get the event and your assignments.',
        h('a', { class: 'pill', href: '#collect' }, 'Scan it')))) };
  }
  const env = await packEnvelope();
  const codes = await toQrTexts(env);
  await setSetting('packShownAt', ws.updatedAt ?? new Date().toISOString());
  const fileBtn = h('button', { class: 'pill secondary block', type: 'button' }, icon('share', 20), 'Send as a file instead');
  fileBtn.addEventListener('click', async () => {
    const r = await shareOrSave(fileName(env, me), JSON.stringify(env));
    if (r !== 'cancelled') toast(r === 'shared' ? 'Sent.' : 'File saved. Send it to your scouts.');
  });
  const { el: player, cleanup } = qrPlayer(codes);
  const facts = [
    ws.currentEvent ? ws.currentEvent.name : 'no event picked yet',
    plural((ws.roster ?? []).length, 'person', 'people'),
  ];
  const el = h('div', { class: 'screen' },
    topbar('Group code', backHref('#group')),
    h('main', { class: 'content qr-show' },
      h('p', { class: 'qr-lede' }, ws.name ?? 'Your group'),
      h('p', { class: 'plain qr-what' }, facts.join(' · ')),
      player,
      h('p', { class: 'plain qr-help' }, 'Scouts scan this from Collect (or Welcome → I’m a scout). It brings the event, schedule, your plan, questions and announcements. Show it again after you change the plan.'),
      h('div', { class: 'actions' }, fileBtn)));
  return { el, cleanup };
}

// A QR code that steps through the codes by itself, with pause and arrows.
// Returns { el, cleanup }.
function qrPlayer(codes) {
  let i = 0;
  let playing = codes.length > 1;
  let timer = null;
  const frame = h('div', { class: 'qr-frame' });
  const count = h('p', { class: 'qr-count num', 'aria-live': 'polite' });
  const dots = codes.length > 1 ? h('div', { class: 'qr-dots', 'aria-hidden': 'true' }, codes.map(() => h('span'))) : null;
  const draw = () => {
    const svg = qrSvg(codes[i]);
    svg.setAttribute('aria-label', `QR code ${i + 1} of ${codes.length}`);
    frame.replaceChildren(svg);
    count.textContent = codes.length > 1 ? `Code ${i + 1} of ${codes.length}` : 'One code';
    dots?.querySelectorAll('span').forEach((d, k) => d.classList.toggle('on', k === i));
  };
  const step = (d) => { i = (i + d + codes.length) % codes.length; draw(); };
  const pause = h('button', { class: 'pill secondary', type: 'button', onclick: () => play(!playing) });
  const play = (on) => {
    playing = on;
    clearInterval(timer);
    if (on) timer = setInterval(() => step(1), ADVANCE_MS);
    pause.replaceChildren(icon(on ? 'pause' : 'play', 22), h('span', {}, on ? 'Pause' : 'Play'));
    count.setAttribute('aria-live', on ? 'off' : 'polite');
  };
  const controls = codes.length > 1 ? h('div', { class: 'qr-controls' },
    h('button', { class: 'pill secondary', type: 'button', 'aria-label': 'Previous code', onclick: () => { play(false); step(-1); } }, icon('back', 22)),
    pause,
    h('button', { class: 'pill secondary', type: 'button', 'aria-label': 'Next code', onclick: () => { play(false); step(1); } }, icon('next', 22))) : null;
  draw();
  if (codes.length > 1) play(true);
  const release = keepScreenOn();
  return { el: h('div', { class: 'qr-player' }, frame, dots, count, controls), cleanup: () => { clearInterval(timer); release(); } };
}
