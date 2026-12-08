// The match scouting screen.
//
//   #match       – the match being scouted now (the Draft). Created if needed.
//   #match/<id>  – view or edit a saved match.
//
// Every tap updates the match and saves it on the phone straight away, so
// closing the app or a dead battery mid-match loses nothing.
//
// Tabs come from the game config's sections. A section with "showWith" (End
// of match) appears inside another section's tab, so there are fewer steps.

import { backHref, returnTo, redraw } from '../nav.js';
import { h, icon, savedStatus, confirmDialog, infoDialog, scrollBehavior, setThemeColor, lineup, station, topbar, fill } from '../ui.js';
import { renderField } from '../fields.js';
import { loadConfig, findRole } from '../config.js';
import { pointsBySection } from '../scoring.js';
import { newSubmission, refresh, missingRequired, allianceOf, nextMatchCarry, positionLabel, matchCode, normalizeTeam } from '../submissions.js';
import * as db from '../db.js';
import { getMe, getWorkspace, isLead, settingsOf } from '../workspace.js';
import { cachedEvent } from '../events.js';
import { findMatch, teamAt, timeOf, isAtEvent, matchLabel } from '../schedule.js';
import { myPlan } from '../now-scouting.js';
import { withCustom, withoutHidden } from '../custom-rules.js';
import { cachedQuestions } from '../announcements.js';

export const EST_PTS_HELP = 'Points this robot scored by itself, worked out from your taps using the game’s point values. Alliance-wide points (the Autonomous Bonus) are recorded but not added in. It’s an estimate, not the official score.';

export async function renderMatch({ param }) {
  const editing = Boolean(param);
  let submission = editing ? await db.getSubmission(param) : await db.getDraft();

  if (editing && (!submission || submission.deletedAt)) return { el: notFound() };
  if (!submission) submission = await startNewMatch();

  const freshDraft = !editing && submission.createdAt === submission.updatedAt;
  const [me, ws] = await Promise.all([getMe(), getWorkspace()]);
  const settings = settingsOf(ws);
  // The game's questions, minus any the Lead hid, plus the group's own.
  const config = withoutHidden(withCustom(await loadConfig(submission.configId), await cachedQuestions(), submission.values),
    settings.hiddenFields, submission.values);
  // Fill in the scout's name if it's still empty (not on someone else's match).
  const scoutKey = findRole(config, 'scoutName')?.key;
  if (!editing && me?.name && scoutKey && !submission.values[scoutKey]) {
    submission.values[scoutKey] = me.name;
    refresh(config, submission);
  }

  // Someone else's match: a Lead may edit it if the group allows; Scouts only view.
  const othersMatch = editing && submission.scoutId && me && submission.scoutId !== me.id;
  const readOnly = Boolean(othersMatch && !(isLead(me) && settings.leadsCanEdit));

  // The event's schedule (on this phone), so the team can fill itself in.
  const eventData = await cachedEvent(submission.eventId ?? (!editing ? ws?.currentEvent?.key : null));
  const teamKey = findRole(config, 'teamNumber')?.key;
  const positionKey = findRole(config, 'alliancePosition')?.key;
  const scheduled = () => findMatch(eventData?.matches, submission.summary.level, submission.summary.match);
  let autoTeam = null; // the team the schedule filled in
  {
    const fromSchedule = teamAt(scheduled(), submission.summary.position);
    if (fromSchedule && fromSchedule === submission.values[teamKey]) autoTeam = fromSchedule;
  }

  const tabSections = config.sections.filter((s) => !s.showWith);
  const guestsOf = (section) => config.sections.filter((s) => s.showWith === section.id);
  const tabOf = (section) => tabSections.find((t) => t.id === (section.showWith ?? section.id));

  const screen = h('div', { class: 'screen match-screen' });
  let touched = editing;
  const original = editing ? structuredClone(submission) : null;
  let changed = false;
  let nextUp = null;

  let current = missingRequired(config, submission).length ? 0 : Math.min(1, tabSections.length - 1);

  // ---------- header ----------
  const backBtn = h('a', { class: 'icon-btn', href: backHref(editing ? '#saved' : '#home'),
    'aria-label': editing ? 'Back' : 'Back (this match stays saved)' }, icon('back'));
  const metaEl = h('div', { class: 'meta' });
  const pointsEl = h('span', { class: 'value num' });
  const pointsLabel = h('div', { class: 'label' }, 'est. pts');
  const teamEl = h('h1', { class: 'team num', tabindex: '-1' });
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Match periods' });
  const lineupEl = h('div', { class: 'head-lineup' });

  // Watching two teams in this match? A switch between their two Drafts.
  const other = !editing ? await db.getDraft('second') : null;
  const sameMatch = (a, b) => a && b && a.summary?.match === b.summary?.match
    && (a.summary?.level ?? 'qual') === (b.summary?.level ?? 'qual');
  const pair = sameMatch(submission, other) ? other : null;
  const handover = pair ? pairHandover : null;
  pairHandover = null;
  if (handover?.tab) current = Math.max(0, tabSections.findIndex((t) => t.id === handover.tab));
  const pill = (sub, active) => h('button', { type: 'button', 'data-alliance': allianceOf(sub.summary.position) ?? 'none', ...(active ? { 'aria-current': 'true' } : {}),
    'aria-label': active ? `${sub.summary.team ?? 'This team'}, ${positionLabel(sub.summary.position)}, showing now`
      : `Switch to ${sub.summary.team ?? 'the other team'}, ${positionLabel(sub.summary.position)}` },
    h('span', { class: 'num switch-team' }, sub.summary.team ?? '?'),
    h('span', { class: 'switch-pos' }, positionLabel(sub.summary.position), active ? ' · now' : ''));
  const thisPill = pair ? pill(submission, true) : null;
  const otherPill = pair ? pill(pair, false) : null;
  otherPill?.addEventListener('click', async () => {
    pairHandover = { tab: tabSections[current].id };
    await save();
    await db.swapDrafts();
    redraw();
  });
  const teamSwitch = pair ? h('div', { class: 'team-switch', role: 'group', 'aria-label': 'Switch between your two teams in this match' }, thisPill, otherPill) : null;
  if (pair) teamEl.classList.add('visually-hidden');
  const header = h('header', { class: 'match-head' },
    h('div', { class: 'row1' }, backBtn, metaEl,
      h('button', { class: 'points', type: 'button', onclick: () => infoDialog({ title: 'Estimated points', body: EST_PTS_HELP }) }, pointsEl, pointsLabel)),
    teamEl, teamSwitch, lineupEl, tabs);

  const panel = h('main', { class: `content period${readOnly ? ' read-only' : ''}`, role: 'tabpanel', id: 'period-panel', inert: readOnly });
  let folded = false;
  const bottombar = h('footer', { class: 'bottombar' });
  screen.append(header, panel, bottombar);

  function canPickNow() {
    const { team } = submission.summary;
    return Boolean(!readOnly && !pair && teamKey && positionKey && scheduled() && (!team || team === autoTeam));
  }

  function updateHeader() {
    const { match, team, position, alliance } = submission.summary;
    screen.dataset.alliance = alliance ?? 'none';
    teamEl.textContent = team ?? (canPickNow() ? 'Tap your team' : 'Which team?');
    teamEl.classList.toggle('empty', !team);
    if (thisPill) thisPill.querySelector('.switch-team').textContent = team ?? '?';
    const canPick = canPickNow();
    if (canPick) {
      const picker = lineup(scheduled(), team ? [team] : [], pickFromLineup);
      picker.setAttribute('aria-describedby', 'lineup-hint');
      // The schedule decides the team: tap one of the four robots.
      fill(lineupEl,
        h('p', { class: `lineup-hint${team ? '' : ' visually-hidden'}`, id: 'lineup-hint' }, team ? 'Tap another team to change' : 'Tap the team you’re scouting'),
        picker);
    } else {
      fill(lineupEl, lineup(scheduled(), [team, pair?.summary.team].filter(Boolean)) ?? '');
    }
    foldScheduledFields(canPick && (!team || (team === autoTeam && position)));
    metaEl.textContent = [
      match ? matchLabel(scheduled(), matchCode(submission.summary)) : 'Match ?',
      pair ? null : position ? positionLabel(position) : canPick ? null : 'pick a position',
      timeOf(scheduled()),
    ].filter(Boolean).join(' · ');
    if (pointsEl.textContent !== '' && Number(pointsEl.textContent) < submission.estimatedPoints) {
      pointsEl.classList.remove('jump');
      void pointsEl.offsetWidth;
      pointsEl.classList.add('jump');
    }
    pointsEl.textContent = submission.estimatedPoints;
    if (pair) pointsLabel.textContent = `${team ?? '?'} est. pts`;
    setThemeColor(getComputedStyle(screen).getPropertyValue('--alliance').trim());
  }

  function foldScheduledFields(fold) {
    folded = Boolean(fold);
    for (const key of [teamKey, positionKey]) {
      const el = key && panel.querySelector(`[data-field-id="${key.split('.')[1]}"]`);
      if (el) el.hidden = folded;
    }
  }

  function pickFromLineup(team, position) {
    submission.values[teamKey] = team;
    submission.values[positionKey] = position;
    autoTeam = team;
    touched = true;
    refresh(config, submission);
    save();
    updateHeader();
    showSection(current);
    teamEl.focus();
  }

  async function save() {
    if (editing && !changed) { changed = true; queueMicrotask(renderBottombar); }
    refresh(config, submission);
    if (editing) await db.putSubmission(submission);
    else await db.putDraft(submission);
  }

  function onFieldChange(section, field, value) {
    submission.values[`${section.id}.${field.id}`] = value;
    if (['matchLevel', 'matchNumber', 'alliancePosition'].includes(field.role)) fillTeamFromSchedule();
    if (['teamNumber', 'matchNumber', 'matchLevel'].includes(field.role)) queueMicrotask(updateTeamNote);
    const el = panel.querySelector(`[data-field-id="${field.id}"]`);
    touched = true;
    if (field.role === 'noShow') queueMicrotask(renderBottombar);
    if (el?.classList.contains('invalid') && value !== '' && value !== null) {
      el.classList.remove('invalid');
      el.querySelector('.error-text')?.remove();
    }
    updateHeaderSoon();
    save();
  }

  // Match + position known and in the schedule → the team fills itself in,
  // unless the scout typed a different team themselves.
  function fillTeamFromSchedule() {
    if (!teamKey || !eventData) return;
    refresh(config, submission);
    const team = teamAt(scheduled(), submission.summary.position);
    const now = submission.values[teamKey];
    if (team && (now == null || now === '' || now === autoTeam)) {
      submission.values[teamKey] = team;
      autoTeam = team;
      const input = panel.querySelector(`[data-field-id="${teamKey.split('.')[1]}"] input`);
      if (input) input.value = team;
    }
    queueMicrotask(updateTeamNote);
  }

  // Under the team number: where it came from, or a warning with a one-tap fix.
  function updateTeamNote() {
    const el = teamKey && panel.querySelector(`[data-field-id="${teamKey.split('.')[1]}"]`);
    if (!el) return;
    const team = normalizeTeam(submission.values[teamKey]);
    const { match, position } = submission.summary;
    const m = scheduled();
    const scheduledTeam = teamAt(m, position);
    const where = position ? positionLabel(position) : '';
    const code = matchLabel(m, matchCode(submission.summary));

    let note = null;
    if (team && autoTeam === team) {
      note = h('p', { class: 'team-note' }, icon('check', 16), 'From the event schedule');
    } else if (team && scheduledTeam && scheduledTeam !== team) {
      const use = h('button', { class: 'small-btn primary', type: 'button' }, `Use ${scheduledTeam}`);
      use.addEventListener('click', () => {
        submission.values[teamKey] = scheduledTeam;
        autoTeam = scheduledTeam;
        el.querySelector('input').value = scheduledTeam;
        touched = true;
        updateHeaderSoon();
        save();
        updateTeamNote();
      });
      note = warning(`The schedule has ${scheduledTeam} in ${code} ${where}.`, use);
    } else if (team && !isAtEvent(eventData?.teams, team)) {
      note = warning(`${team} isn’t on this event’s team list. Check the number.`);
    } else if (eventData?.matches?.length && match && !m) {
      const level = submission.summary.level ?? 'qual';
      const nums = eventData.matches.filter((x) => x.level === level).map((x) => x.number);
      const p = level === 'elim' ? 'E' : 'Q';
      note = warning(`${matchCode(submission.summary)} isn’t in the schedule on this phone${
        nums.length ? ` (it has ${p}${Math.min(...nums)}–${p}${Math.max(...nums)})` : ''}. Check the match number.`);
    }
    const old = el.querySelector('.team-note');
    if (old?.textContent === note?.textContent) return;
    old?.remove();
    if (note) el.append(note);
  }

  function warning(text, action = null) {
    return h('div', { class: 'team-note warn', role: 'alert' }, h('p', {}, h('strong', {}, 'Check this: '), text), action);
  }

  let frame = 0;
  function updateHeaderSoon() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { refresh(config, submission); updateHeader(); });
  }

  // ---------- tabs + panel ----------
  const tabButtons = tabSections.map((section, i) => {
    const btn = h('button', { type: 'button', role: 'tab', id: `tab-${section.id}`, 'aria-controls': 'period-panel' },
      h('span', {}, section.shortLabel ?? section.label),
      section.durationSec ? h('span', { class: 'tab-clock num', 'aria-hidden': 'true' }, clock(section.durationSec)) : null);
    btn.addEventListener('click', () => showSection(i));
    return btn;
  });
  tabs.append(...tabButtons);
  tabs.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = (current + step + tabSections.length) % tabSections.length;
    showSection(next);
    tabButtons[next].focus();
  });

  function sectionBlock(section, isGuest) {
    const sameAsTab = !isGuest && !section.durationSec && (section.title ?? section.label) === section.label;
    const title = isGuest
      ? h('h3', { class: 'section-h', id: `guest-${section.id}` }, section.title ?? section.label)
      : h('h2', { class: `section-title${sameAsTab ? ' visually-hidden' : ''}` }, section.title ?? section.label);
    // Fields next to each other with the same "group" share one small box
    // ("Pins scored, by colour": two typed numbers side by side).
    const els = [];
    let box = null;
    for (const field of section.fields.filter((f) => !f.hidden)) {
      const el = renderField(field, submission.values[`${section.id}.${field.id}`], (v) => onFieldChange(section, field, v), config);
      if (!field.group) { box = null; els.push(el); continue; }
      if (box?.dataset.group !== field.group) {
        box = h('fieldset', { class: 'field-group', 'data-group': field.group },
          h('legend', { class: 'field-group-label' }, field.group), h('div', { class: 'field-group-row' }));
        els.push(box);
      }
      box.lastChild.append(el);
    }
    return [title, section.note ? h('p', { class: 'section-note' }, section.note) : null, ...els].filter(Boolean);
  }

  function showSection(i) {
    if (i !== current) {
      panel.classList.remove('slide-next', 'slide-prev');
      void panel.offsetWidth;
      panel.classList.add(i > current ? 'slide-next' : 'slide-prev');
    }
    current = i;
    const section = tabSections[i];
    tabButtons.forEach((b, j) => {
      b.setAttribute('aria-selected', String(j === i));
      b.tabIndex = j === i ? 0 : -1;
    });
    panel.setAttribute('aria-labelledby', `tab-${section.id}`);
    const guests = guestsOf(section);
    const host = sectionBlock(section, false);
    if (guests.length) {
      const pointer = h('a', { class: 'guest-link', href: `#guest-${guests[0].id}`, onclick: (e) => {
        e.preventDefault();
        panel.querySelector(`#guest-${guests[0].id}`)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
      } }, `${guests.map((g) => g.title ?? g.label).join(', ')} is further down`, icon('next', 16));
      host.splice(section.note ? 2 : 1, 0, pointer);
    }
    fill(panel, ...host, ...guests.flatMap((g) => sectionBlock(g, true)));
    if (i === 0 && submission.summary.scout) panel.append(h('p', { class: 'plain scouting-as' }, `Scouting as ${submission.summary.scout}`));
    if (readOnly) {
      panel.prepend(h('p', { class: 'notice' }, `${submission.summary.scout ?? 'Another scout'}’s match · view only. ${
        isLead(me) ? 'Lead edits are turned off for this group.' : 'Only the scout who saved it, or a Lead, can change it.'}`));
    } else if (editing && (i === 0 || i === tabSections.length - 1)) {
      panel.append(deleteButton());
    }
    if (!editing && i === 0) panel.append(discardButton());
    screen.dataset.firstTab = String(i === 0);
    if (i === 0) queueMicrotask(updateTeamNote);
    watchGuests(section);
    renderBottombar();
    foldScheduledFields(folded);
    window.scrollTo({ top: 0 });
  }

  // Sections shown inside this tab sit lower down. "Next" scrolls to them
  // first, so nobody skips the end of the match by accident.
  const seenGuests = new Set();
  let observer;
  function watchGuests(section) {
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting && !seenGuests.has(e.target.id)) {
          seenGuests.add(e.target.id);
          renderBottombar();
        }
      }
    }, { rootMargin: `0px 0px -${bottombar.offsetHeight + 120}px 0px` });
    for (const g of guestsOf(section)) {
      const el = panel.querySelector(`#guest-${g.id}`);
      if (el) observer.observe(el);
    }
  }
  const unseenGuest = () => guestsOf(tabSections[current]).find((g) => !seenGuests.has(`guest-${g.id}`));

  function renderBottombar() {
    const last = current === tabSections.length - 1;
    const code = matchCode(submission.summary);
    const noShow = config.sections.some((sec) => sec.fields.some((f) => f.role === 'noShow' && submission.values[`${sec.id}.${f.id}`] === true));
    const guest = unseenGuest();
    const nextLabel = () => tabSections[current + 1].shortLabel ?? tabSections[current + 1].label;
    let action;
    if (readOnly) {
      action = last
        ? h('a', { class: 'pill', href: backHref('#saved') }, 'Back to matches')
        : h('button', { class: 'pill', type: 'button', onclick: () => showSection(current + 1) }, `Next: ${nextLabel()}`, icon('next', 20));
    } else if (last || (noShow && !editing)) {
      action = h('button', { class: 'pill', type: 'button', onclick: submit },
        editing ? 'Done' : noShow && !last ? `Save ${code} (no-show)` : `Save ${code}`);
    } else if (guest) {
      action = h('button', { class: 'pill', type: 'button', onclick: () => {
        seenGuests.add(`guest-${guest.id}`);
        panel.querySelector(`#guest-${guest.id}`)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
        renderBottombar();
      } }, `Next: ${guest.shortLabel ?? guest.label}`, icon('next', 20));
    } else {
      action = h('button', { class: 'pill', type: 'button', onclick: () => showSection(current + 1) }, `Next: ${nextLabel()}`, icon('next', 20));
    }
    const earlier = readOnly ? [] : missingRequired(config, submission).filter((m) => tabSections.indexOf(tabOf(m.section)) < current);
    const status = readOnly ? h('p', { class: 'status' }, h('span', {}, `View only · ${submission.summary.scout ?? 'another scout'}`))
      : editing && changed ? h('p', { class: 'status' }, icon('device', 18),
        h('span', { role: 'status' }, 'Changes saved'),
        h('button', { class: 'link-btn', type: 'button', onclick: undoChanges }, 'Undo changes'))
        : earlier.length ? h('button', { class: 'status-missing', type: 'button', onclick: () => showMissing(earlier, 'Needed') },
          icon('alert', 18), h('span', {}, `Still needed: ${earlier.map((m) => m.field.label.toLowerCase()).join(', ')}`))
          : savedStatus(handover?.note ?? 'Saved on this phone');
    fill(bottombar, status, action);
  }

  // ---------- save / next match ----------
  async function submit() {
    refresh(config, submission);
    const missing = missingRequired(config, submission);
    if (missing.length) {
      showMissing(missing);
      return;
    }
    submission.submittedAt ??= new Date().toISOString();
    await db.putSubmission(submission);
    if (editing) {
      returnTo('#saved');
      return;
    }
    const waiting = await db.finishDraft();
    if (waiting) {
      pairHandover = { note: `${submission.summary.team ?? 'Team'} saved. Now ${waiting.summary.team ?? 'the other team'}.` };
      redraw();
      return;
    }
    await db.setSetting('nextCarry', nextMatchCarry(submission));
    nextUp = await myPlan();
    showFinish();
  }

  async function undoChanges() {
    await db.putSubmission({ ...original, updatedAt: new Date().toISOString() });
    redraw();
  }

  function showMissing(missing, why = 'Needed before saving') {
    const tabIndex = tabSections.indexOf(tabOf(missing[0].section));
    showSection(tabIndex);
    if (folded && missing.some((m) => [teamKey, positionKey].includes(`${m.section.id}.${m.field.id}`))) foldScheduledFields(false);
    for (const { section, field } of missing) {
      if (tabOf(section) !== tabSections[tabIndex]) continue;
      const el = panel.querySelector(`[data-field-id="${field.id}"]`);
      if (!el) continue;
      el.classList.add('invalid');
      el.append(h('p', { class: 'error-text', role: 'alert' }, `${why}: ${field.label.toLowerCase()}`));
    }
    panel.querySelector('.invalid input, .invalid button')?.focus();
  }

  // The finish: the result, then the one-tap next match.
  function showFinish() {
    const code = matchCode(submission.summary);
    const carry = nextMatchCarry(submission);
    const lead = isLead(me);
    const planned = nextUp?.todo[0] ?? null;
    const nextCode = planned ? planned.code : carry.match ? matchLabel(findMatch(eventData?.matches, carry.level, carry.match), matchCode({ level: carry.level, match: carry.match })) : null;
    const nextTeam = planned ? planned.items.map((a) => a.team).filter(Boolean).join(' + ')
      : carry.match ? teamAt(findMatch(eventData?.matches, carry.level, carry.match), carry.position) : null;
    const parts = pointsBySection(config, submission.values);
    const breakdown = config.sections.filter((s) => s.fields.some((f) => f.points))
      .map((s) => h('div', { class: 'part' }, h('dt', { class: 'part-label' }, s.shortLabel ?? s.label), h('dd', { class: 'part-value num' }, parts[s.id])));
    tabs.hidden = true;
    backBtn.hidden = true;
    metaEl.textContent = '';
    screen.classList.add('finished');
    // Saved: the line-up is just shown now, not a team picker.
    fill(lineupEl, lineup(scheduled(), [submission.summary.team].filter(Boolean)) ?? '');
    panel.removeAttribute('role');
    panel.removeAttribute('aria-labelledby');
    fill(panel,
      h('section', { class: 'finish' },
        h('div', { class: 'finish-head' },
          h('h2', { class: 'finish-title', tabindex: '-1' }, h('span', { class: 'finish-check', 'aria-hidden': 'true' }, icon('check', 28)), `${code} saved`),
          submission.summary.position ? station(positionLabel(submission.summary.position), 'on') : null),
        h('dl', { class: 'parts' }, breakdown,
          h('div', { class: 'part total' },
            h('dt', { class: 'part-label' }, 'Estimated points'),
            h('dd', { class: 'part-value num finish-total' }, submission.estimatedPoints))),
        h('p', { class: 'finish-note' }, 'Estimated from your taps, not the official score.'),
        h('p', { class: 'finish-status', role: 'status' }, icon('device', 18),
          h('span', {}, lead ? 'Saved on this phone' : 'Saved on this phone · hand it to your Lead when you can'))),
      h('div', { class: 'finish-actions' },
        h('button', { class: 'pill big block', type: 'button', onclick: () => (planned ? startPlannedMatch(planned.items) : startNext()) },
          nextCode ? `Scout ${nextCode}${nextTeam ? ` · ${nextTeam}` : ''}` : 'Scout the next match', icon('next', 22)),
        h('div', { class: 'finish-links' },
          h('a', { class: 'link-btn', href: `#match/${submission.id}` }, `Edit ${code}`),
          h('a', { class: 'link-btn', href: '#saved' }, 'Matches'),
          lead ? null : h('a', { class: 'link-btn', href: '#share' }, 'Hand over'),
          planned ? h('button', { class: 'link-btn', type: 'button', onclick: startNext }, 'A different match') : null)));
    bottombar.remove();
    panel.querySelector('h2').focus();
    countUp(panel.querySelector('.finish-total'), submission.estimatedPoints);
  }

  function countUp(el, total) {
    if (!el || !total || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / 500);
      el.textContent = Math.round(total * (1 - (1 - t) ** 3));
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  async function startNext() {
    await startNewMatch();
    redraw();
  }

  function discardButton() {
    const btn = h('button', { class: 'text-btn danger', type: 'button' }, h('span', { class: 'icon-label' }, icon('trash', 20), 'Discard this match'));
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Discard this match?',
        body: 'Everything tapped for it is removed from this phone. Matches you already saved are not affected.',
        confirmLabel: 'Discard',
      });
      if (!ok) return;
      await db.finishDraft();
      location.hash = '#home';
    });
    return h('div', { class: 'danger-zone' }, btn);
  }

  function deleteButton() {
    return h('div', { class: 'danger-zone' },
      h('button', { class: 'text-btn danger', type: 'button', onclick: onDelete },
        h('span', { class: 'icon-label' }, icon('trash', 20), `Delete ${matchCode(submission.summary)}`)));
  }

  async function onDelete() {
    const { team } = submission.summary;
    const ok = await confirmDialog({
      title: `Delete ${matchCode(submission.summary)}?`,
      body: `${matchCode(submission.summary)}, team ${team ?? '—'} will be deleted on this phone. If your Lead already has it, the delete reaches them the next time you hand over.`,
      confirmLabel: 'Delete match',
    });
    if (!ok) return;
    await db.deleteSubmission(submission.id);
    returnTo('#saved');
  }

  updateHeader();
  showSection(current);
  return {
    el: screen,
    cleanup: () => {
      observer?.disconnect();
      // Opened by mistake and left without typing anything: don't keep it.
      if (freshDraft && !touched && !submission.submittedAt && !pair) db.finishDraft();
    },
  };
}

// Passed from one render to the next when switching between two teams:
// { tab } = the period to stay on, { note } = what just happened.
let pairHandover = null;

// Creates and saves a fresh Draft, filled in from the last match.
export async function startNewMatch(planned = null, slot = 'current') {
  const [me, ws, savedCarry] = await Promise.all([getMe(), getWorkspace(), db.getSetting('nextCarry')]);
  const carry = planned ? { ...savedCarry, ...planned } : savedCarry;
  const config = await loadConfig(ws?.configId);
  const submission = newSubmission(config, { ...carry, scout: me?.name || carry?.scout, event: ws?.currentEvent?.name ?? carry?.event });
  submission.workspaceId = ws?.id ?? null;
  submission.scoutId = me?.id ?? null;
  submission.eventId = ws?.currentEvent?.key ?? null;
  if (ws?.currentEvent) {
    // Next match carried over with a position: the schedule knows the team.
    const data = await cachedEvent(ws.currentEvent.key);
    const team = teamAt(findMatch(data?.matches, submission.summary.level, submission.summary.match), submission.summary.position);
    const key = findRole(config, 'teamNumber')?.key;
    if (team && key) {
      submission.values[key] = team;
      refresh(config, submission);
    }
  }
  if (planned?.team) {
    const key = findRole(config, 'teamNumber')?.key;
    if (key) submission.values[key] = planned.team;
    refresh(config, submission);
  }
  submission.updatedAt = submission.createdAt; // nothing typed yet
  await db.putDraft(submission, slot);
  return submission;
}

// Start an assigned match. Two Assignments in the same match (two teams at
// once) become two Drafts, with a switch on the match screen.
export async function startPlannedMatch(items) {
  await db.clearDraft('second');
  const [first, second] = items;
  await startNewMatch({ level: first.level, match: first.number, position: first.position, team: first.team });
  if (second) await startNewMatch({ level: second.level, match: second.number, position: second.position, team: second.team }, 'second');
  if (location.hash === '#match') redraw();
  else location.hash = '#match';
}

function clock(sec) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function notFound() {
  return h('div', { class: 'screen' },
    topbar('Match not found', backHref('#saved')),
    h('main', { class: 'content' },
      h('p', { class: 'plain' }, 'This match is no longer on this phone. It may have been deleted.'),
      h('div', { class: 'actions crash-actions' }, h('a', { class: 'pill block', href: '#saved' }, 'My matches'))));
}
