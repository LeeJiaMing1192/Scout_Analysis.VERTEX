// The scouting group (#group): who's in it, the event, and the group's other
// pages. Leads add, rename and remove scouts; #group/settings is how the
// group scouts. All on this phone: changes reach scouts when the Lead shows
// the group code again (#share/pack).

import { backHref, redraw } from '../nav.js';
import { h, icon, formField, formMessage, confirmDialog, topbar, sheet, segmented, toast, plural } from '../ui.js';
import { isLead, sortMembers, settingsOf, setGroupSetting, addMember, renameMember, removeMember, groupLabel } from '../workspace.js';
import { nowScoutingBar } from '../now-scouting.js';
import { cachedQuestions, cachedAnnouncements } from '../announcements.js';
import { currentEventData } from '../events.js';
import { timeOf } from '../schedule.js';
import { listAllSubmissions, getSetting, setSetting } from '../db.js';
import { SENSITIVITY_WORDS } from './checks.js';

export async function renderGroup({ param, me, ws }) {
  const lead = isLead(me);
  if (param === 'settings') return lead ? groupSettings(ws) : (location.replace('#group'), { el: h('div') });

  const message = formMessage();
  const note = await getSetting('groupNote');
  if (note) { message.show(note, 'info'); await setSetting('groupNote', null); }
  const leaveNote = async (text) => { await setSetting('groupNote', text); redraw(); };

  const [eventData, news, questions, subs, packShownAt] = await Promise.all([
    currentEventData(), cachedAnnouncements(), cachedQuestions(), listAllSubmissions(), getSetting('packShownAt'),
  ]);
  const members = sortMembers(ws.roster ?? []);
  const matchesBy = (id) => subs.filter((s) => s.submittedAt && !s.deletedAt && s.scoutId === id).length;

  const link = (href, title, sub, extra = null) => h('li', {}, h('a', { class: 'row', href },
    h('span', { class: 'row-main' }, h('span', { class: 'title' }, title), sub ? h('span', { class: 'sub' }, sub) : null),
    h('span', { class: 'row-end' }, extra, icon('next', 20))));
  const shown = questions.filter((q) => !q.hidden_at).length;
  const hiddenGame = settingsOf(ws).hiddenFields?.length ?? 0;
  const stale = lead && (!packShownAt || Date.parse(ws.updatedAt) > Date.parse(packShownAt));

  const groupLinks = h('ul', { class: 'rows group-links' },
    h('li', {}, eventRow(ws, lead, eventData)),
    ws.solo ? link('#collect', 'Join your Lead’s group', 'Scan their group code to get the event and your assignments')
      : lead ? link('#share/pack', 'Share the group code', stale ? 'Changed since scouts last scanned it: show it again'
        : 'Scouts scan it to join and get the plan', stale ? h('span', { class: 'dot', 'aria-label': 'changed' }) : null)
        : link('#collect', 'Update from your Lead', 'Scan their group code again after they change the plan'),
    lead ? link('#collect', 'Collect matches', 'Scan scouts’ hand-over codes, or open their files')
      : !ws.solo ? link('#share', 'Hand over matches', 'Show your matches to your Lead as QR codes') : null,
    news.length || lead ? link('#announcements', 'Announcements', news.length ? `Latest: ${news[0].body}` : 'Post a message for everyone') : null,
    lead ? link('#questions', 'Custom questions', [
      shown ? `${shown} extra ${shown === 1 ? 'question' : 'questions'}` : 'Add your own, or hide the game’s',
      hiddenGame ? `${hiddenGame} from the game hidden` : null,
    ].filter(Boolean).join(' · ')) : null,
    lead ? link('#group/settings', 'Group settings', 'Who sees what, two teams at once, data checks') : null,
    link('#settings', 'This phone', 'Your name, theme, backups, VEX Events key'));

  // ---------- the people ----------
  function memberRow(m) {
    const isMe = m.id === me.id;
    const n = matchesBy(m.id);
    const more = lead && !isMe ? h('button', { class: 'icon-btn member-more', type: 'button', 'aria-label': `Change ${m.name}`,
      onclick: () => memberSheet(m, more) }, icon('more', 24)) : null;
    return h('li', { class: 'row' },
      h('span', { class: 'row-main' },
        h('span', { class: 'title' }, m.name, isMe ? ' (you)' : '', h('span', { class: 'role-tag' }, m.lead ? 'Lead' : 'Scout')),
        lead ? h('span', { class: 'sub' }, n ? `${plural(n, 'match', 'matches')} on this phone` : 'No matches on this phone yet') : null),
      more);
  }

  function memberSheet(m, opener) {
    const name = formField('Name', { value: m.name, maxlength: '40', autocomplete: 'off' });
    let close = () => {};
    const form = h('form', { class: 'form', novalidate: true },
      name.el,
      h('div', { class: 'actions' },
        h('button', { class: 'pill block', type: 'submit' }, 'Save name'),
        h('button', { class: 'pill secondary block danger-text', type: 'button', onclick: async () => {
          close();
          const ok = await confirmDialog({ title: `Remove ${m.name}?`,
            body: 'They come off the list and the plan. Matches they scouted stay on this phone.', confirmLabel: 'Remove' });
          if (!ok) return;
          await removeMember(m.id);
          await leaveNote(`${m.name} removed. Their shifts stay in the plan until you remove them.`);
        } }, 'Remove from the group'),
        h('button', { class: 'pill secondary block', type: 'button', onclick: () => close() }, 'Cancel')));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = name.input.value.trim();
      if (!v) return name.setError('Enter their name.');
      if (members.some((x) => x.id !== m.id && x.name.toLowerCase() === v.toLowerCase())) return name.setError(`Someone is already called ${v}.`);
      close();
      await renameMember(m.id, v);
      await leaveNote(`Renamed to ${v}.`);
    });
    ({ close } = sheet(m.name, form, { onClose: () => opener?.isConnected && opener.focus() }));
  }

  let addForm = null;
  if (lead) {
    const newName = formField('Add a scout', { autocomplete: 'off', maxlength: '40', placeholder: 'Their name' },
      'Add everyone who scouts, so you can plan who watches what.');
    addForm = h('form', { class: 'form inline-add', novalidate: true },
      newName.el, h('button', { class: 'pill secondary', type: 'submit' }, icon('plus', 20), 'Add'));
    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = newName.input.value.trim();
      if (!v) return newName.setError('Type their name.');
      if (members.some((x) => x.name.toLowerCase() === v.toLowerCase())) return newName.setError(`${v} is already on the list.`);
      await addMember(v);
      await leaveNote(`Added ${v}. When they scan your group code they pick their name.`);
    });
  }

  const el = h('div', { class: 'screen' },
    h('section', { class: 'now group-cover', 'data-alliance': 'none' },
      h('div', { class: 'now-top' },
        h('a', { class: 'icon-btn', href: backHref('#home'), 'aria-label': 'Back' }, icon('back')),
        h('span', { class: 'now-top-title', 'aria-hidden': 'true' }, 'Group')),
      h('p', { class: 'now-hero num', 'aria-hidden': 'true' }, ws.teamNumber || '—'),
      h('h1', { class: 'group-name', tabindex: '-1' }, ws.name),
      h('p', { class: 'now-sub' }, `${groupLabel(ws)} · You’re ${lead ? 'the Lead' : ws.solo ? 'scouting on your own' : 'a Scout'}`)),
    h('main', { class: 'content' },
      message.el,
      groupLinks,
      h('h2', { class: 'section-h' }, `People (${members.length})`),
      h('ul', { class: 'rows', 'aria-label': 'People' }, members.map(memberRow)),
      addForm,
      !lead ? h('p', { class: 'plain teams-note' }, ws.solo
        ? 'Your Lead’s list arrives with their group code.'
        : 'Your Lead keeps this list. Scan their group code again to see changes.') : null),
    await nowScoutingBar());
  return { el };
}

function eventRow(ws, lead, data) {
  const ev = ws.currentEvent;
  const upcoming = data?.matches?.filter((m) => m.level === 'qual' && !m.played) ?? [];
  const sub = !ev ? (lead ? 'Pick your event to load its schedule' : 'Your Lead picks the event')
    : !data ? 'Schedule not on this phone yet'
      : !data.matches.length ? `${plural(data.teams.length, 'team')} · schedule not out yet`
        : upcoming.length ? `${plural(data.teams.length, 'team')} · next Q${upcoming[0].number}${timeOf(upcoming[0]) ? ` at ${timeOf(upcoming[0])}` : ''}`
          : `${plural(data.teams.length, 'team')} · qualifications done`;
  return h('a', { class: 'row', href: '#event' },
    h('span', { class: 'row-main' }, h('span', { class: 'title' }, ev ? ev.name : 'No event yet'), h('span', { class: 'sub' }, sub)),
    icon('next', 20));
}

// ---------- #group/settings (Leads) ----------

const TOGGLES = [
  ['scoutsSeeAll', 'Scouts see everyone’s matches', 'Lets scouts open the Teams table and everyone’s matches on their phone.'],
  ['leadsCanEdit', 'Lead can edit scouts’ matches', 'Fix a typo in a match you collected. The edit wins over the scout’s copy.'],
  ['twoTeams', 'Scouts can watch two teams at once', 'Lets you plan one scout on two robots in the same match.'],
];
const SORTS = [['avg', 'Average'], ['rank', 'Rank'], ['team', 'Team'], ['scouted', 'Seen']];

async function groupSettings(ws) {
  const s = settingsOf(ws);
  const saved = (text) => toast(`${text} Show your group code again so scouts get it.`);
  const tiles = TOGGLES.map(([key, label, hint]) => {
    let on = s[key] !== false && Boolean(s[key]);
    const tile = h('button', { class: 'field tile', type: 'button', 'aria-pressed': String(on) },
      h('span', { class: 'tile-text' }, h('span', { class: 'field-label' }, label), h('span', { class: 'field-hint' }, hint)),
      h('span', { class: 'tile-check', 'aria-hidden': 'true' }, icon('check', 24)));
    tile.addEventListener('click', async () => {
      on = !on;
      tile.setAttribute('aria-pressed', String(on));
      await setGroupSetting(key, on);
      saved(`${label}: ${on ? 'on' : 'off'}.`);
    });
    return tile;
  });
  const field = (label, hint, control) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label),
    hint ? h('p', { class: 'field-hint' }, hint) : null, control);
  const el = h('div', { class: 'screen' },
    topbar('Group settings', backHref('#group')),
    h('main', { class: 'content' },
      h('p', { class: 'plain' }, 'Saved on this phone straight away. Scouts get them the next time they scan your group code.'),
      h('section', { class: 'settings-first' }, tiles),
      field('Teams table starts sorted by', null,
        segmented(SORTS, s.teamsSort ?? 'avg', async (v) => { await setGroupSetting('teamsSort', v); saved('Sort saved.'); }, { label: 'Teams table starts sorted by' })),
      field('Data checks', 'Strict flags smaller differences between scouts, and between scouts and the real score.',
        segmented(SENSITIVITY_WORDS, s.checkSensitivity ?? 'normal', async (v) => { await setGroupSetting('checkSensitivity', v); toast('Saved.'); }, { label: 'Data checks' })),
      h('a', { class: 'pill secondary block', href: '#questions' }, 'Hide game questions or add your own', icon('next', 20))),
    await nowScoutingBar());
  return { el };
}
