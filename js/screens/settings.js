// Settings: your name and role, the theme, the VEX Events token, getting
// data out (spreadsheet, backup) and back in, storage, help, and reset.

import { backHref, redraw } from '../nav.js';
import { installTip } from '../install.js';
import { h, icon, applyTheme, formField, formMessage, busy, confirmDialog, topbar, segmented, toast, plural } from '../ui.js';
import { getMe, setMe, getWorkspace, isLead, renameMember } from '../workspace.js';
import { nowScoutingBar } from '../now-scouting.js';
import { listSubmissions, getSetting, setSetting, deleteSetting, wipeEverything } from '../db.js';
import { needsHandover } from '../submissions.js';
import { loadConfig } from '../config.js';
import { toCsv, shareOrSave, pickFile } from '../export.js';
import { backupEnvelope, importMatches, applyPack } from '../exchange.js';
import { fileName, readFileEnvelope } from '../transfer.js';

const FAQ = [
  ['Does it really work with no signal?', 'Yes. After the first visit the whole app is stored on the phone. Scouting, saving, the schedule, the plan and the Teams table all work in airplane mode. Only downloading an event from VEX Events needs signal.'],
  ['How do matches get to the Lead?', 'On the Matches tab, a scout taps Hand over. Their phone shows a few QR codes; the Lead scans them from Collect. Or the scout shares a file (AirDrop, Quick Share, a cable) and the Lead opens it.'],
  ['How do scouts get the schedule and their Assignments?', 'The Lead opens Group → Share group code. Scouts scan it from Collect (or open the file). Scan it again whenever the plan changes.'],
  ['Two scouts saved the same match. Which one counts?', 'Both are kept. The Teams table averages them so the match counts once, and Data checks shows where they disagree.'],
  ['What if a phone dies?', 'Every tap is already saved. Make a backup file now and then (below), and keep handing matches to your Lead: then nothing lives on only one phone.'],
  ['Where do the point values come from?', 'From the game file for the season (configs/ in the app). Check them against the current game manual before an event.'],
];

export async function renderSettings({ me, ws }) {
  me ??= await getMe();
  ws ??= await getWorkspace();
  const [theme, all, persisted, reToken, bar] = await Promise.all([
    getSetting('theme'), listSubmissions(), navigator.storage?.persisted?.() ?? Promise.resolve(false), getSetting('reToken'), me ? nowScoutingBar() : null,
  ]);
  const saved = all.filter((s) => s.submittedAt);

  // ---------- you ----------
  let you = null;
  if (me) {
    const message = formMessage();
    const name = formField('Your name', { type: 'text', autocomplete: 'nickname', autocapitalize: 'words', maxlength: 40 },
      isLead(me) ? 'You’re the Lead on this phone.' : 'You’re a scout on this phone.');
    name.input.value = me.name ?? '';
    const saveName = h('button', { class: 'pill block', type: 'submit', hidden: true }, 'Save name');
    name.input.addEventListener('input', () => { saveName.hidden = name.input.value.trim() === (me.name ?? ''); });
    you = h('form', { class: 'form', novalidate: true }, message.el, name.el, h('div', { class: 'actions' }, saveName));
    you.addEventListener('submit', async (e) => {
      e.preventDefault();
      const value = name.input.value.trim();
      if (!value) return name.setError('Enter your name, as your team knows you.');
      await setMe({ name: value });
      if (ws?.roster?.some((m) => m.id === me.id)) await renameMember(me.id, value);
      saveName.hidden = true;
      message.show('Name saved. Matches you save from now on carry it.', 'info');
    });
  }

  // ---------- look ----------
  const themeControl = segmented([['system', 'Phone'], ['light', 'Light'], ['dark', 'Dark']], theme ?? 'system', async (v) => {
    await setSetting('theme', v);
    applyTheme(v);
  }, { label: 'Theme' });

  // ---------- VEX Events ----------
  let tokenBlock = null;
  if (isLead(me)) {
    const msg = formMessage();
    const field = formField('VEX Events API token (optional)', { type: 'password', autocomplete: 'off', spellcheck: 'false' },
      'Only needed if this site has no token set up. Get one free at events.vex.com/api/v2 (sign in, then Request Access). It stays on this phone and is only sent to this app’s own server.');
    field.input.value = reToken ?? '';
    const save = h('button', { class: 'pill secondary block', type: 'submit' }, 'Save token');
    tokenBlock = h('form', { class: 'form', novalidate: true }, msg.el, field.el, h('div', { class: 'actions' }, save));
    tokenBlock.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = field.input.value.trim();
      if (v) await setSetting('reToken', v); else await deleteSetting('reToken');
      msg.show(v ? 'Token saved on this phone.' : 'Token removed.', 'info');
    });
  }

  // ---------- your data ----------
  const csvBtn = h('button', { class: 'pill secondary block', type: 'button', disabled: !saved.length }, icon('download', 20), 'Spreadsheet (CSV)');
  csvBtn.addEventListener('click', () => busy(csvBtn, 'Preparing…', async () => {
    const config = await loadConfig(ws?.configId);
    const list = saved.filter((s) => !s.deletedAt && s.configId === config.id);
    const day = new Date().toISOString().slice(0, 10);
    const result = await shareOrSave(`vertex-scout-matches-${day}.csv`, toCsv(config, list), 'text/csv');
    if (result !== 'cancelled') toast(`${plural(list.length, 'match', 'matches')} exported`);
  }));
  const backupBtn = h('button', { class: 'pill secondary block', type: 'button' }, icon('file', 20), 'Backup file');
  backupBtn.addEventListener('click', () => busy(backupBtn, 'Preparing…', async () => {
    const env = await backupEnvelope();
    const result = await shareOrSave(fileName(env, me), JSON.stringify(env));
    if (result !== 'cancelled') {
      await setSetting('lastBackupAt', new Date().toISOString());
      toast('Backup made. Keep it somewhere other than this phone.');
    }
  }));
  const restoreMsg = formMessage();
  const restoreBtn = h('button', { class: 'pill secondary block', type: 'button' }, icon('inbox', 20), 'Open a backup or match file');
  restoreBtn.addEventListener('click', async () => {
    const file = await pickFile();
    if (!file) return;
    await busy(restoreBtn, 'Reading…', async () => {
      const { env, error } = await readFileEnvelope(file);
      if (error) return restoreMsg.show(error, 'error');
      if (env.kind === 'pack') return restoreMsg.show('That’s a group code file: open it from Collect.', 'error');
      const list = env.kind === 'backup' ? env.data?.matches : env.data;
      // A backup on a phone with no group yet brings the group back too.
      if (env.kind === 'backup' && !ws && env.data?.pack?.workspace) {
        await applyPack(env.data.pack);
        if (env.from?.id) await setMe({ id: env.from.id, name: env.from.name, role: env.from.role === 'lead' ? 'lead' : 'scout' });
      }
      const r = await importMatches(list, { from: env.from });
      restoreMsg.show(`${plural(r.added, 'new match', 'new matches')}, ${r.updated} updated, ${r.same} already here${r.skipped ? `, ${r.skipped} unreadable` : ''}.`, 'info');
      if (env.kind === 'backup' && !ws) location.hash = '#home';
    });
  });

  // ---------- storage ----------
  const storageEl = h('p', { class: 'plain' }, persisted ? 'This phone keeps the app’s data even when space runs low.' : 'Saved on this phone. Install the app so the phone is less likely to clear it when space runs low.');
  navigator.storage?.estimate?.().then(({ usage }) => {
    if (usage) storageEl.append(` Using ${(usage / 1024 / 1024).toFixed(1)} MB.`);
  });

  // ---------- reset ----------
  const resetBtn = h('button', { class: 'text-btn danger', type: 'button' }, h('span', { class: 'icon-label' }, icon('trash', 20), 'Erase everything on this phone'));
  resetBtn.addEventListener('click', async () => {
    const waiting = all.filter(needsHandover).length;
    const ok = await confirmDialog({
      title: 'Erase everything?',
      body: `${saved.length ? `${plural(saved.length, 'saved match', 'saved matches')} ${waiting && !isLead(me) ? `(${waiting} not handed over yet) ` : ''}will be deleted from this phone. ` : ''}The group, the event and the plan go too. This can’t be undone. Make a backup file first if you might need any of it.`,
      confirmLabel: 'Erase everything',
    });
    if (!ok) return;
    await wipeEverything();
    location.hash = '#welcome';
    redraw();
  });

  const el = h('div', { class: 'screen' },
    topbar('Settings', backHref('#home')),
    h('main', { class: 'content' },
      await installTip({ dismissible: false }),
      you ? h('section', {}, h('h2', { class: 'section-h' }, 'You'), you) : null,
      h('section', {}, h('h2', { class: 'section-h' }, 'Look'), themeControl,
        h('p', { class: 'plain' }, 'Light is easier to read in a bright gym. Phone follows your phone’s setting.')),
      tokenBlock ? h('section', {}, h('h2', { class: 'section-h' }, 'VEX Events'), tokenBlock) : null,
      h('section', {}, h('h2', { class: 'section-h' }, 'Your data'),
        h('p', { class: 'plain' }, `${plural(saved.length, 'saved match', 'saved matches')} on this phone.`),
        h('div', { class: 'actions stack' }, csvBtn, backupBtn, restoreBtn), restoreMsg.el, storageEl),
      h('section', {}, h('h2', { class: 'section-h' }, 'Help'),
        h('div', { class: 'faq' }, FAQ.map(([q, a]) => h('details', { class: 'faq-item' }, h('summary', {}, q, icon('next', 18)), h('p', {}, a))))),
      h('section', { class: 'danger-zone' }, resetBtn),
      h('p', { class: 'plain fine-print' }, 'Vertex Scout · not affiliated with VEX Robotics or the REC Foundation.')),
    bar);
  return { el };
}
