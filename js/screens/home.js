// Home: "Now scouting". The top of the screen is the match you're on (or the
// next one) in your alliance colour. Below it: the event at a glance, what
// needs handing over, and your Assignments.

import { h, icon, setThemeColor, confirmDialog, bumper, station, lineup, plural, wordmark } from '../ui.js';
import { listSubmissions, finishDraft } from '../db.js';
import { isLead, canSeeAll } from '../workspace.js';
import { positionLabel, needsHandover } from '../submissions.js';
import { whatsNext, myPlan } from '../now-scouting.js';
import { startPlannedMatch } from './match.js';
import { cachedAnnouncements, lastSeen, unread, whenLabel } from '../announcements.js';
import { installTip } from '../install.js';
import { currentEventData } from '../events.js';
import { forEvent, teamRows } from '../team-stats.js';
import { loadConfig } from '../config.js';
import { timeOf, matchLabel } from '../schedule.js';
import { redraw } from '../nav.js';

export async function renderHome({ me, ws }) {
  const [all, next] = await Promise.all([listSubmissions(), whatsNext()]);
  const lead = isLead(me);
  const mine = all.filter((s) => !s.scoutId || s.scoutId === me.id);
  const waiting = mine.filter(needsHandover).length;

  const [news, seenAt] = await Promise.all([cachedAnnouncements(), lastSeen()]);
  const newNews = unread(news, seenAt, me.id);
  const newsBlock = newNews.length ? h('a', { class: 'announce-strip', href: '#announcements' },
    h('span', { class: 'announce-strip-head' }, icon('announce', 20),
      h('span', {}, h('span', { class: 'visually-hidden' }, 'Announcement from '),
        `${newNews[0].author_name || 'Your Lead'} · ${whenLabel(newNews[0].created_at)}`,
        newNews.length > 1 ? ` · ${newNews.length - 1} more` : ''),
      icon('next', 18)),
    h('span', { class: 'announce-strip-body' }, newNews[0].body)) : null;

  const el = h('div', { class: 'screen home-screen' },
    nowBlock(next),
    newsBlock,
    h('main', { class: 'content' },
      await installTip({ dismissible: true }),
      await glance(me, ws, all),
      handoverRow(lead, waiting, ws),
      myAssignments(await myPlan(), next),
      !ws.currentEvent && lead ? h('ul', { class: 'rows home-rows' }, h('li', {}, h('a', { class: 'row', href: '#event' },
        h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'Pick your event'),
          h('span', { class: 'sub' }, 'Its teams and schedule load, and you can plan Assignments')),
        icon('next', 20)))) : null,
      ws.solo ? h('ul', { class: 'rows home-rows' }, h('li', {}, h('a', { class: 'row', href: '#collect' },
        h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'Join your Lead’s group'),
          h('span', { class: 'sub' }, 'Scan their group code to get the event and your Assignments')),
        icon('next', 20)))) : null,
    ),
  );
  queueMicrotask(() => setThemeColor(getComputedStyle(el.querySelector('.now')).backgroundColor));
  return { el };
}

// The big block at the top.
function nowBlock(next) {
  const settings = h('a', { class: 'icon-btn', href: '#settings', 'aria-label': 'Settings and help' }, icon('account'));
  const top = h('div', { class: 'now-top' }, wordmark(), settings);

  if (next.kind === 'draft') {
    return h('section', { class: 'now', 'data-alliance': next.alliance ?? 'none' },
      top,
      h('h1', { class: `now-hero${next.team || next.code ? ' num' : ''}`, tabindex: '-1' }, next.team ?? next.code ?? 'Unfinished match'),
      h('p', { class: 'now-sub' }, [
        next.team ? next.code : null,
        next.position && positionLabel(next.position),
        `Started ${next.started}`,
        next.points ? `${next.points} est. pts so far` : null,
      ].filter(Boolean).join(' · ')),
      h('a', { class: 'pill big block now-go', href: '#match' }, next.code ? `Resume ${next.code}` : 'Resume this match', icon('next', 22)),
      discardLink());
  }
  if (next.kind === 'assigned') {
    const two = next.items.length > 1;
    const go = h('button', { class: 'pill big block now-go', type: 'button' }, `Scout ${next.code}${two ? ' · both teams' : ''}`, icon('next', 22));
    go.addEventListener('click', () => startPlannedMatch(next.items));
    return h('section', { class: 'now', 'data-alliance': next.alliance ?? 'none' },
      top,
      h('h1', { class: `now-hero num${two ? ' two' : ''}`, tabindex: '-1' }, next.team ?? next.code),
      h('p', { class: 'now-sub' }, [
        next.team ? next.code : null,
        next.items.map((a) => positionLabel(a.position)).join(' and '),
        next.time,
        two ? null : 'your next assignment',
      ].filter(Boolean).join(' · ')),
      lineup(next.match, next.items.map((a) => a.team)),
      go,
      h('a', { class: 'link-btn on-alliance now-other', href: '#match' }, 'Scout a different match'));
  }
  if (next.kind === 'all-done') {
    return h('section', { class: 'now', 'data-alliance': 'none' },
      top,
      h('h1', { class: 'now-hero', tabindex: '-1' }, 'All done'),
      h('p', { class: 'now-sub' }, `You’ve saved a match for all ${next.total} of your assignments. Extra matches still count.`),
      h('a', { class: 'pill big block now-go', href: '#match' }, 'Scout another match', icon('next', 22)));
  }
  if (next.kind === 'next') {
    return h('section', { class: 'now', 'data-alliance': next.alliance ?? 'none' },
      top,
      h('h1', { class: 'now-hero num', tabindex: '-1' }, next.team ?? next.code),
      h('p', { class: 'now-sub' }, next.team
        ? [next.code, next.position && `${positionLabel(next.position)}, same as last match`, next.time].filter(Boolean).join(' · ')
        : [next.position && positionLabel(next.position), 'you’ll enter the team on the next screen'].filter(Boolean).join(' · ').replace(/^y/, 'Y')),
      lineup(next.match, [next.team]),
      h('a', { class: 'pill big block now-go', href: '#match' }, `Scout ${next.code}`, icon('next', 22)));
  }
  return h('section', { class: 'now', 'data-alliance': 'none' },
    top,
    h('h1', { class: 'now-hero', tabindex: '-1' }, 'First match'),
    h('p', { class: 'now-sub' }, 'Works with no signal. Everything saves on this phone as you tap.'),
    h('a', { class: 'pill big block now-go', href: '#match' }, 'Scout a match', icon('next', 22)));
}

// Scouts: matches the Lead hasn't got yet. Leads: collect from scouts.
function handoverRow(lead, waiting, ws) {
  if (lead) {
    return h('ul', { class: 'rows home-rows' }, h('li', {}, h('a', { class: 'row', href: '#collect' },
      h('span', { class: 'row-lead row-lead-icon' }, icon('qr', 22)),
      h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'Collect matches'),
        h('span', { class: 'sub' }, 'Scan your scouts’ codes or open their files')),
      icon('next', 20))));
  }
  if (!waiting || ws.solo) return null;
  return h('ul', { class: 'rows home-rows' }, h('li', {}, h('a', { class: 'row attention', href: '#share' },
    h('span', { class: 'row-lead row-lead-icon' }, icon('qr', 22)),
    h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'Hand matches to your Lead'),
      h('span', { class: 'sub' }, `${plural(waiting, 'match', 'matches')} they don’t have yet · QR or file`)),
    icon('next', 20))));
}

// Every one of your Assignments, in match order: To do or Saved.
function myAssignments(plan, next) {
  if (!plan.assigned) return null;
  const todo = plan.groups.filter((g) => !g.saved);
  const saved = plan.groups.filter((g) => g.saved);
  const stateOf = (g) => (g.saved ? 'Saved'
    : next.kind === 'draft' && next.code === g.code ? 'Started'
      : g.played ? 'Missed' : 'To do');
  const item = (g) => {
    const state = stateOf(g);
    const go = h('button', { class: 'coming-row', type: 'button',
      'aria-label': `${state}: ${g.code}, ${g.items.map((a) => `${positionLabel(a.position)}${a.team ? ` team ${a.team}` : ''}`).join(' and ')}. Scout it.` },
      h('span', { class: 'coming-when' },
        h('span', { class: 'num coming-code' }, g.code),
        h('span', { class: 'coming-time' }, next.kind === 'assigned' && g.code === next.code ? 'Next' : g.time ?? '')),
      h('span', { class: 'coming-what' }, g.items.map((a) => h('span', { class: 'coming-item' },
        station(positionLabel(a.position), a.position.replace(/\d/, '')),
        a.team ? bumper(a.team, a.position.replace(/\d/, ''), { mine: true }) : h('span', { class: 'coming-tbd' }, 'team not out yet')))),
      h('span', { class: `coming-state ${state.toLowerCase().replace(' ', '-')}` }, state === 'Saved' ? icon('check', 18) : null, state, icon('next', 18)));
    go.addEventListener('click', async () => {
      if (next.kind === 'draft') {
        const ok = await confirmDialog({
          title: `Start ${g.code} instead?`,
          body: `Your unfinished match ${next.code ?? ''} is discarded. Matches you already saved are not affected.`,
          confirmLabel: `Start ${g.code}`,
        });
        if (!ok) return;
      }
      await startPlannedMatch(g.items);
    });
    return h('li', {}, go);
  };
  return h('section', {},
    h('h2', { class: 'section-h' }, `Your assignments (${todo.length} to do)`),
    todo.length ? h('ol', { class: 'coming-up' }, todo.map(item)) : null,
    saved.length ? h('details', { class: 'team-list' },
      h('summary', {}, `Saved (${saved.length})`, icon('next', 18)),
      h('ol', { class: 'coming-up' }, saved.map(item))) : null);
}

function discardLink() {
  const btn = h('button', { class: 'now-discard', type: 'button' }, h('span', { class: 'icon-label' }, icon('trash', 20), 'Discard this match'));
  btn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Discard this match?',
      body: 'Everything tapped for it is removed from this phone. Matches you already saved are not affected.',
      confirmLabel: 'Discard',
    });
    if (!ok) return;
    await finishDraft();
    redraw();
  });
  return btn;
}

// The event at a glance: the event, the next match on the field, and how
// many teams have been scouted (for people who see everyone's data).
async function glance(me, ws, all) {
  const ev = ws.currentEvent;
  const count = all.filter((s) => s.submittedAt && (!s.scoutId || s.scoutId === me.id)).length;
  const onPhone = h('p', { class: 'status', role: 'status' }, icon('device', 18),
    h('span', {}, count ? `${plural(count, 'match', 'matches')} you scouted · saved on this phone` : 'Everything saves on this phone, no signal needed'));
  if (!ev) return h('section', { class: 'glance' }, onPhone);
  const data = await currentEventData();
  const quals = (data?.matches ?? []).filter((m) => m.level === 'qual');
  const nextUp = quals.find((m) => !m.played);
  const onNow = !quals.length ? 'Schedule not out yet'
    : nextUp ? `Next on the field: ${matchLabel(nextUp, `Q${nextUp.number}`)}${timeOf(nextUp) ? ` · ${timeOf(nextUp)}` : ''}`
      : 'Qualifications done';
  let progress = null;
  if (canSeeAll(me, ws)) {
    const config = await loadConfig(ws.configId);
    const rows = teamRows(config, forEvent(all, { eventId: ev.key }), data?.teams ?? []);
    const done = rows.filter((r) => r.scouted).length;
    if (rows.length) {
      progress = h('a', { class: 'glance-progress', href: '#teams' },
        h('span', { class: 'glance-count' }, h('span', { class: 'num' }, `${done}`), ` of ${rows.length} teams scouted`),
        h('span', { class: 'glance-bar', 'aria-hidden': 'true' }, h('span', { style: `width: ${Math.round((100 * done) / rows.length)}%` })));
    }
  }
  return h('section', { class: 'glance', 'aria-label': 'The event at a glance' },
    h('p', { class: 'glance-event' }, ev.name),
    h('p', { class: 'glance-now' }, onNow),
    progress,
    onPhone);
}
