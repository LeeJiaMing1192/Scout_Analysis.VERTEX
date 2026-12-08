// The plan for the event (#assign), Leads only.
// One section per person: their position shifts ("Red 1 · Q1–Q20") and team
// watches ("Follows 1234A"), with Remove and Add. A Coverage grid shows open
// stations; tap one to choose who watches it. The app never assigns anyone
// by itself. All of it works offline: the plan lives on the Lead's phone
// and reaches scouts in the group code (#share/pack).
//   #assign/<team>  – from a Team page: Add starts on a team watch for it

import { backHref, redraw } from '../nav.js';
import { h, icon, formField, formMessage, bumper, station, topbar, sheet, plural } from '../ui.js';
import { isLead, sortMembers, settingsOf, addMember } from '../workspace.js';
import { loadConfig } from '../config.js';
import { renderField } from '../fields.js';
import { positionLabel, matchCode, alliancePositions, normalizeTeam } from '../submissions.js';
import { cachedEvent, cachedPlan, addShift, addWatch, removeAssignment, restoreAssignment } from '../events.js';
import { assignmentsFor, byMatch, coverageGrid, shortNames } from '../assignments.js';
import { isAtEvent, timeOf } from '../schedule.js';
import { eventFinder } from './event.js';
import { getSetting, setSetting } from '../db.js';

export async function renderAssign({ param, me, ws }) {
  const watchTeam = param ? normalizeTeam(param) : null;
  if (!isLead(me)) {
    location.replace('#home');
    return { el: h('div') };
  }
  const ev = ws.currentEvent;
  const header = topbar('Plan', backHref('#home'));
  if (!ev) {
    // No event yet: find it on VEX Events and download its schedule here.
    const config = await loadConfig(ws.configId);
    const message = formMessage();
    return { el: h('div', { class: 'screen' }, header, h('main', { class: 'content' },
      h('h2', { class: 'section-h' }, 'Find your event'),
      h('p', { class: 'plain' }, 'The plan follows your event’s match schedule. Search events.vex.com and tap Download next to your event. Then every match shows which robot each scout watches.'),
      message.el,
      eventFinder({ config, ws, ev: null, message,
        onDone: async (text) => { await setSetting('assignNote', { where: 'event', text }); redraw(); } }),
      h('a', { class: 'link-btn assign-manual', href: '#event' }, 'No signal, or not on VEX Events? Type the event in'))) };
  }
  const [config, data, plan, packShownAt] = await Promise.all([
    loadConfig(ws.configId), cachedEvent(ev.key), cachedPlan(ev.key), getSetting('packShownAt'),
  ]);
  const matches = data?.matches ?? [];
  const quals = matches.filter((m) => m.level === 'qual');
  const twoTeams = settingsOf(ws).twoTeams !== false;
  const members = sortMembers(ws.roster ?? []);
  const nameOf = (id) => members.find((m) => m.id === id)?.name ?? 'someone not in the group';

  // A note left by the last change ({ memberId, text, undo, where }), shown
  // where the change was made. undo: { op: 'add', kind, row } puts a removed
  // row back; { op: 'remove', kind, id } takes a just-added one away.
  const note = await getSetting('assignNote');
  if (note) await setSetting('assignNote', null);
  const leaveNote = async (n) => { await setSetting('assignNote', n); redraw(); };

  function noteEl(n) {
    const undo = n.undo ? h('button', { class: 'small-btn', type: 'button', onclick: async () => {
      if (n.undo.op === 'remove') await removeAssignment(ev.key, n.undo.kind, n.undo.id);
      else await restoreAssignment(ev.key, n.undo.kind, n.undo.row);
      await leaveNote({ memberId: n.memberId, where: n.where, text: 'Undone.' });
    } }, 'Undo') : null;
    return h('div', { class: 'form-message assign-note', 'data-kind': 'info', role: 'status', tabindex: '-1' }, h('span', {}, n.text), undo);
  }

  // ---------- one person ----------
  function memberSection(m) {
    const shifts = plan.shifts.filter((s) => s.scout_id === m.id);
    const watches = plan.watches.filter((w) => w.scout_id === m.id);
    const theirs = assignmentsFor({ scoutId: m.id, shifts, watches, matches });
    const next = theirs.find((a) => !a.played);
    const summary = !theirs.length ? 'Nothing assigned'
      : [plural(theirs.length, 'match', 'matches'),
        next ? `next ${matchCode({ level: next.level, match: next.number })}${next.scheduled_at ? ` at ${timeOf(next)}` : ''}` : 'all played'].join(' · ');
    const items = [
      ...shifts.map((s) => instructionRow(m, 'shift', s,
        `${positionLabel(s.position)} · Q${s.from_match}–Q${s.to_match}`,
        [station(positionLabel(s.position), s.position.replace(/\d/, '')), h('span', { class: 'num' }, `Q${s.from_match}–Q${s.to_match}`)],
        'Position shift')),
      ...watches.map((w) => instructionRow(m, 'watch', w,
        `Follows ${w.team}`,
        [bumper(w.team), h('span', {}, 'every match')],
        `Team watch · ${plural(theirs.filter((a) => a.team === w.team).length, 'match', 'matches')} in the schedule`)),
    ];
    const addBtn = h('button', { class: 'pill secondary block', type: 'button' }, icon('plus', 20), `Add for ${m.name}`);
    addBtn.addEventListener('click', () => openAddForm(m, { shifts, watches }, addBtn));
    return h('section', { class: 'assign-member', 'data-member': m.id },
      h('h2', { class: 'assign-name', tabindex: '-1' }, m.name, m.id === me.id ? ' (you)' : ''),
      h('p', { class: 'assign-summary' }, summary),
      note?.memberId === m.id && note.where !== 'grid' ? noteEl(note) : null,
      items.length ? h('ul', { class: 'rows' }, items) : null,
      addBtn);
  }

  function instructionRow(m, kind, row, title, shown, sub) {
    const remove = h('button', { class: 'small-btn plain-remove', type: 'button', 'aria-label': `Remove ${title} from ${m.name}`,
      onclick: async () => {
        await removeAssignment(ev.key, kind, row.id);
        await leaveNote({ memberId: m.id, text: `Removed ${title}.`, undo: { op: 'add', kind, row } });
      } }, icon('trash', 18), 'Remove');
    return h('li', { class: 'row assign-row' },
      h('span', { class: 'row-main' }, h('span', { class: 'title assign-what', 'aria-label': title }, shown), h('span', { class: 'sub' }, sub)),
      remove);
  }

  const tooMany = (scoutId, shifts, watches) =>
    byMatch(assignmentsFor({ scoutId, shifts, watches, matches })).find((g) => g.items.length > (twoTeams ? 2 : 1));

  // ---------- the Add form (in a sheet) ----------
  function openAddForm(m, current, opener) {
    let kind = watchTeam ? 'watch' : 'shift';
    let position = null;
    const lastTo = Math.max(0, ...current.shifts.map((s) => s.to_match));
    const lastQual = quals.at(-1)?.number;
    const firstOpen = quals.find((q) => !q.played && q.number > lastTo)?.number
      ?? quals.find((q) => !q.played)?.number ?? (lastQual ? Math.min(lastTo + 1, lastQual) : lastTo + 1);
    const from = formField('From match', { inputmode: 'numeric', pattern: '[0-9]*', class: 'input num-input', value: String(firstOpen) });
    const to = formField('To match', { inputmode: 'numeric', pattern: '[0-9]*', class: 'input num-input',
      value: lastQual && lastQual >= firstOpen ? String(lastQual) : '' });
    const posError = h('p', { class: 'error-text', role: 'alert', hidden: true }, 'Pick a position.');
    const posField = renderField({ id: 'position', type: 'position', label: 'Position' }, null, (v) => { position = v; posError.hidden = true; showOverlap(); }, config);
    const listId = `teams-${m.id}`;
    const team = formField('Team number', { class: 'input num-input', list: listId, autocomplete: 'off', autocapitalize: 'characters',
      value: watchTeam ?? null }, 'Every match they play here, eliminations included.');
    const teamList = h('datalist', { id: listId }, (data?.teams ?? []).map((t) => h('option', { value: t.number }, t.name ?? '')));
    const overlapEl = h('p', { class: 'field-hint overlap', 'aria-live': 'polite' });
    function showOverlap() {
      const a = Number(from.input.value);
      const b = Number(to.input.value) || a;
      const others = position ? grid.filter((r) => r.number >= a && r.number <= b)
        .flatMap((r) => r.scouts[position].filter((id) => id !== m.id).map((id) => ({ id, n: r.number }))) : [];
      if (!others.length) { overlapEl.textContent = ''; return; }
      const who = [...new Set(others.map((o) => nameOf(o.id)))].join(' and ');
      const nums = others.map((o) => o.n);
      overlapEl.textContent = `${positionLabel(position)} is already covered by ${who} in Q${Math.min(...nums)}–Q${Math.max(...nums)}. You can still add it.`;
    }
    [from.input, to.input].forEach((i) => i.addEventListener('input', showOverlap));
    const shiftPart = h('div', { class: 'assign-shift', hidden: kind !== 'shift' }, posField, posError,
      h('div', { class: 'two' }, from.el, to.el), overlapEl,
      lastQual ? h('p', { class: 'field-hint' }, `Qualifications run Q${quals[0].number}–Q${lastQual}.`) : null);
    const watchPart = h('div', { class: 'assign-watch', hidden: kind !== 'watch' }, team.el, teamList);
    const save = h('button', { class: 'pill block', type: 'submit' }, kind === 'shift' ? 'Add shift' : 'Add watch');
    const kinds = [['shift', 'Position shift'], ['watch', 'Team watch']];
    const kindBtns = kinds.map(([k, label]) => h('button', { type: 'button', 'aria-pressed': String(k === kind), onclick: () => {
      kind = k;
      kindBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(kinds[i][0] === kind)));
      shiftPart.hidden = kind !== 'shift';
      watchPart.hidden = kind !== 'watch';
      save.textContent = kind === 'shift' ? 'Add shift' : 'Add watch';
    } }, label));
    const formMsg = formMessage();
    let close = () => {};
    const form = h('form', { class: 'form assign-form', novalidate: true },
      h('div', { class: 'segmented wide', role: 'group', 'aria-label': 'Kind of assignment' }, kindBtns),
      shiftPart, watchPart, formMsg.el,
      h('div', { class: 'two' }, h('button', { class: 'pill secondary block', type: 'button', onclick: () => close() }, 'Cancel'), save));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      let next;
      if (kind === 'shift') {
        const a = Number(from.input.value);
        const b = Number(to.input.value);
        if (!position) { posError.hidden = false; return; }
        if (!Number.isInteger(a) || a < 1) return from.setError('Enter the first match number.');
        if (lastQual && a > lastQual) return from.setError(`Qualifications end at Q${lastQual}.`);
        if (!to.input.value.trim()) return to.setError('Enter the last match of this shift.');
        if (!Number.isInteger(b) || b < a) return to.setError(`Enter a match number from ${a} up.`);
        next = { shifts: [...current.shifts, { scout_id: m.id, position, from_match: a, to_match: b }], watches: current.watches };
      } else {
        const t = normalizeTeam(team.input.value);
        if (!t) return team.setError('Enter a team number, like 1234A.');
        if (data?.teams?.length && !isAtEvent(data.teams, t)) return team.setError(`${t} isn’t on this event’s team list.`);
        if (current.watches.some((w) => w.team === t)) return team.setError(`${m.name} already follows ${t}.`);
        next = { shifts: current.shifts, watches: [...current.watches, { scout_id: m.id, team: t }] };
      }
      const clash = tooMany(m.id, next.shifts, next.watches);
      if (clash) {
        const code = matchCode({ level: clash.level, match: clash.number });
        return formMsg.show(twoTeams
          ? `That gives ${m.name} three teams in ${code}. Two at once is the most one person can watch.`
          : `That gives ${m.name} two teams in ${code}, which is turned off in Group settings.`, 'error');
      }
      if (kind === 'shift') {
        const s = next.shifts.at(-1);
        const row = await addShift(ev.key, { scoutId: m.id, position: s.position, from: s.from_match, to: s.to_match });
        close();
        await leaveNote({ memberId: m.id, text: `Added ${positionLabel(s.position)} for Q${s.from_match}–Q${s.to_match}.`, undo: { op: 'remove', kind: 'shift', id: row.id } });
      } else {
        const w = next.watches.at(-1);
        const row = await addWatch(ev.key, { scoutId: m.id, team: w.team });
        close();
        await leaveNote({ memberId: m.id, text: `Added: follows ${w.team} every match.`, undo: { op: 'remove', kind: 'watch', id: row.id } });
      }
    });
    ({ close } = sheet(`New assignment for ${m.name}`, form, { onClose: () => opener?.focus() }));
    form.querySelector('button[aria-pressed="true"]')?.focus();
  }

  // ---------- Coverage grid ----------
  const positions = alliancePositions(config);
  const grid = coverageGrid(plan, matches, positions);
  const FIRST_ROWS = 8;
  let showAll = false;
  const coverageEl = h('section', { class: 'coverage' });
  // Shown as soon as there's a schedule: each cell is a robot to watch.
  const showGrid = grid.length > 0;
  const labels = shortNames(members);

  function drawCoverage() {
    const openCells = grid.flatMap((r) => positions.filter((p) => !r.scouts[p].length).map((p) => ({ r, p })));
    const first = openCells[0];
    const range = `Q${grid[0].number}–Q${grid.at(-1).number}`;
    const doubled = members.map((m) => ({ m, in: grid.filter((r) => r.doubled.includes(m.id)) })).filter((d) => d.in.length);
    const inGrid = (id) => grid.some((r) => positions.some((p) => r.scouts[p].includes(id)));
    const strangers = grid.some((r) => positions.some((p) => r.scouts[p].some((id) => !labels.has(id))));
    const shown = showAll ? grid : grid.slice(0, FIRST_ROWS);
    const more = grid.length - shown.length;
    // Each cell: the robot at that position (from the schedule), and who
    // watches it, or + to choose someone.
    const cell = (row, p) => {
      const ids = row.scouts[p];
      const side = p.replace(/\d/, '');
      const robot = row[side]?.[Number(p.slice(side.length)) - 1] ?? null;
      const robotEl = h('span', { class: 'cell-robot num' }, robot ?? '—');
      if (!ids.length) {
        return h('td', {}, h('button', { class: 'schedule-pick', type: 'button',
          'aria-label': `Q${row.number} ${positionLabel(p)}${robot ? `, ${robot},` : ''} is open. Choose who watches it.`,
          onclick: (e) => fillOpen(row, p, e.currentTarget) },
          h('span', { class: 'bumper open can-fill cell' }, robotEl, h('span', { class: 'cell-who' }, icon('plus', 16)))));
      }
      return h('td', {}, h('span', { class: `bumper ${side} cell` }, robotEl,
        h('span', { class: 'cell-who', 'aria-hidden': 'true' }, ids.length > 1 ? `${labels.get(ids[0]) ?? '?'} +${ids.length - 1}` : (labels.get(ids[0]) ?? '?')),
        h('span', { class: 'visually-hidden' }, `watched by ${ids.map(nameOf).join(' and ')}`)));
    };
    const explain = [
      ...members.filter((m) => inGrid(m.id) && labels.get(m.id) !== m.name).map((m) => `${labels.get(m.id)} = ${m.name}`),
      strangers ? '? = not in the group' : null,
    ].filter(Boolean);
    coverageEl.replaceChildren(...[
      h('h2', { class: 'section-h' }, 'Coverage'),
      h('p', { class: 'assign-gaps' }, first
        ? `${plural(openCells.length, 'open position')} in ${range}. First: Q${first.r.number} ${positionLabel(first.p)}.`
        : `Every position is covered in ${range}.`),
      note?.where === 'grid' ? noteEl(note) : null,
      doubled.length ? h('p', { class: 'assign-gaps' }, doubled.map((d) => `${d.m.name} watches two teams in ${listMatches(d.in)}.`).join(' ')) : null,
      explain.length ? h('p', { class: 'coverage-key' }, explain.join(' · ')) : null,
      h('div', { class: 'table-wrap' }, h('table', { class: 'schedule coverage-grid' },
        h('caption', { class: 'visually-hidden' }, 'Who watches each alliance position, in the matches still to play.'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Match'),
          positions.map((p) => h('th', { scope: 'col', class: `st ${p.replace(/\d/, '')}` }, positionLabel(p))))),
        h('tbody', {}, shown.map((r, i) => h('tr', { class: i === 0 ? 'next-up' : '' },
          h('th', { scope: 'row', tabindex: '-1' },
            h('span', { class: 'schedule-code num' }, `Q${r.number}`),
            h('span', { class: `schedule-time${i === 0 ? ' next' : ''}` }, i === 0 ? 'Next' : timeOf(r) ?? '')),
          positions.map((p) => cell(r, p))))))),
      more ? h('button', { class: 'pill secondary block', type: 'button', onclick: () => {
        showAll = true;
        drawCoverage();
        coverageEl.querySelectorAll('tbody th')[shown.length]?.focus();
      } }, `Show all ${grid.length} matches`) : null,
      h('details', { class: 'help-item' },
        h('summary', {}, h('span', {}, 'How Coverage works'), icon('next', 18)),
        h('p', {}, 'Rows are matches still to play, columns are alliance positions. Each cell shows the robot there (from the schedule) and who watches it. A + is open: tap it to choose who watches that robot. The app never assigns anyone by itself.')),
    ].filter(Boolean));
  }

  // "Who watches Blue 2 from Q18?" To starts at the last match in a row
  // where that station is still open.
  function fillOpen(row, p, opener) {
    let until = row.number;
    for (const r of grid.slice(grid.indexOf(row) + 1)) {
      if (r.number !== until + 1 || r.scouts[p].length) break;
      until = r.number;
    }
    let chosen = null;
    const msg = formMessage();
    const to = formField('To match', { inputmode: 'numeric', pattern: '[0-9]*', class: 'input num-input', value: String(until) },
      until > row.number ? `Open in a row until Q${until}.` : null);
    const shiftFor = (m) => ({ scout_id: m.id, position: p, from_match: row.number, to_match: Number(to.input.value) || row.number });
    const plansFor = (m) => [plan.shifts.filter((s) => s.scout_id === m.id).concat(shiftFor(m)), plan.watches.filter((w) => w.scout_id === m.id)];
    const add = h('button', { class: 'pill block', type: 'submit', disabled: true }, 'Add shift');
    const people = members.map((m) => {
      const input = h('input', { type: 'radio', name: 'fill-who', value: m.id, class: 'visually-hidden' });
      const why = h('span', { class: 'pick-why' });
      const label = h('label', { class: 'pick-person' }, input, h('span', {}, m.name, m.id === me.id ? ' (you)' : ''), why);
      input.addEventListener('change', () => { chosen = m; msg.show(null); add.disabled = false; });
      return { m, input, why, label };
    });
    const legend = h('legend', { class: 'visually-hidden' });
    const recheck = () => {
      let full = 0;
      for (const x of people) {
        const clash = tooMany(x.m.id, ...plansFor(x.m));
        const doubled = !clash && byMatch(assignmentsFor({ scoutId: x.m.id, shifts: plansFor(x.m)[0], watches: plansFor(x.m)[1], matches }))
          .find((g) => g.items.length > 1);
        x.input.disabled = Boolean(clash);
        x.label.classList.toggle('full', Boolean(clash));
        x.why.textContent = clash ? `${twoTeams ? 'Already 2 teams' : 'Already watching'} in Q${clash.number}`
          : doubled ? `Would watch 2 teams in Q${doubled.number}` : '';
        if (clash) full += 1;
        if (clash && chosen === x.m) { chosen = null; x.input.checked = false; add.disabled = true; }
      }
      legend.textContent = `Who watches it${full ? ` (${plural(full, 'person is', 'people are')} already full for these matches)` : ''}`;
    };
    recheck();
    to.input.addEventListener('input', recheck);
    const m = matches.find((x) => x.level === 'qual' && x.number === row.number);
    const side = p.replace(/\d/, '');
    const stationTeam = m?.[side]?.[Number(p.slice(side.length)) - 1] ?? null;
    let close = () => {};
    const form = h('form', { class: 'form', novalidate: true },
      members.length ? h('fieldset', { class: 'pick-people' }, legend, people.map((x) => x.label))
        : h('p', { class: 'plain' }, 'Add your scouts in Group first.'),
      to.el, msg.el,
      h('div', { class: 'actions' }, add, h('button', { class: 'pill secondary block', type: 'button', onclick: () => close() }, 'Cancel')));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = Number(to.input.value);
      if (!chosen) return msg.show('Choose who watches it.', 'error');
      if (!Number.isInteger(b) || b < row.number) return to.setError(`Enter Q${row.number} or later.`);
      if (tooMany(chosen.id, ...plansFor(chosen))) return msg.show(`That gives ${chosen.name} too many teams in one match.`, 'error');
      const added = await addShift(ev.key, { scoutId: chosen.id, position: p, from: row.number, to: b });
      close();
      await leaveNote({ memberId: chosen.id, where: 'grid', text: `${chosen.name} now watches ${positionLabel(p)} for Q${row.number}–Q${b}.`,
        undo: { op: 'remove', kind: 'shift', id: added.id } });
    });
    ({ close } = sheet(`Who watches ${positionLabel(p)}${stationTeam ? ` (${stationTeam})` : ''} from Q${row.number}?`, form,
      { onClose: () => opener?.isConnected && opener.focus() }));
    people.find((x) => !x.input.disabled)?.input.focus();
  }

  if (showGrid) drawCoverage();

  // Quick add: a scout who isn't on the list yet.
  const newName = formField('Add a scout', { autocomplete: 'off', maxlength: '40', placeholder: 'Their name' });
  const addPerson = h('form', { class: 'form inline-add', novalidate: true },
    newName.el, h('button', { class: 'pill secondary', type: 'submit' }, icon('plus', 20), 'Add'));
  addPerson.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = newName.input.value.trim();
    if (!name) return newName.setError('Type their name.');
    if (members.some((m) => m.name.toLowerCase() === name.toLowerCase())) return newName.setError(`${name} is already on the list.`);
    const m = await addMember(name);
    await leaveNote({ memberId: m.id, text: `Added ${name}. Now give them a shift or a team to follow.` });
  });

  // The plan only reaches scouts in the group code: say so when it changed
  // since the code was last shown.
  const stale = !packShownAt || Date.parse(ws.updatedAt) > Date.parse(packShownAt);
  const shareNote = (plan.shifts.length || plan.watches.length) && stale
    ? h('a', { class: 'notice notice-link', href: '#share/pack' }, icon('qr', 20),
      h('span', {}, h('strong', {}, 'Plan changed. '), 'Show your group code so scouts get it.'), icon('next', 20))
    : null;

  const lede = !quals.length
    ? 'The schedule isn’t out yet. You can still plan position shifts; teams fill in when it arrives.'
    : `${ev.name} · Q${quals[0].number}–Q${quals.at(-1).number}${twoTeams ? '' : ' · one team per match'}`;

  if (note?.memberId || note?.where) {
    setTimeout(() => {
      const where = note.where === 'grid' ? coverageEl : document.querySelector(`[data-member="${note.memberId}"]`);
      where?.scrollIntoView({ block: 'start', behavior: 'instant' });
      where?.querySelector('.assign-note')?.focus({ preventScroll: true });
    }, 60);
  }

  const el = h('div', { class: 'screen' },
    header,
    h('main', { class: 'content' },
      h('p', { class: 'group-lede' }, lede),
      note?.where === 'event' ? noteEl(note) : null,
      shareNote,
      watchTeam ? h('p', { class: 'notice' }, `Tap Add for whoever should follow ${watchTeam}.`) : null,
      showGrid ? coverageEl : null,
      h('div', { class: 'assign-members' }, members.map(memberSection)),
      addPerson));
  return { el };
}

// "Q18", "Q18 and Q19", "Q18, Q19 and Q20"
function listMatches(rows) {
  const codes = rows.map((r) => `Q${r.number}`);
  return codes.length < 2 ? codes.join('') : `${codes.slice(0, -1).join(', ')} and ${codes.at(-1)}`;
}
