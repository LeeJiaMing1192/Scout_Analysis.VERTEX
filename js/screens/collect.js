// Collect (#collect): scan another phone's QR codes, or open its file.
//   – a Scout's matches   → saved on this phone (a Lead collecting)
//   – the Lead's group code → this phone joins the group (a Scout)
//   – a backup            → its matches come back
// No signal needed for any of it.

import { backHref } from '../nav.js';
import { h, icon, buzz, keepScreenOn, topbar, sheet, plural, confirmDialog } from '../ui.js';
import { getMe, getWorkspace, isLead, sortMembers } from '../workspace.js';
import { importMatches, applyPack, isOlderPack, becomeMember } from '../exchange.js';
import { Collector, readFileEnvelope } from '../transfer.js';
import { startScanner, cameraProblem } from '../qr.js';
import { pickFile } from '../export.js';

export async function renderCollect({ me, ws }) {
  me ??= await getMe();
  ws ??= await getWorkspace();
  if (!me) {
    location.replace('#welcome');
    return { el: h('div') };
  }
  const lead = isLead(me);
  const collector = new Collector();
  const video = h('video', { class: 'qr-video', 'aria-hidden': 'true' });
  const status = h('p', { class: 'qr-status', role: 'status' }, lead ? 'Scan a scout’s codes. Every match saves on this phone.' : 'Scan your Lead’s group code.');
  const problem = h('p', { class: 'qr-problem', role: 'alert', hidden: true });
  const progress = h('div', { class: 'qr-progress', hidden: true }, h('span'));
  const results = h('ul', { class: 'qr-tally', 'aria-label': 'Received' });
  let problemTimer = null;
  const showProblem = (text) => {
    problem.replaceChildren(icon('alert', 20), h('span', {}, text));
    problem.hidden = false;
    buzz([90, 60, 90]);
    clearTimeout(problemTimer);
    problemTimer = setTimeout(() => { problem.hidden = true; }, 6000);
  };
  const lastProblem = new Map();
  let handling = false;

  async function onText(text) {
    if (handling) return;
    const r = await collector.add(text);
    if (r.state === 'repeat') return;
    if (r.state === 'error') {
      if (Date.now() - (lastProblem.get(r.error) ?? 0) > 5000) { lastProblem.set(r.error, Date.now()); showProblem(r.error); }
      return;
    }
    buzz();
    progress.hidden = r.state === 'done';
    progress.firstChild.style.width = `${Math.round((100 * r.have) / r.n)}%`;
    if (r.state === 'piece') {
      status.textContent = `Got ${r.have} of ${r.n} codes. Keep the camera on their screen.`;
      return;
    }
    handling = true;
    try { await handle(r.env); } finally { handling = false; }
  }

  async function handle(env) {
    const who = env.from?.name ?? 'another phone';
    if (env.kind === 'matches' || env.kind === 'backup') {
      if (env.ws?.id && ws?.id && env.ws.id !== ws.id && !ws.solo && env.kind === 'matches') {
        const ok = await confirmDialog({ title: 'From a different group', body: `These matches come from ${env.ws.name ?? 'another group'}. Keep them on this phone anyway?`, confirmLabel: 'Keep them', danger: false });
        if (!ok) return;
      }
      const list = env.kind === 'backup' ? env.data?.matches : env.data;
      const r = await importMatches(list, { from: env.from });
      const text = `${who}: ${plural(r.added, 'new match', 'new matches')}${r.updated ? `, ${r.updated} updated` : ''}${r.same ? `, ${r.same} already here` : ''}${r.skipped ? `, ${r.skipped} unreadable` : ''}`;
      status.textContent = `${text}. Next phone.`;
      results.prepend(h('li', {}, icon('check', 18), h('span', { class: 'qr-tally-name' }, text)));
      return;
    }
    if (env.kind === 'pack') {
      if (lead) {
        showProblem(env.ws?.id === ws?.id ? 'That’s your own group code.' : 'This phone is a Lead’s. To join another group as a scout, erase it in Settings first.');
        return;
      }
      if (await isOlderPack(env.data)) {
        const ok = await confirmDialog({ title: 'That code is older', body: 'This phone already has a newer group code from your Lead. Use the older one anyway?', confirmLabel: 'Use it anyway', danger: false });
        if (!ok) return;
      }
      const member = await whoAreYou(env.data.workspace, me);
      if (member === undefined) return; // closed the question
      await applyPack(env.data);
      await becomeMember(member);
      stopCamera();
      status.textContent = `You’re in ${env.data.workspace.name ?? 'the group'}.`;
      location.hash = '#home';
    }
  }

  // ---------- camera ----------
  const startBtn = h('button', { class: 'pill big', type: 'button' }, icon('camera', 22), 'Start the camera');
  const holder = h('div', { class: 'qr-camera waiting' }, startBtn);
  let stop = null;
  let release = null;
  let left = false;
  function stopCamera() {
    stop?.();
    stop = null;
    release?.();
    release = null;
  }
  startBtn.addEventListener('click', async () => {
    try {
      holder.classList.remove('waiting');
      holder.replaceChildren(video, h('div', { class: 'qr-aim', 'aria-hidden': 'true' }));
      stop = await startScanner(video, onText);
      if (left) { stopCamera(); return; }
      release = keepScreenOn();
    } catch (err) {
      holder.classList.add('waiting');
      holder.replaceChildren(startBtn);
      showProblem(cameraProblem(err));
    }
  });

  const fileBtn = h('button', { class: 'pill secondary block', type: 'button' }, icon('file', 20), 'Open a file instead');
  fileBtn.addEventListener('click', async () => {
    const file = await pickFile();
    if (!file) return;
    const { env, error } = await readFileEnvelope(file);
    if (error) return showProblem(error);
    await handle(env);
  });

  const el = h('div', { class: 'screen' },
    topbar(lead ? 'Collect matches' : 'Collect', backHref(lead ? '#saved' : '#home')),
    h('main', { class: 'content qr-scan' },
      h('p', { class: 'plain' }, lead
        ? 'Each scout taps Hand over on their phone. Point the camera at their screen until every code is in. No signal needed.'
        : 'Your Lead opens Group → Share the group code. Point the camera at it until every code is in.'),
      holder, progress, status, problem, results, fileBtn,
      lead ? h('a', { class: 'pill secondary block', href: '#saved/everyone' }, 'Done: see everyone’s matches') : null));
  return { el, cleanup: () => { left = true; stopCamera(); clearTimeout(problemTimer); } };
}

// A Scout joining: which name on the Lead's list is them? → member, null
// (not on the list: join as yourself), or undefined (closed).
function whoAreYou(workspace, me) {
  const people = sortMembers((workspace.roster ?? []).filter((m) => !m.lead));
  return new Promise((resolve) => {
    let chosen;
    const { close } = sheet(`Join ${workspace.name ?? 'the group'}`, [
      h('p', { class: 'sheet-body' }, people.length ? 'Which one are you? Your matches and assignments go under this name.' : 'Your Lead hasn’t added scouts yet. You’ll join as yourself; your Lead sees your name once you hand over matches.'),
      h('div', { class: 'actions' },
        people.map((m) => h('button', { class: `pill ${m.name === me.name ? '' : 'secondary '}block`, type: 'button', onclick: () => { chosen = m; close(); } }, m.name)),
        h('button', { class: 'pill secondary block', type: 'button', onclick: () => { chosen = null; close(); } },
          people.length ? `I’m not on the list (join as ${me.name})` : `Join as ${me.name}`)),
    ], { onClose: () => resolve(chosen) });
  });
}
